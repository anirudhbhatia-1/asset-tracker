// In-memory stand-in for the tables the importers touch, so import tests run
// the real SQL call sequence (lookups, savepoints, inserts, parent links)
// without a database. Not a test file itself.
import { vi } from 'vitest';

export const createImportTestDb = ({
  employees = [],
  categories = [],
  locations = [],
  assets = [],
  failInsertFor = [],
  importRunning = false,
} = {}) => {
  const state = {
    categories: categories.map((category, index) => ({ id: index + 1, ...category })),
    assets: assets.map((asset, index) => ({ id: 1000 + index, ...asset })),
    history: [],
    outcome: null,
  };
  let nextId = 5000;
  let savepoint = null;
  const snapshot = () => ({ assets: state.assets.map((asset) => ({ ...asset })), categories: [...state.categories] });
  const restore = (saved) => { state.assets = saved.assets; state.categories = saved.categories; };

  const pool = {
    query: vi.fn(async (sql) => {
      if (/FROM employees/.test(sql)) return { rows: employees };
      if (/FROM categories/.test(sql)) return { rows: state.categories.map(({ id, name }) => ({ id, name })) };
      if (/FROM locations/.test(sql)) return { rows: locations.map((name) => ({ name })) };
      if (/FROM assets/.test(sql)) {
        return {
          rows: state.assets.map(({
            id, serial_number, status = 'available', asset_type = 'company', assigned_to = null, assigned_date = null, last_released_on = null,
            parent_id = null, name, model, brand, location, cost_cents,
          }) => ({ id, serial_number, status, asset_type, assigned_to, assigned_date, last_released_on, parent_id, name, model, brand, location, cost_cents })),
        };
      }
      throw new Error(`Unexpected pool query: ${sql}`);
    }),
  };

  const client = {
    query: vi.fn(async (sql, params = []) => {
      const text = sql.trim();
      if (/pg_try_advisory_xact_lock/.test(text)) return { rows: [{ claimed: !importRunning }] };
      if (/^SAVEPOINT/.test(text)) { savepoint = snapshot(); return { rows: [] }; }
      if (/^RELEASE SAVEPOINT/.test(text)) { savepoint = null; return { rows: [] }; }
      if (/^ROLLBACK TO SAVEPOINT/.test(text)) { restore(savepoint); savepoint = null; return { rows: [] }; }
      if (/INSERT INTO categories/.test(text)) {
        const category = { id: nextId++, name: params[0] };
        state.categories.push(category);
        return { rows: [{ id: category.id }] };
      }
      if (/INSERT INTO assets/.test(text)) {
        const columns = text.match(/INSERT INTO assets\s*\(([^)]*)\)/)[1].split(',').map((column) => column.trim());
        const asset = { id: nextId++ };
        params.forEach((value, index) => { asset[columns[index]] = value; });
        if (failInsertFor.includes(asset.serial_number)) throw new Error(`simulated failure for ${asset.serial_number}`);
        if (state.assets.some((existing) => existing.serial_number === asset.serial_number)) {
          throw new Error('duplicate key value violates unique constraint "assets_serial_number_key"');
        }
        state.assets.push(asset);
        return { rows: [{ id: asset.id }] };
      }
      if (/UPDATE assets SET parent_id/.test(text)) {
        const [parentId, childId] = params;
        const parent = state.assets.find((row) => row.id === parentId);
        const asset = state.assets.find((row) => row.id === childId);
        if (!asset || parent?.parent_id || state.assets.some((row) => row.parent_id === childId)) return { rows: [], rowCount: 0 };
        asset.parent_id = parentId;
        return { rows: [], rowCount: 1 };
      }
      if (/^SELECT a\.id, a\.status/.test(text)) {
        const asset = state.assets.find((row) => row.id === params[0]);
        return { rows: asset ? [{ status: 'available', asset_type: 'company', assigned_to: null, assigned_date: null, last_released_on: null, ...asset }] : [] };
      }
      if (/^SELECT status, assigned_to/.test(text)) {
        const asset = state.assets.find((row) => row.id === params[0]);
        return { rows: asset ? [{ status: asset.status || 'available', assigned_to: asset.assigned_to ?? null, assigned_date: asset.assigned_date ?? null }] : [] };
      }
      throw new Error(`Unexpected transaction query: ${sql}`);
    }),
  };

  const withTransaction = async (callback) => {
    const saved = snapshot();
    try {
      const result = await callback(client);
      state.outcome = 'committed';
      return result;
    } catch (err) {
      restore(saved);
      state.outcome = 'rolled back';
      throw err;
    }
  };

  const logEvent = vi.fn(async (assetId, eventType, actor, employeeId, note) => {
    state.history.push({ assetId, eventType, employeeId, note });
  });

  // Stand-ins for assetService.assignAsset / returnAsset / retireAsset when
  // they run inside the import's transaction.
  const find = (id) => state.assets.find((row) => row.id === id);
  const assetActions = {
    assign: vi.fn(async (id, employeeId, assignedDate) => {
      const asset = find(id);
      if (asset.status === 'retired') throw new Error('Cannot assign a retired asset');
      Object.assign(asset, { status: 'in-use', assigned_to: employeeId, assigned_date: assignedDate });
    }),
    return: vi.fn(async (id) => {
      const asset = find(id);
      Object.assign(asset, { status: asset.asset_type === 'client' ? 'returned' : 'available', assigned_to: null, assigned_date: null });
    }),
    retire: vi.fn(async (id) => {
      Object.assign(find(id), { status: 'retired', assigned_to: null, assigned_date: null });
    }),
  };

  const bySerial = (serial) => state.assets.find((asset) => asset.serial_number === serial);
  return {
    pool, client, withTransaction, logEvent, assetActions, state, bySerial,
    dependencies: { pool, withTransaction, logEvent, assetActions },
  };
};

export const STANDARD_CATEGORIES = ['Laptop', 'Monitor', 'Keyboard & Mouse', 'Audio & Headset', 'Adaptor', 'Laptop Stand']
  .map((name) => ({ name }));
