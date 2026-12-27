const { pool, withTransaction } = require('../db');
const { queryPage } = require('../utils/pagination');
const { LABEL_COLUMNS, mapLabelSettings } = require('../utils/labelSettings');

// Asset audits: an in-person check of everything an employee holds. The
// checklist is a snapshot taken when the audit starts; checking items only
// records findings and never changes the assets themselves.

const RESULTS = ['verified', 'damaged', 'missing'];
const STATUSES = ['in_progress', 'completed', 'cancelled'];

const httpError = (statusCode, message, details) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) err.details = details;
  return err;
};

const cleanText = (value) => {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text || null;
};

const mapAudit = (row) => ({
  id: row.id,
  employeeId: row.employee_id,
  employeeName: row.employee_name,
  employeeEmail: row.employee_email || null,
  employeeDepartment: row.employee_department || null,
  employeeDeleted: Boolean(row.employee_deleted_at),
  status: row.status,
  remarks: row.remarks || null,
  startedById: row.started_by || null,
  startedByName: row.started_by_name || null,
  startedAt: row.started_at,
  completedById: row.completed_by || null,
  completedByName: row.completed_by_name || null,
  completedAt: row.completed_at || null,
  updatedAt: row.updated_at,
  counts: {
    total: Number(row.total_items || 0),
    pending: Number(row.pending_items || 0),
    verified: Number(row.verified_items || 0),
    damaged: Number(row.damaged_items || 0),
    missing: Number(row.missing_items || 0),
  },
});

const mapItem = (row) => ({
  id: row.id,
  kind: row.item_kind,
  assetId: row.asset_id || null,
  stockItemId: row.stock_item_id || null,
  assetTag: row.asset_tag || null,
  name: row.item_name,
  serialNumber: row.serial_number || null,
  // In inventory now: what a label printed today holds.
  currentSerial: row.current_serial || null,
  categoryName: row.category_name || null,
  labelSettings: mapLabelSettings(row),
  expectedQuantity: row.expected_quantity,
  foundQuantity: row.found_quantity,
  result: row.result,
  remarks: row.remarks || null,
  checkedByName: row.checked_by_name || null,
  checkedAt: row.checked_at || null,
  // Whether the employee still holds it now (for open audits: the record
  // may have changed since the audit started).
  stillHeld: Boolean(row.still_held),
  serialMatchesInventory: Boolean(row.serial_matches_inventory),
  missingInLatestAudit: Boolean(row.missing_in_latest_audit),
  printedAt: row.printed_at || null,
  heldQuantity: row.held_quantity === null || row.held_quantity === undefined ? null : Number(row.held_quantity),
});

const mapEvent = (row) => ({
  id: row.id,
  type: row.event_type,
  itemId: row.item_id || null,
  itemName: row.item_name || null,
  result: row.result || null,
  note: row.note || null,
  actorId: row.actor_id || null,
  actorName: row.actor_name || null,
  createdAt: row.created_at,
});

const AUDIT_SELECT = `
  SELECT au.*, e.name AS employee_name, e.email AS employee_email, e.department AS employee_department,
         e.deleted_at AS employee_deleted_at,
         sb.name AS started_by_name, cb.name AS completed_by_name,
         c.total_items, c.pending_items, c.verified_items, c.damaged_items, c.missing_items
  FROM asset_audits au
  JOIN employees e ON e.id = au.employee_id
  LEFT JOIN employees sb ON sb.id = au.started_by
  LEFT JOIN employees cb ON cb.id = au.completed_by
  LEFT JOIN LATERAL (
    SELECT COUNT(*) AS total_items,
           COUNT(*) FILTER (WHERE i.result = 'pending') AS pending_items,
           COUNT(*) FILTER (WHERE i.result = 'verified') AS verified_items,
           COUNT(*) FILTER (WHERE i.result = 'damaged') AS damaged_items,
           COUNT(*) FILTER (WHERE i.result = 'missing') AS missing_items
    FROM asset_audit_items i WHERE i.audit_id = au.id
  ) c ON true`;

const logEvent = (client, auditId, actingUser, { type, itemId = null, itemName = null, result = null, note = null }) => (
  client.query(`
    INSERT INTO asset_audit_events (audit_id, item_id, event_type, actor_id, actor_name, item_name, result, note)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [auditId, itemId, type, actingUser?.id || null, actingUser?.name || null, itemName, result, note])
);

const lockAudit = async (client, id) => {
  const { rows } = await client.query('SELECT * FROM asset_audits WHERE id = $1 FOR UPDATE', [id]);
  if (rows.length === 0) throw httpError(404, 'Audit not found');
  return rows[0];
};

const assertOpen = (audit) => {
  if (audit.status !== 'in_progress') throw httpError(409, `This audit is already ${audit.status}`);
};

// Nobody audits the things they hold themselves.
const assertNotOwnAudit = (employeeId, actingUser) => {
  if (actingUser && Number(employeeId) === Number(actingUser.id)) {
    throw httpError(403, 'You cannot audit your own assets');
  }
};

/**
 * Brings an open audit's checklist up to date with what the employee holds
 * now: anything assigned since the audit started is added (and logged on the
 * timeline), and unchecked bulk items take the current quantity. Items that
 * have left the employee stay on the list, flagged as no longer held, so the
 * auditor can still record what they found. Also builds the first checklist.
 */
const syncOpenAudit = async (client, audit, { logAdded = true } = {}) => {
  const { rows: addedAssets } = await client.query(`
    INSERT INTO asset_audit_items (audit_id, item_kind, asset_id, asset_tag, item_name, serial_number, category_name)
    SELECT $1, 'asset', a.id, a.asset_tag, a.name, a.serial_number, c.name
    FROM assets a LEFT JOIN categories c ON c.id = a.category_id
    WHERE a.assigned_to = $2 AND a.status = 'in-use'
    ORDER BY a.name, a.id
    ON CONFLICT DO NOTHING
    RETURNING id, item_name, serial_number`,
  [audit.id, audit.employee_id]);
  const { rows: addedStock } = await client.query(`
    INSERT INTO asset_audit_items (audit_id, item_kind, stock_item_id, item_name, category_name, expected_quantity)
    SELECT $1, 'stock', si.id, si.name, c.name, sh.quantity
    FROM stock_holdings sh
    JOIN stock_items si ON si.id = sh.stock_item_id
    LEFT JOIN categories c ON c.id = si.category_id
    WHERE sh.employee_id = $2
    ORDER BY si.name, si.id
    ON CONFLICT DO NOTHING
    RETURNING id, item_name, expected_quantity`,
  [audit.id, audit.employee_id]);
  await client.query(`
    UPDATE asset_audit_items i SET expected_quantity = sh.quantity
    FROM stock_holdings sh
    WHERE i.audit_id = $1 AND i.item_kind = 'stock' AND i.result = 'pending'
      AND sh.stock_item_id = i.stock_item_id AND sh.employee_id = $2
      AND sh.quantity <> i.expected_quantity`,
  [audit.id, audit.employee_id]);
  // Given more of a bulk item after it was checked: the extra units have not
  // been seen, so it goes back on the list to be checked again. (Fewer is
  // left alone: what was found is still what was found.)
  const { rows: reopened } = await client.query(`
    WITH grown AS (
      SELECT i.id, i.expected_quantity AS old_quantity, sh.quantity AS new_quantity
      FROM asset_audit_items i
      JOIN stock_holdings sh ON sh.stock_item_id = i.stock_item_id AND sh.employee_id = $2
      WHERE i.audit_id = $1 AND i.item_kind = 'stock' AND i.result <> 'pending'
        AND sh.quantity > i.expected_quantity
      FOR UPDATE OF i
    )
    UPDATE asset_audit_items i
    SET result = 'pending', expected_quantity = g.new_quantity, found_quantity = NULL,
        remarks = NULL, checked_by = NULL, checked_at = NULL
    FROM grown g WHERE g.id = i.id
    RETURNING i.id, i.item_name, g.old_quantity, g.new_quantity`,
  [audit.id, audit.employee_id]);

  if (logAdded) {
    for (const row of addedAssets) {
      await logEvent(client, audit.id, null, {
        type: 'item_added',
        itemId: row.id,
        itemName: row.serial_number ? `${row.item_name} (${row.serial_number})` : row.item_name,
        note: 'Assigned to the employee after the audit started',
      });
    }
    for (const row of reopened) {
      await logEvent(client, audit.id, null, {
        type: 'item_reopened',
        itemId: row.id,
        itemName: row.item_name,
        note: `On record went from ${row.old_quantity} to ${row.new_quantity} after it was checked; check it again`,
      });
    }
    for (const row of addedStock) {
      await logEvent(client, audit.id, null, {
        type: 'item_added',
        itemId: row.id,
        itemName: `${row.item_name} ×${row.expected_quantity}`,
        note: 'Given to the employee after the audit started',
      });
    }
  }
  return addedAssets.length + addedStock.length;
};

// filters: { status, employeeId }. With `page` ({ limit, offset }) returns { rows, total }.
const listAudits = async (filters = {}, page = null) => {
  const params = [];
  const conditions = [];
  if (filters.status) {
    params.push(filters.status);
    conditions.push(`au.status = $${params.length}`);
  }
  if (filters.employeeId) {
    params.push(Number(filters.employeeId));
    conditions.push(`au.employee_id = $${params.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `${AUDIT_SELECT} ${where}
    ORDER BY (au.status = 'in_progress') DESC, COALESCE(au.completed_at, au.started_at) DESC, au.id DESC`;
  if (page) {
    const { rows, total } = await queryPage(pool, sql.replace(/\bFROM asset_audits au\b/, '{{total}} FROM asset_audits au'), params, page);
    return { rows: rows.map(mapAudit), total };
  }
  const { rows } = await pool.query(sql, params);
  return rows.map(mapAudit);
};

// When a label for this device was last printed. It stays valid when the
// device moves to someone else, but not once the serial in its QR code is
// corrected. (Labels printed before Asset IDs existed don't show one: not counted.)
const lastPrint = `(SELECT MAX(p.printed_at) FROM asset_audit_qr_prints p
            JOIN asset_audit_items old ON old.id = p.item_id
            WHERE old.asset_id = i.asset_id AND p.asset_tag = a.asset_tag
              AND p.serial_number = a.serial_number)`;

const latestAuditId = `(SELECT latest.id FROM asset_audits latest
  WHERE latest.employee_id = au.employee_id AND latest.status <> 'cancelled'
  ORDER BY latest.started_at DESC, latest.id DESC LIMIT 1)`;

// A historical checklist can still print a label, unless a newer audit
// has flagged that device as missing.
const missingInLatest = `EXISTS (
  SELECT 1 FROM asset_audit_items newer
  WHERE newer.audit_id = ${latestAuditId} AND newer.asset_id = i.asset_id
    AND newer.result = 'missing')`;

// Use the same live inventory fields in the editor and its save precondition.
const holdingColumns = `
  a.serial_number AS current_serial, a.serial_number = i.serial_number AS serial_matches_inventory,
  CASE WHEN i.item_kind = 'asset' THEN a.assigned_to = au.employee_id AND a.status = 'in-use'
       ELSE EXISTS (
         SELECT 1 FROM stock_holdings sh WHERE sh.stock_item_id = i.stock_item_id AND sh.employee_id = au.employee_id)
  END AS still_held,
  (SELECT sh.quantity FROM stock_holdings sh
   WHERE i.item_kind = 'stock' AND sh.stock_item_id = i.stock_item_id AND sh.employee_id = au.employee_id) AS held_quantity`;

// The audit with its checklist and timeline (oldest event first). An open
// audit is brought up to date with what the employee holds first.
const getAuditById = (id) => withTransaction(async (reader) => {
  // Keep the audit lock through all reads so counts, items and
  // timeline describe the same revision even with multiple auditors.
  const { rows: [audit] } = await reader.query('SELECT * FROM asset_audits WHERE id = $1 FOR UPDATE', [id]);
  if (!audit) return null;
  if (audit.status === 'in_progress') await syncOpenAudit(reader, audit);

  const { rows } = await reader.query(`${AUDIT_SELECT} WHERE au.id = $1`, [id]);
  if (rows.length === 0) return null;
  const { rows: items } = await reader.query(`
      SELECT i.*, ${missingInLatest} AS missing_in_latest_audit, cb.name AS checked_by_name, ${LABEL_COLUMNS}, ${lastPrint} AS printed_at,
             ${holdingColumns}
      FROM asset_audit_items i
      JOIN asset_audits au ON au.id = i.audit_id
      LEFT JOIN assets a ON a.id = i.asset_id
      LEFT JOIN categories c ON c.id = a.category_id
      LEFT JOIN employees cb ON cb.id = i.checked_by
      WHERE i.audit_id = $1
      ORDER BY (i.item_kind = 'stock'), i.item_name, i.id`, [id]);
  const { rows: events } = await reader.query(
    'SELECT * FROM asset_audit_events WHERE audit_id = $1 ORDER BY id', [id]);
  const revisions = new Map(events.map(event => [event.item_id, event.id]));
  return {
    ...mapAudit(rows[0]),
    revision: events.at(-1)?.id ?? 0,
    items: items.map(item => ({ ...mapItem(item), revision: revisions.get(item.id) ?? 0 })),
    timeline: events.map(mapEvent),
  };
});

// One entry per eligible employee. Count checklist lines, not bulk units.
// Aggregate separately so employees with both types don't multiply either count.
const listAuditCandidates = async (actorId, employeeId) => {
  const { rows } = await pool.query(`
    SELECT e.id, e.name, e.email, e.department, au.id AS "openAuditId",
           COALESCE(a.n, 0) AS "assetCount", COALESCE(s.n, 0) AS "stockCount"
    FROM employees e
    LEFT JOIN asset_audits au ON au.employee_id = e.id AND au.status = 'in_progress'
    LEFT JOIN (
      SELECT assigned_to, COUNT(*)::int AS n FROM assets
      WHERE status = 'in-use' GROUP BY assigned_to
    ) a ON a.assigned_to = e.id
    LEFT JOIN (
      SELECT employee_id, COUNT(*)::int AS n FROM stock_holdings GROUP BY employee_id
    ) s ON s.employee_id = e.id
    WHERE e.deleted_at IS NULL AND e.id <> $1 AND ($2::int IS NULL OR e.id = $2)
    ORDER BY LOWER(e.name), LOWER(e.email), e.id`, [actorId, employeeId ?? null]);
  return rows;
};

/**
 * Starts an audit of what the employee holds right now: every in-use asset
 * assigned to them and every bulk item they hold. An employee who holds
 * nothing can still be audited (the finding is that they hold nothing).
 */
const startAudit = async (actingUser, { employeeId, note }) => {
  assertNotOwnAudit(employeeId, actingUser);
  const id = await withTransaction(async (client) => {
    const { rows: [employee] } = await client.query(
      'SELECT id, name, deleted_at FROM employees WHERE id = $1 FOR UPDATE', [employeeId]
    );
    if (!employee || employee.deleted_at) throw httpError(404, 'Employee not found');

    const { rows: open } = await client.query(
      "SELECT id FROM asset_audits WHERE employee_id = $1 AND status = 'in_progress'", [employeeId]
    );
    if (open.length) {
      throw httpError(409, `${employee.name} already has an audit in progress`, { auditId: open[0].id });
    }

    const { rows: [audit] } = await client.query(`
      INSERT INTO asset_audits (employee_id, started_by) VALUES ($1, $2) RETURNING *`,
    [employeeId, actingUser.id]);

    const count = await syncOpenAudit(client, audit, { logAdded: false });
    await logEvent(client, audit.id, actingUser, {
      type: 'started',
      note: [`${count} item${count === 1 ? '' : 's'} to check`, cleanText(note)].filter(Boolean).join(' - '),
    });
    return audit.id;
  });
  return getAuditById(id);
};

// Existing timeline IDs are monotonic under the parent audit lock. Older
// clients can omit the precondition. A different item's edit needn't block a save.
const assertRevision = async (client, auditId, revision, itemId = null) => {
  if (revision === undefined) return;
  const { rows: [row] } = await client.query(`
    SELECT COALESCE(MAX(id), 0) AS revision FROM asset_audit_events
    WHERE audit_id = $1 AND ($2::int IS NULL OR item_id = $2)`, [auditId, itemId]);
  if (row.revision !== revision) {
    throw httpError(409, itemId ? 'This finding changed. Review the saved finding before trying again.'
      : 'This audit changed. Review the checklist before closing it.');
  }
};

/**
 * Records what the auditor found for one item: verified, damaged or missing,
 * an optional remark, and for bulk items how many were found. Can be changed
 * while the audit is open; a change shows on the timeline as a re-check.
 */
const checkItem = async (auditId, itemId, data, actingUser) => {
  const { result, remarks, foundQuantity, revision, expectedQuantity, stillHeld, currentSerial, heldQuantity } = data;
  if (!RESULTS.includes(result)) throw httpError(400, `result must be one of ${RESULTS.join(', ')}`);
  const remark = cleanText(remarks);

  await withTransaction(async (client) => {
    const audit = await lockAudit(client, auditId);
    assertNotOwnAudit(audit.employee_id, actingUser);
    assertOpen(audit);
    await syncOpenAudit(client, audit);

    const { rows: [item] } = await client.query(
      `SELECT i.*, ${holdingColumns}
       FROM asset_audit_items i
       JOIN asset_audits au ON au.id = i.audit_id
       LEFT JOIN assets a ON a.id = i.asset_id
       WHERE i.id = $1 AND i.audit_id = $2 FOR UPDATE OF i`, [itemId, auditId]
    );
    if (!item) throw httpError(404, 'Item not found in this audit');

    if ((stillHeld !== undefined && stillHeld !== Boolean(item.still_held))
      || (currentSerial !== undefined && currentSerial !== (item.current_serial || null))) {
      throw httpError(409, 'The assignment or serial number changed. Check the item again.');
    }
    if ((expectedQuantity !== undefined && expectedQuantity !== item.expected_quantity)
      || (heldQuantity !== undefined && heldQuantity !== item.held_quantity)) {
      throw httpError(409, 'The quantity on record changed. Check the count again.');
    }
    // Checked before, and they have handed some back since: what counts now
    // is what they still hold.
    const expected = item.item_kind === 'stock' && item.result !== 'pending'
      && item.held_quantity > 0 && item.held_quantity < item.expected_quantity ? item.held_quantity : item.expected_quantity;
    let found = null;
    if (item.item_kind === 'stock') {
      if (foundQuantity === undefined || foundQuantity === null || foundQuantity === '') {
        found = result === 'missing' ? 0 : expected;
      } else {
        found = Number(foundQuantity);
        if (!Number.isInteger(found) || found < 0) throw httpError(400, 'foundQuantity must be a whole number, 0 or more');
        if (found > expected) {
          throw httpError(400, `Found more than the ${expected} on record; note the extra in a remark`);
        }
      }
      if (found < expected && result === 'verified') {
        throw httpError(400, `Only ${found} of ${expected} found: mark it missing (or damaged) and add a remark`);
      }
      if (found >= expected && result === 'missing') {
        throw httpError(400, `All ${expected} were found: mark it verified or damaged`);
      }
      if (found === 0 && result === 'damaged') {
        throw httpError(400, 'None were found: mark it missing');
      }
    }
    if ((result === 'missing' || result === 'damaged') && !remark) {
      throw httpError(400, `Add a remark explaining why it is ${result}`);
    }

    // Saving the same finding again changes nothing and adds nothing to the timeline.
    if (item.result === result && (item.remarks || null) === remark && (item.found_quantity ?? null) === found
      && expected === item.expected_quantity) return;

    await assertRevision(client, auditId, revision, itemId);
    await client.query(`
      UPDATE asset_audit_items
      SET result = $2, remarks = $3, found_quantity = $4, checked_by = $5, checked_at = NOW(),
          expected_quantity = $6
      WHERE id = $1`,
    [itemId, result, remark, found, actingUser.id, expected]);

    const quantityNote = item.item_kind === 'stock' ? `${found} of ${expected} found` : null;
    await logEvent(client, auditId, actingUser, {
      type: item.result === 'pending' ? 'item_checked' : 'item_rechecked',
      itemId: item.id,
      itemName: item.serial_number ? `${item.item_name} (${item.serial_number})` : item.item_name,
      result,
      note: [quantityNote, remark].filter(Boolean).join(' - ') || null,
    });
    await client.query('UPDATE asset_audits SET updated_at = NOW() WHERE id = $1', [auditId]);
  });
  return getAuditById(auditId);
};

// A free-form remark on the timeline (allowed on closed audits too, so a
// follow-up such as "laptop found in the office" can be recorded later).
const addRemark = async (auditId, { note }, actingUser) => {
  const text = cleanText(note);
  if (!text) throw httpError(400, 'Write a remark first');
  await withTransaction(async (client) => {
    const audit = await lockAudit(client, auditId);
    assertNotOwnAudit(audit.employee_id, actingUser);
    if (audit.status === 'cancelled') throw httpError(409, 'This audit was cancelled; start a new one instead');
    await logEvent(client, auditId, actingUser, { type: 'remark', note: text });
    await client.query('UPDATE asset_audits SET updated_at = NOW() WHERE id = $1', [auditId]);
  });
  return getAuditById(auditId);
};

// Closes the audit once every item has a result, with an overall remark.
const completeAudit = async (auditId, { remarks, revision }, actingUser) => {
  const remark = cleanText(remarks);
  await withTransaction(async (client) => {
    const audit = await lockAudit(client, auditId);
    assertNotOwnAudit(audit.employee_id, actingUser);
    assertOpen(audit);
    await assertRevision(client, auditId, revision);
    // Anything assigned since the audit started has to be checked too.
    await syncOpenAudit(client, audit);
    const { rows: pending } = await client.query(
      "SELECT item_name FROM asset_audit_items WHERE audit_id = $1 AND result = 'pending' ORDER BY item_name", [auditId]
    );
    if (pending.length) {
      throw httpError(409, `Check every item first. Still unchecked: ${pending.map((p) => p.item_name).join(', ')}`,
        { pendingItems: pending.map((p) => p.item_name) });
    }
    const { rows: [summary] } = await client.query(`
      SELECT COUNT(*) FILTER (WHERE result = 'verified')::int AS verified,
             COUNT(*) FILTER (WHERE result = 'damaged')::int AS damaged,
             COUNT(*) FILTER (WHERE result = 'missing')::int AS missing
      FROM asset_audit_items WHERE audit_id = $1`, [auditId]);
    await client.query(`
      UPDATE asset_audits
      SET status = 'completed', remarks = $2, completed_by = $3, completed_at = NOW(), updated_at = NOW()
      WHERE id = $1`, [auditId, remark, actingUser.id]);
    const tally = `${summary.verified} verified, ${summary.damaged} damaged, ${summary.missing} missing`;
    await logEvent(client, auditId, actingUser, {
      type: 'completed',
      note: [tally, remark].filter(Boolean).join(' - '),
    });
  });
  return getAuditById(auditId);
};

const cancelAudit = async (auditId, { reason, revision }, actingUser) => {
  await withTransaction(async (client) => {
    const audit = await lockAudit(client, auditId);
    assertNotOwnAudit(audit.employee_id, actingUser);
    assertOpen(audit);
    await assertRevision(client, auditId, revision);
    await client.query(
      "UPDATE asset_audits SET status = 'cancelled', updated_at = NOW() WHERE id = $1", [auditId]
    );
    await logEvent(client, auditId, actingUser, { type: 'cancelled', note: cleanText(reason) });
  });
  return getAuditById(auditId);
};

// A device can have its label printed while the audited person still has it
// and the audit didn't find it missing. The screen preselects verified ones.
const eligibleLabels = `
  FROM asset_audit_items i
  JOIN asset_audits au ON au.id = i.audit_id
  JOIN employees e ON e.id = au.employee_id
  JOIN assets a ON a.id = i.asset_id AND a.assigned_to = e.id AND a.status = 'in-use'
  LEFT JOIN categories c ON c.id = a.category_id
  WHERE au.status <> 'cancelled' AND i.item_kind = 'asset' AND i.result <> 'missing'`;

// Each person's newest non-cancelled audit only: an older finding must not
// offer a device that a newer checklist marks missing.
const listLabels = async () => {
  const { rows } = await pool.query(`
    SELECT i.id, i.asset_id, a.asset_tag, a.name, a.model, a.serial_number, i.result,
           c.name AS category_name, ${LABEL_COLUMNS},
           e.id AS employee_id, e.name AS employee_name, e.email AS employee_email, e.department,
           au.status, au.id AS audit_id, au.completed_at, ${lastPrint} AS printed_at
    ${eligibleLabels}
    AND au.id = ${latestAuditId}
    ORDER BY LOWER(e.name), e.id, LOWER(a.name), a.asset_tag`);
  return rows.map((row) => ({
    id: row.id,
    assetId: row.asset_id,
    assetTag: row.asset_tag,
    name: row.name,
    model: row.model || null,
    serialNumber: row.serial_number,
    result: row.result,
    categoryName: row.category_name || null,
    labelSettings: mapLabelSettings(row),
    employeeId: row.employee_id,
    employeeName: row.employee_name,
    employeeEmail: row.employee_email,
    department: row.department || null,
    status: row.status,
    auditId: row.audit_id,
    completedAt: row.completed_at || null,
    printedAt: row.printed_at || null,
  }));
};

// Records labels the user confirmed came out of the printer. All or nothing:
// a device reassigned, marked missing or given another serial meanwhile
// rejects the batch.
const confirmLabels = async (actor, labels) => withTransaction(async (client) => {
  const ids = [...new Set(labels.map((item) => item.id))];
  const { rows } = await client.query(`
    SELECT i.id, i.asset_id, i.result, a.serial_number ${eligibleLabels}
      AND NOT ${missingInLatest}
      AND i.id = ANY($1::int[]) ORDER BY au.id, i.id FOR UPDATE OF au, i, a`, [ids]);
  const current = new Map(rows.map((row) => [row.id, row]));
  const stale = labels.some((item) => {
    const row = current.get(item.id);
    return !row || row.asset_id !== item.assetId || row.serial_number !== item.serialNumber
      || (item.result !== undefined && item.result !== row.result);
  });
  if (stale) throw httpError(409, 'Assignments or findings changed. Reopen the label list and check it again.');
  await client.query(`
    INSERT INTO asset_audit_qr_prints (item_id, serial_number, asset_tag, printed_by)
    SELECT i.id, a.serial_number, a.asset_tag, $2
    FROM asset_audit_items i JOIN assets a ON a.id = i.asset_id WHERE i.id = ANY($1::int[])
    ON CONFLICT (item_id) DO UPDATE SET printed_at = now(), printed_by = EXCLUDED.printed_by,
      serial_number = EXCLUDED.serial_number, asset_tag = EXCLUDED.asset_tag`, [ids, actor.id]);
  return ids.length;
});

module.exports = {
  listLabels, confirmLabels,
  RESULTS,
  STATUSES,
  listAudits,
  listAuditCandidates,
  getAuditById,
  startAudit,
  checkItem,
  addRemark,
  completeAudit,
  cancelAudit,
};
