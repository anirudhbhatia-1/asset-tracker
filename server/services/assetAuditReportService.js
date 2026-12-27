const { pool } = require('../db');
const { APP_TIMEZONE, todayISO } = require('../utils/dates');
const { escapeLike } = require('../utils/like');

// Read-only views over asset audits: the dashboard, one asset's audit
// history, and the reports (on screen, Excel and PDF from the same rows).

// Rows shown on screen; the files always have every row.
const SCREEN_ROWS = 200;

const percent = (part, whole) => (whole ? Math.floor((100 * part) / whole) : null);

/**
 * Everything each active employee holds now (devices, and bulk items as one
 * line each), with what their latest audit says about it. An item that audit
 * never covered is pending: never audited, or handed over since. So is a bulk
 * item they were given more of. $1: ignore audits finished before this date.
 */
const EMPLOYEE_STATUS_SQL = `
  WITH latest AS (
    SELECT DISTINCT ON (employee_id) id, employee_id, status, started_at, completed_at, completed_by, started_by
    FROM asset_audits
    WHERE status <> 'cancelled'
      AND ($1::date IS NULL OR status = 'in_progress' OR (completed_at AT TIME ZONE '${APP_TIMEZONE}')::date >= $1::date)
    ORDER BY employee_id, started_at DESC, id DESC
  ), held AS (
    SELECT a.assigned_to AS employee_id, COALESCE(i.result, 'pending') AS result
    FROM assets a
    LEFT JOIN latest l ON l.employee_id = a.assigned_to
    LEFT JOIN asset_audit_items i ON i.audit_id = l.id AND i.asset_id = a.id
      -- Returned and handed to them again since: that check was about the
      -- earlier handover.
      AND (l.status = 'in_progress' OR NOT EXISTS (
        SELECT 1 FROM asset_history h WHERE h.asset_id = a.id AND h.event_type = 'assigned'
          AND h.employee_id = l.employee_id AND h.event_at > i.checked_at))
    WHERE a.status = 'in-use'
    UNION ALL
    SELECT sh.employee_id,
           CASE WHEN i.id IS NULL OR sh.quantity > i.expected_quantity THEN 'pending' ELSE i.result END
    FROM stock_holdings sh
    LEFT JOIN latest l ON l.employee_id = sh.employee_id
    LEFT JOIN asset_audit_items i ON i.audit_id = l.id AND i.stock_item_id = sh.stock_item_id
  )
  SELECT e.id, e.name, e.email, e.department,
         COUNT(h.result)::int AS total,
         COUNT(*) FILTER (WHERE h.result = 'verified')::int AS verified,
         COUNT(*) FILTER (WHERE h.result = 'damaged')::int AS damaged,
         COUNT(*) FILTER (WHERE h.result = 'missing')::int AS missing,
         COUNT(*) FILTER (WHERE h.result = 'pending')::int AS pending,
         l.id AS audit_id, l.status AS audit_status, l.completed_at, au.name AS auditor,
         (SELECT MAX(done.completed_at) FROM asset_audits done
          WHERE done.employee_id = e.id AND done.status = 'completed') AS last_completed_at
  FROM employees e
  LEFT JOIN held h ON h.employee_id = e.id
  LEFT JOIN latest l ON l.employee_id = e.id
  LEFT JOIN employees au ON au.id = COALESCE(l.completed_by, l.started_by)
  WHERE e.deleted_at IS NULL
  GROUP BY e.id, l.id, l.status, l.completed_at, au.name
  HAVING COUNT(h.result) > 0 OR l.id IS NOT NULL
  ORDER BY LOWER(e.name), e.id`;

// not_started | in_progress | recheck (handed something new since) | completed
const statusOf = (row) => {
  if (!row.audit_id) return 'not_started';
  if (row.audit_status === 'in_progress') return 'in_progress';
  return row.pending > 0 ? 'recheck' : 'completed';
};

// A date range is a historical report. Select the last completion inside
// the period before joining its frozen checklist, including empty audits.
const COMPLETED_STATUS_SQL = `
  WITH latest AS (
    SELECT DISTINCT ON (employee_id) id, employee_id, status, completed_at, completed_by
    FROM asset_audits
    WHERE status = 'completed'
      AND ($1::date IS NULL OR (completed_at AT TIME ZONE '${APP_TIMEZONE}')::date >= $1)
      AND ($2::date IS NULL OR (completed_at AT TIME ZONE '${APP_TIMEZONE}')::date <= $2)
    ORDER BY employee_id, completed_at DESC, id DESC
  )
  SELECT e.id, e.name, e.email, e.department,
         COUNT(i.id)::int AS total,
         COUNT(*) FILTER (WHERE i.result = 'verified')::int AS verified,
         COUNT(*) FILTER (WHERE i.result = 'damaged')::int AS damaged,
         COUNT(*) FILTER (WHERE i.result = 'missing')::int AS missing,
         COUNT(*) FILTER (WHERE i.result = 'pending')::int AS pending,
         l.id AS audit_id, l.status AS audit_status, l.completed_at, au.name AS auditor
  FROM latest l JOIN employees e ON e.id = l.employee_id
  LEFT JOIN employees au ON au.id = l.completed_by
  LEFT JOIN asset_audit_items i ON i.audit_id = l.id
  GROUP BY e.id, l.id, l.status, l.completed_at, au.name
  ORDER BY LOWER(e.name), e.id`;

const listEmployeeStatus = async (since, period = null) => {
  const { rows } = period
    ? await pool.query(COMPLETED_STATUS_SQL, [period.from || null, period.to || null])
    : await pool.query(EMPLOYEE_STATUS_SQL, [since || null]);
  return rows.map((row) => ({
    employeeId: row.id,
    name: row.name,
    email: row.email,
    department: row.department || null,
    status: statusOf(row),
    auditId: row.audit_id || null,
    completedAt: row.completed_at || null,
    lastCompletedAt: row.last_completed_at || row.completed_at || null,
    auditorName: row.auditor || null,
    counts: {
      total: row.total, verified: row.verified, damaged: row.damaged, missing: row.missing, pending: row.pending,
    },
    completion: percent(row.total - row.pending, row.total),
  }));
};

const getOverview = async ({ since } = {}) => {
  const employees = await listEmployeeStatus(since);
  const counts = { total: 0, verified: 0, damaged: 0, missing: 0, pending: 0 };
  for (const person of employees) {
    for (const key of Object.keys(counts)) counts[key] += person.counts[key];
  }
  return {
    counts,
    completion: percent(counts.total - counts.pending, counts.total),
    employeeCount: employees.length,
    employeesCompleted: employees.filter((person) => person.status === 'completed').length,
    employees,
  };
};

// Every recorded check of one asset, newest first, whoever held it.
const getAssetFindings = async (assetId) => {
  const { rows } = await pool.query(`
    SELECT i.id, i.audit_id, i.result, i.remarks, i.checked_at, cb.name AS checked_by_name,
           e.name AS employee_name, au.status
    FROM asset_audit_items i
    JOIN asset_audits au ON au.id = i.audit_id AND au.status <> 'cancelled'
    JOIN employees e ON e.id = au.employee_id
    LEFT JOIN employees cb ON cb.id = i.checked_by
    WHERE i.asset_id = $1 AND i.checked_at IS NOT NULL
    ORDER BY i.checked_at DESC, i.id DESC`, [assetId]);
  return rows.map((row) => ({
    id: row.id,
    auditId: row.audit_id,
    auditStatus: row.status,
    result: row.result,
    remarks: row.remarks || null,
    checkedAt: row.checked_at,
    checkedByName: row.checked_by_name || null,
    employeeName: row.employee_name,
  }));
};

// ── Reports ──

const RESULT_LABELS = { verified: 'Verified', damaged: 'Damaged', missing: 'Missing', pending: 'Not checked' };
const STATUS_LABELS = {
  not_started: 'Not started', in_progress: 'In progress', recheck: 'New items to check', completed: 'Completed',
};
const ASSET_STATUS_LABELS = {
  available: 'In stock', 'in-use': 'In use', retired: 'Retired', returned: 'Returned to client',
};

const ITEM_COLUMNS = {
  assetTag: { key: 'assetTag', header: 'Asset ID', width: 14 },
  name: { key: 'name', header: 'Asset', width: 28 },
  serial: { key: 'serial', header: 'Serial number', width: 22 },
  category: { key: 'category', header: 'Category', width: 16 },
  employee: { key: 'employee', header: 'Employee', width: 20 },
  department: { key: 'department', header: 'Department', width: 14 },
  remarks: { key: 'remarks', header: 'Remark', width: 30 },
  checkedBy: { key: 'checkedBy', header: 'Checked by', width: 18 },
  checkedAt: { key: 'checkedAt', header: 'Checked on', width: 20, type: 'datetime' },
};

const FINDING_SELECT = `
  SELECT i.id, i.asset_tag, i.item_kind, i.serial_number, i.category_name, i.result, i.remarks,
         i.checked_at, i.expected_quantity, i.found_quantity, i.asset_id, i.stock_item_id, i.item_name,
         au.id AS audit_id, au.status AS audit_status, au.employee_id,
         e.name AS employee_name, e.department, cb.name AS checked_by_name
  FROM asset_audit_items i
  JOIN asset_audits au ON au.id = i.audit_id AND au.status <> 'cancelled'
  JOIN employees e ON e.id = au.employee_id
  LEFT JOIN employees cb ON cb.id = i.checked_by
  WHERE i.checked_at IS NOT NULL AND i.result <> 'pending'`;

const findingFilters = ({ from, to, q }, params) => {
  const conditions = [];
  const add = (value, sql) => { params.push(value); conditions.push(sql(`$${params.length}`)); };
  const checkedOn = `(f.checked_at AT TIME ZONE '${APP_TIMEZONE}')::date`;
  if (from) add(from, (p) => `${checkedOn} >= ${p}::date`);
  if (to) add(to, (p) => `${checkedOn} <= ${p}::date`);
  if (q) {
    add(`%${escapeLike(q)}%`, (p) => `(f.item_name ILIKE ${p} OR f.asset_tag ILIKE ${p}
      OR f.serial_number ILIKE ${p} OR f.employee_name ILIKE ${p} OR f.department ILIKE ${p} OR f.category_name ILIKE ${p})`);
  }
  return conditions.length ? ` AND ${conditions.join(' AND ')}` : '';
};

const findingRow = (row) => ({
  assetTag: row.asset_tag || (row.item_kind === 'stock' ? 'Bulk item' : ''),
  name: row.item_kind === 'stock' ? `${row.item_name} (${row.found_quantity} of ${row.expected_quantity} found)` : row.item_name,
  serial: row.serial_number || '',
  category: row.category_name || '',
  employee: row.employee_name,
  department: row.department || '',
  result: RESULT_LABELS[row.result],
  remarks: row.remarks || '',
  checkedBy: row.checked_by_name || '',
  checkedAt: row.checked_at,
  auditId: row.audit_id,
  auditStatus: STATUS_LABELS[row.audit_status],
});

// Items whose most recent check says missing (or damaged). A later check
// that finds the item takes it off the report by itself.
const latestFindingReport = (result, title, fileName) => async (filters) => {
  const params = [result];
  const { rows } = await pool.query(`
    WITH findings AS (${FINDING_SELECT}),
    f AS (
      SELECT DISTINCT ON (
        CASE WHEN asset_id IS NOT NULL THEN 'asset-' || asset_id
             WHEN asset_tag IS NOT NULL THEN 'tag-' || asset_tag -- since deleted
             WHEN stock_item_id IS NOT NULL THEN 'stock-' || stock_item_id || '-' || employee_id
             ELSE 'item-' || id END) *
      FROM findings
      ORDER BY CASE WHEN asset_id IS NOT NULL THEN 'asset-' || asset_id
             WHEN asset_tag IS NOT NULL THEN 'tag-' || asset_tag -- since deleted
             WHEN stock_item_id IS NOT NULL THEN 'stock-' || stock_item_id || '-' || employee_id
             ELSE 'item-' || id END, checked_at DESC, id DESC
    )
    SELECT f.*, a.status AS asset_status, holder.name AS holder_name
    FROM f
    LEFT JOIN assets a ON a.id = f.asset_id
    LEFT JOIN employees holder ON holder.id = a.assigned_to
    WHERE f.result = $1${findingFilters(filters, params)}
    ORDER BY f.checked_at DESC, f.id DESC`, params);
  const currently = (row) => {
    if (row.item_kind === 'stock') return '';
    if (!row.asset_status) return 'Deleted';
    return row.asset_status === 'in-use' && row.holder_name
      ? `With ${row.holder_name}` : ASSET_STATUS_LABELS[row.asset_status] || row.asset_status;
  };
  return {
    title,
    fileName,
    columns: [
      ITEM_COLUMNS.assetTag, ITEM_COLUMNS.name, ITEM_COLUMNS.serial, ITEM_COLUMNS.category,
      { ...ITEM_COLUMNS.employee, header: 'Audited employee' }, ITEM_COLUMNS.department, ITEM_COLUMNS.remarks,
      { ...ITEM_COLUMNS.checkedBy, header: 'Reported by' }, { ...ITEM_COLUMNS.checkedAt, header: 'Reported on' },
      { key: 'currently', header: 'Record now', width: 20 },
    ],
    rows: rows.map((row) => ({ ...findingRow(row), currently: currently(row) })),
  };
};

const REPORTS = {
  // One line per employee. Dates pick audits completed in the range.
  employees: async ({ from, to, q }) => {
    const term = (q || '').toLowerCase();
    const period = from || to ? { from, to } : null;
    const people = (await listEmployeeStatus(null, period)).filter(person =>
      !term || [person.name, person.email, person.department].join(' ').toLowerCase().includes(term));
    const count = (key, header) => ({ key, header, width: 10, type: 'number' });
    return {
      title: 'Employee-wise asset audit report',
      fileName: 'Employee_Audit_Report',
      columns: [
        { ...ITEM_COLUMNS.employee, width: 22 },
        { key: 'email', header: 'Email', width: 30 },
        ITEM_COLUMNS.department,
        { key: 'status', header: 'Audit status', width: 17 },
        count('total', 'Total'), count('verified', 'Verified'), count('damaged', 'Damaged'),
        count('missing', 'Missing'), count('pending', 'Pending'),
        { key: 'completion', header: 'Complete', width: 10 },
        { key: 'completedAt', header: 'Last completed', width: 17, type: 'datetime' },
        { key: 'auditor', header: 'Auditor', width: 18 },
      ],
      rows: people.map((person) => ({
        employee: person.name,
        email: person.email,
        department: person.department || '',
        status: STATUS_LABELS[person.status],
        ...person.counts,
        completion: person.completion === null ? '' : `${person.completion}%`,
        completedAt: person.lastCompletedAt,
        auditor: person.auditorName || '',
        auditId: person.auditId,
      })),
    };
  },

  // Every recorded check, grouped by asset.
  assets: async (filters) => {
    const params = [];
    const { rows } = await pool.query(`
      WITH f AS (${FINDING_SELECT})
      SELECT * FROM f WHERE true${findingFilters(filters, params)}
      ORDER BY f.asset_tag NULLS LAST, f.item_name, f.checked_at DESC, f.id DESC`, params);
    return {
      title: 'Asset-wise audit history',
      fileName: 'Asset_Audit_History',
      columns: [
        ITEM_COLUMNS.assetTag, ITEM_COLUMNS.name, ITEM_COLUMNS.serial, ITEM_COLUMNS.category,
        { ...ITEM_COLUMNS.employee, header: 'Audited employee' },
        { key: 'result', header: 'Result', width: 11 },
        ITEM_COLUMNS.remarks, ITEM_COLUMNS.checkedBy, ITEM_COLUMNS.checkedAt,
        { key: 'auditStatus', header: 'Audit', width: 12 },
      ],
      rows: rows.map(findingRow),
    };
  },

  missing: latestFindingReport('missing', 'Missing asset report', 'Missing_Asset_Report'),
  damaged: latestFindingReport('damaged', 'Damaged asset report', 'Damaged_Asset_Report'),
};

const REPORT_TYPES = Object.keys(REPORTS);

const buildReport = async (type, filters = {}) => {
  const report = await REPORTS[type](filters);
  const { from, to, q } = filters;
  const period = from || to ? `${from || 'start'} to ${to || todayISO()}` : 'All dates';
  return {
    ...report,
    filters: [period, q && `Search: ${q}`].filter(Boolean).join(' | '),
    generatedAt: new Date().toISOString(),
  };
};

module.exports = { getOverview, getAssetFindings, buildReport, REPORT_TYPES, SCREEN_ROWS };
