const { pool } = require('../db');

const mapHistory = (row) => {
  if (!row) return null;
  return {
    id: row.id,
    assetId: row.asset_id,
    assetName: row.asset_name || null,
    assetSerialNumber: row.asset_serial_number || null,
    eventType: row.event_type,
    performedBy: row.actor_name || row.performed_by || 'System',
    employeeId: row.employee_id || null,
    employeeName: row.employee_name || null,
    note: row.note || null,
    eventAt: row.event_at,
  };
};

const getRecentHistory = async (limit = 20) => {
  const result = await pool.query(`
    SELECT h.*, a.name AS asset_name, a.serial_number AS asset_serial_number, e.name AS employee_name, actor.name AS actor_name
    FROM asset_history h
    LEFT JOIN assets a ON h.asset_id = a.id
    LEFT JOIN employees e ON h.employee_id = e.id
    LEFT JOIN employees actor ON h.actor_id = actor.id
    ORDER BY h.event_at DESC, h.id DESC
    LIMIT $1
  `, [limit]);

  return result.rows.map(mapHistory);
};

const getAssetHistory = async (assetId, client = pool) => {
  const result = await client.query(`
    SELECT h.*, a.name AS asset_name, a.serial_number AS asset_serial_number, e.name AS employee_name, actor.name AS actor_name
    FROM asset_history h
    LEFT JOIN assets a ON h.asset_id = a.id
    LEFT JOIN employees e ON h.employee_id = e.id
    LEFT JOIN employees actor ON h.actor_id = actor.id
    WHERE h.asset_id = $1
    ORDER BY h.event_at DESC, h.id DESC
  `, [assetId]);

  return result.rows.map(mapHistory);
};

// Internal helper for logging append-only immutable audit events
const logEvent = async (assetId, eventType, actorUser = null, employeeId = null, note = null, eventAt = null, client = pool) => {
  const actorId = actorUser?.id || null;
  const actorName = actorUser?.name || actorUser?.email || 'System';

  const result = await client.query(`
    INSERT INTO asset_history (asset_id, event_type, performed_by, actor_id, employee_id, note, event_at)
    VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, NOW()))
    RETURNING id
  `, [assetId, eventType, actorName, actorId, employeeId, note, eventAt]);

  return result.rows[0].id;
};

// Many events in few round trips, for bulk work such as imports: one
// multi-row INSERT per chunk, in the order given. Each event is
// { assetId, eventType, employeeId, note }.
const HISTORY_INSERT_CHUNK = 1000; // 6 parameters each, well under Postgres's 65,535
const logEvents = async (events, actorUser = null, client = pool) => {
  const actorId = actorUser?.id || null;
  const actorName = actorUser?.name || actorUser?.email || 'System';
  for (let start = 0; start < events.length; start += HISTORY_INSERT_CHUNK) {
    const chunk = events.slice(start, start + HISTORY_INSERT_CHUNK);
    const params = [];
    const values = chunk.map((event) => {
      params.push(event.assetId, event.eventType, actorName, actorId, event.employeeId ?? null, event.note ?? null);
      const p = params.length - 5;
      return `($${p}, $${p + 1}, $${p + 2}, $${p + 3}, $${p + 4}, $${p + 5}, NOW())`;
    });
    await client.query(`
      INSERT INTO asset_history (asset_id, event_type, performed_by, actor_id, employee_id, note, event_at)
      VALUES ${values.join(', ')}
    `, params);
  }
};

module.exports = {
  logEvents,
  getRecentHistory,
  getAssetHistory,
  logEvent,
};
