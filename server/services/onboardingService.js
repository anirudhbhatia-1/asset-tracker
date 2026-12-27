const db = require('../db');
const assetService = require('./assetService');
const { APP_TIMEZONE } = require('../utils/dates');

const failure = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const sameEmail = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

const getRequests = async () => {
  const query = `
    SELECT o.*, u.email as requested_by_email, emp.name as linked_employee_name,
      (
        SELECT string_agg(c.name || ' (Qty: ' || i.quantity || ')', ', ')
        FROM onboarding_request_items i
        LEFT JOIN categories c ON i.category_id = c.id
        WHERE i.onboarding_request_id = o.id
      ) as items_summary
    FROM onboarding_requests o 
    LEFT JOIN employees u ON o.requested_by = u.id 
    LEFT JOIN employees emp ON o.linked_employee_id = emp.id 
    ORDER BY o.created_at DESC
  `;
  const { rows } = await db.pool.query(query);
  return rows;
};

const getRequestById = async (id) => {
  const reqQuery = `
    SELECT o.*, u.email as requested_by_email, emp.name as linked_employee_name 
    FROM onboarding_requests o 
    LEFT JOIN employees u ON o.requested_by = u.id 
    LEFT JOIN employees emp ON o.linked_employee_id = emp.id 
    WHERE o.id = $1
  `;
  // needs_replacement: the arranged asset went to someone else (or was
  // retired), so another one has to be chosen.
  const itemsQuery = `
    SELECT i.*, c.name as category_name, a.name as fulfilled_asset_name,
      (a.id IS NOT NULL AND a.status <> 'available'
        AND (o.linked_employee_id IS NULL OR a.assigned_to IS DISTINCT FROM o.linked_employee_id)) as needs_replacement
    FROM onboarding_request_items i
    JOIN onboarding_requests o ON o.id = i.onboarding_request_id
    LEFT JOIN categories c ON i.category_id = c.id
    LEFT JOIN assets a ON i.fulfilled_asset_id = a.id
    WHERE i.onboarding_request_id = $1
    ORDER BY i.id
  `;

  const { rows: reqRows } = await db.pool.query(reqQuery, [id]);
  if (reqRows.length === 0) return null;

  const { rows: itemRows } = await db.pool.query(itemsQuery, [id]);
  
  return { ...reqRows[0], items: itemRows };
};

const createRequest = async (user, payload) => {
  const { newHireName, newHireEmail, department, location, address, joiningDate, notes, items } = payload;
  
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    
    const { rows } = await client.query(
      `INSERT INTO onboarding_requests 
       (requested_by, new_hire_name, new_hire_email, department, location, address, joining_date, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [user.id, newHireName, newHireEmail || null, department || null, location || null, address || null, joiningDate, notes || null]
    );
    const request = rows[0];

    if (items && items.length > 0) {
      for (const item of items) {
        await client.query(
          `INSERT INTO onboarding_request_items (onboarding_request_id, category_id, quantity, notes)
           VALUES ($1, $2, $3, $4)`,
          [request.id, item.categoryId, item.quantity || 1, item.notes || null]
        );
      }
    }

    await client.query('COMMIT');
    return getRequestById(request.id);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

// The new hire's employee record, or null while there is none.
const findNewHire = async (client, email) => {
  if (!email) return null;
  const { rows: [match] } = await client.query(
    'SELECT id FROM employees WHERE LOWER(email) = LOWER($1) AND deleted_at IS NULL LIMIT 1', [String(email).trim()]
  );
  return match ? match.id : null;
};

// Links a request to its new hire and hands over the assets reserved on it.
// Returns messages about reserved assets that are no longer available.
const handOverReservedAssets = async (client, requestId, employeeId, actorUser) => {
  const warnings = [];
  await client.query('UPDATE onboarding_requests SET linked_employee_id = $1, updated_at = NOW() WHERE id = $2',
    [employeeId, requestId]);
  const { rows: items } = await client.query(
    `SELECT i.fulfilled_asset_id, a.name, a.status, a.assigned_to FROM onboarding_request_items i
     JOIN assets a ON a.id = i.fulfilled_asset_id
     WHERE i.onboarding_request_id = $1
     ORDER BY i.id`,
    [requestId]
  );
  for (const item of items) {
    if (item.status === 'in-use' && Number(item.assigned_to) === Number(employeeId)) continue;
    if (item.status !== 'available') {
      warnings.push(`${item.name} was reserved on onboarding request #${requestId} but is now ${item.status}; choose another asset.`);
      continue;
    }
    await assetService.assignAsset(item.fulfilled_asset_id, employeeId, null,
      `Fulfilled via Onboarding Request #${requestId}`, actorUser, { requireAvailable: true, client });
  }
  return warnings;
};

const updateRequestDetails = async (id, payload, actorUser = null) => {
  const { newHireName, newHireEmail, department, location, address, joiningDate, notes, items } = payload;

  await db.withTransaction(async (client) => {
    const { rows: [current] } = await client.query(
      'SELECT status, new_hire_email, linked_employee_id FROM onboarding_requests WHERE id = $1 FOR UPDATE', [id]
    );
    if (!current) throw failure(404, 'Request not found');
    if (!['pending', 'in_progress'].includes(current.status)) throw failure(400, 'Only pending requests can be edited');

    // The email decides who receives the assets, so correcting it moves the
    // request to that person's employee record.
    // An unlinked request is linked on any save: the employee record may have
    // got this email only after it was created.
    if (!current.linked_employee_id || !sameEmail(current.new_hire_email, newHireEmail)) {
      const newHireId = await findNewHire(client, newHireEmail);
      if (current.linked_employee_id && newHireId !== current.linked_employee_id) {
        const { rows: held } = await client.query(
          `SELECT a.name FROM onboarding_request_items i JOIN assets a ON a.id = i.fulfilled_asset_id
           WHERE i.onboarding_request_id = $1 AND a.status = 'in-use' AND a.assigned_to = $2`,
          [id, current.linked_employee_id]
        );
        if (held.length > 0) {
          throw failure(409, `${held.map((asset) => asset.name).join(', ')} already went to the person with the current email. Return it before changing the email.`);
        }
        await client.query('UPDATE onboarding_requests SET linked_employee_id = NULL WHERE id = $1', [id]);
      }
      if (newHireId && newHireId !== current.linked_employee_id) await handOverReservedAssets(client, id, newHireId, actorUser);
    }

    await client.query(
      `UPDATE onboarding_requests 
       SET new_hire_name = $1, new_hire_email = $2, department = $3, 
           location = $4, address = $5, joining_date = $6, notes = $7, updated_at = NOW()
       WHERE id = $8`,
      [newHireName, newHireEmail || null, department || null, location || null, address || null, joiningDate, notes || null, id]
    );

    // Items are matched to existing rows by id, else by category, so
    // fulfilled items keep their assets; omitting `items` leaves them as is.
    if (!Array.isArray(items)) return;
    const { rows: existing } = await client.query(
      'SELECT id, category_id, fulfilled_asset_id FROM onboarding_request_items WHERE onboarding_request_id = $1 ORDER BY id',
      [id]
    );
    const unmatched = [...existing];
    const take = (matches) => {
      const index = unmatched.findIndex(matches);
      return index >= 0 ? unmatched.splice(index, 1)[0] : undefined;
    };
    const sameCategory = (row, item) => Number(row.category_id) === Number(item.categoryId);
    const byId = items.map((item) => (item.id ? take((row) => row.id === Number(item.id) && sameCategory(row, item)) : undefined));
    for (const [position, item] of items.entries()) {
      const row = byId[position] || take((candidate) => sameCategory(candidate, item));
      if (row) {
        await client.query(
          'UPDATE onboarding_request_items SET quantity = $1, notes = $2 WHERE id = $3',
          [item.quantity || 1, item.notes || null, row.id]
        );
      } else {
        await client.query(
          `INSERT INTO onboarding_request_items (onboarding_request_id, category_id, quantity, notes)
           VALUES ($1, $2, $3, $4)`,
          [id, item.categoryId, item.quantity || 1, item.notes || null]
        );
      }
    }
    const fulfilledRemovals = unmatched.filter((row) => row.fulfilled_asset_id);
    if (fulfilledRemovals.length > 0) {
      const err = new Error('Items that already have an asset assigned cannot be removed; unassign the asset first.');
      err.statusCode = 409;
      throw err;
    }
    for (const row of unmatched) {
      await client.query('DELETE FROM onboarding_request_items WHERE id = $1', [row.id]);
    }
  });

  return getRequestById(id);
};

// Allowed onboarding status changes; completed is final.
const ALLOWED_REQUEST_STATUS_CHANGES = {
  pending: ['in_progress', 'arranged', 'cancelled'],
  in_progress: ['pending', 'arranged', 'cancelled'],
  arranged: ['in_progress', 'completed', 'cancelled'],
  completed: [],
  cancelled: ['pending'],
};

const updateRequestStatus = (id, status, user) => db.withTransaction(async (client) => {
  const { rows: [current] } = await client.query(
    'SELECT status, new_hire_email, linked_employee_id FROM onboarding_requests WHERE id = $1 FOR UPDATE', [id]
  );
  if (!current) {
    const err = new Error('Onboarding request not found');
    err.statusCode = 404;
    throw err;
  }
  if (status !== current.status && !ALLOWED_REQUEST_STATUS_CHANGES[current.status]?.includes(status)) {
    const err = new Error(`A ${current.status.replace('_', ' ')} request cannot be moved to ${status.replace('_', ' ')}.`);
    err.statusCode = 400;
    throw err;
  }
  // Completed is final, so assets still waiting for the new hire's employee
  // record are handed over now or, without one, would never be.
  const newHireId = status === 'completed' && current.status !== 'completed' && !current.linked_employee_id
    ? await findNewHire(client, current.new_hire_email) : null;
  if (newHireId) {
    await handOverReservedAssets(client, id, newHireId, user);
  } else if (status === 'completed' && current.status !== 'completed' && !current.linked_employee_id) {
    const { rows: waiting } = await client.query(
      `SELECT a.name FROM onboarding_request_items i JOIN assets a ON a.id = i.fulfilled_asset_id
       WHERE i.onboarding_request_id = $1 AND a.status = 'available' ORDER BY i.id`, [id]
    );
    if (waiting.length > 0) {
      throw failure(409, `${waiting.map((asset) => asset.name).join(', ')} not handed over yet: no employee record uses `
        + `${current.new_hire_email || 'this request (it has no email)'}. Add the employee with that email, or move the request back to In Progress and correct its email.`);
    }
  }
  const { rows } = await client.query(
    `UPDATE onboarding_requests
     SET status = $1, updated_at = NOW(),
         arranged_by = CASE WHEN $1 = 'arranged' THEN $2 ELSE arranged_by END,
         arranged_at = CASE WHEN $1 = 'arranged' THEN NOW() ELSE arranged_at END
     WHERE id = $3 RETURNING *`,
    [status, user.id, id]
  );
  return rows[0];
});

const fulfillItem = async (requestId, itemId, assetId, actorUser = null) => {
  const req = await getRequestById(requestId);
  if (!req) {
    const err = new Error('Onboarding request not found');
    err.statusCode = 404;
    throw err;
  }
  if (['cancelled', 'completed'].includes(req.status)) {
    const err = new Error(`Items on a ${req.status} request cannot be changed`);
    err.statusCode = 400;
    throw err;
  }
  const itemRow = req.items.find(i => i.id === itemId);
  if (!itemRow) {
    const err = new Error('Item not found in this request');
    err.statusCode = 404;
    throw err;
  }

  return db.withTransaction(async (client) => {
    // Lock the request and item, then re-check what was read above: two people
    // fulfilling the same item at once must not both hand out a device.
    const { rows: [lockedRequest] } = await client.query(
      'SELECT status, linked_employee_id, new_hire_email FROM onboarding_requests WHERE id = $1 FOR UPDATE', [requestId]
    );
    if (!lockedRequest || ['cancelled', 'completed'].includes(lockedRequest.status)) {
      const err = new Error(`Items on a ${lockedRequest?.status || 'removed'} request cannot be changed`);
      err.statusCode = 400;
      throw err;
    }
    const { rows: [lockedItem] } = await client.query(
      'SELECT fulfilled_asset_id FROM onboarding_request_items WHERE id = $1 AND onboarding_request_id = $2 FOR UPDATE',
      [itemId, requestId]
    );
    if (!lockedItem) {
      const err = new Error('Item not found in this request');
      err.statusCode = 404;
      throw err;
    }
    if (Number(lockedItem.fulfilled_asset_id || 0) !== Number(itemRow.fulfilled_asset_id || 0)) {
      const err = new Error('This item was just updated by someone else. Refresh and try again.');
      err.statusCode = 409;
      throw err;
    }

    const linkedEmployeeId = lockedRequest.linked_employee_id;
    const newHireId = linkedEmployeeId ? null : await findNewHire(client, lockedRequest.new_hire_email);
    if (itemRow.fulfilled_asset_id && itemRow.fulfilled_asset_id !== assetId) {
      // Only the new hire's own device blocks a swap; one that meanwhile went
      // to somebody else must be replaceable.
      const { rows: [previous] } = await client.query('SELECT status, assigned_to FROM assets WHERE id = $1', [itemRow.fulfilled_asset_id]);
      const holder = linkedEmployeeId || newHireId;
      if (previous?.status === 'in-use' && holder && Number(previous.assigned_to) === Number(holder)) {
        throw failure(409, 'The asset already handed out for this item must be returned before choosing another');
      }
    }

    if (assetId && itemRow.fulfilled_asset_id !== assetId) {
      const { rows: [asset] } = await client.query(
        'SELECT id, name, category_id, status, asset_type FROM assets WHERE id = $1 FOR UPDATE', [assetId]
      );
      if (!asset) {
        const err = new Error('Asset not found');
        err.statusCode = 404;
        throw err;
      }
      if (asset.status !== 'available' || asset.asset_type === 'client') {
        const err = new Error(`${asset.name} is not available company stock`);
        err.statusCode = 409;
        throw err;
      }
      if (itemRow.category_id && Number(asset.category_id) !== Number(itemRow.category_id)) {
        const err = new Error(`${asset.name} is not in the requested category`);
        err.statusCode = 400;
        throw err;
      }
      // A reserved asset stays "available" until the new hire exists, so make
      // sure no other open request has already claimed it.
      const { rows: claimed } = await client.query(
        `SELECT i.onboarding_request_id FROM onboarding_request_items i
         JOIN onboarding_requests r ON r.id = i.onboarding_request_id
         WHERE i.fulfilled_asset_id = $1 AND i.id <> $2 AND r.status NOT IN ('cancelled', 'completed')`,
        [assetId, itemId]
      );
      if (claimed.length > 0) {
        const err = new Error(`${asset.name} is already reserved for onboarding request #${claimed[0].onboarding_request_id}`);
        err.statusCode = 409;
        throw err;
      }

      // Hand it to the new hire now if their employee record exists;
      // otherwise it is assigned when the record is created.
      if (linkedEmployeeId) {
        await assetService.assignAsset(
          assetId, linkedEmployeeId, null, `Fulfilled via Onboarding Request #${requestId}`, actorUser,
          { requireAvailable: true, client }
        );
      }
    }

    const { rows } = await client.query(
      `UPDATE onboarding_request_items 
       SET fulfilled_asset_id = $1 
       WHERE id = $2 AND onboarding_request_id = $3 RETURNING *`,
      [assetId, itemId, requestId]
    );
    // Their record turned up since: this and everything else reserved for
    // them is handed over together.
    if (newHireId) await handOverReservedAssets(client, requestId, newHireId, actorUser);
    return rows[0];
  });
};

const getHrMetrics = async () => {
  const query = `
    SELECT
      (SELECT COUNT(*) FROM onboarding_requests WHERE status = 'pending') as pending_onboardings,
      (SELECT COUNT(*) FROM onboarding_requests WHERE status = 'arranged'
        AND date_trunc('month', arranged_at AT TIME ZONE $1) = date_trunc('month', NOW() AT TIME ZONE $1)) as arranged_this_month,
      (SELECT COUNT(*) FROM assets WHERE status = 'in-use' AND assigned_to IS NOT NULL AND asset_type <> 'client') as assets_allocated
  `;
  const { rows } = await db.pool.query(query, [APP_TIMEZONE]);
  return rows[0];
};

// Called when an employee record is created: links open onboarding requests
// for that email and hands over the assets reserved on them, in one
// transaction. Returns messages about reserved assets that are no longer
// available so the caller can show them instead of failing silently.
const assignFulfilledItemsToEmployee = async (employee, actorUser = null) => {
  const warnings = [];
  await db.withTransaction(async (client) => {
    const { rows: requests } = await client.query(
      `SELECT id FROM onboarding_requests
       WHERE LOWER(new_hire_email) = LOWER($1) AND linked_employee_id IS NULL
         AND status NOT IN ('cancelled', 'completed')
       FOR UPDATE`,
      [employee.email]
    );
    for (const request of requests) {
      warnings.push(...await handOverReservedAssets(client, request.id, employee.id, actorUser));
    }
  });
  return warnings;
};

module.exports = {
  assignFulfilledItemsToEmployee,
  getRequests,
  getRequestById,
  createRequest,
  updateRequestDetails,
  updateRequestStatus,
  fulfillItem,
  getHrMetrics
};
