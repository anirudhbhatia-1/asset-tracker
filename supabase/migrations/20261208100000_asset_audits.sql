-- Asset audits: someone checks, in person, everything an employee is on
-- record as holding (serialised assets and bulk items), records a result and
-- a remark per item, and closes the audit with an overall remark. Every step
-- lands on a timeline: who did what, and when.
--
-- An audit only records findings. It never changes an asset's status or
-- assignment; acting on a missing item stays a separate, deliberate step in
-- Inventory. Purely additive: no existing table changes.

CREATE TABLE IF NOT EXISTS asset_audits (
  id SERIAL PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'completed', 'cancelled')),
  -- Overall remark, written when the audit is completed.
  remarks TEXT,
  started_by INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_by INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- At most one open audit per employee.
CREATE UNIQUE INDEX IF NOT EXISTS asset_audits_one_open_per_employee
  ON asset_audits (employee_id) WHERE status = 'in_progress';
CREATE INDEX IF NOT EXISTS asset_audits_employee_idx ON asset_audits (employee_id, started_at DESC);
CREATE INDEX IF NOT EXISTS asset_audits_status_idx ON asset_audits (status);

-- One row per thing the employee held when the audit started. Names, serials
-- and quantities are copied so the record survives later changes.
CREATE TABLE IF NOT EXISTS asset_audit_items (
  id SERIAL PRIMARY KEY,
  audit_id INTEGER NOT NULL REFERENCES asset_audits(id) ON DELETE CASCADE,
  item_kind VARCHAR(10) NOT NULL CHECK (item_kind IN ('asset', 'stock')),
  asset_id INTEGER REFERENCES assets(id) ON DELETE SET NULL,
  stock_item_id INTEGER REFERENCES stock_items(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  serial_number TEXT,
  category_name TEXT,
  expected_quantity INTEGER NOT NULL DEFAULT 1 CHECK (expected_quantity > 0),
  found_quantity INTEGER CHECK (found_quantity IS NULL OR found_quantity >= 0),
  result VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (result IN ('pending', 'verified', 'damaged', 'missing')),
  remarks TEXT,
  checked_by INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS asset_audit_items_audit_idx ON asset_audit_items (audit_id);
CREATE INDEX IF NOT EXISTS asset_audit_items_asset_idx ON asset_audit_items (asset_id) WHERE asset_id IS NOT NULL;
-- Each asset / bulk item appears at most once per audit.
CREATE UNIQUE INDEX IF NOT EXISTS asset_audit_items_one_asset
  ON asset_audit_items (audit_id, asset_id) WHERE asset_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS asset_audit_items_one_stock_item
  ON asset_audit_items (audit_id, stock_item_id) WHERE stock_item_id IS NOT NULL;

-- The timeline. actor_name is copied so it reads the same after the person
-- who did it is removed from the directory.
CREATE TABLE IF NOT EXISTS asset_audit_events (
  id SERIAL PRIMARY KEY,
  audit_id INTEGER NOT NULL REFERENCES asset_audits(id) ON DELETE CASCADE,
  item_id INTEGER REFERENCES asset_audit_items(id) ON DELETE SET NULL,
  event_type VARCHAR(20) NOT NULL
    CHECK (event_type IN ('started', 'item_added', 'item_reopened', 'item_checked', 'item_rechecked', 'remark', 'completed', 'cancelled')),
  actor_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  actor_name TEXT,
  item_name TEXT,
  result VARCHAR(20),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS asset_audit_events_audit_idx ON asset_audit_events (audit_id, created_at, id);

INSERT INTO permissions (key, module, description) VALUES
  ('asset_audits:read',    'asset_audits', 'View asset audits, their findings and timelines'),
  ('asset_audits:perform', 'asset_audits', 'Start, check items on, add remarks to, complete or cancel asset audits')
ON CONFLICT (key) DO NOTHING;

-- Admin (IT) runs audits. Directors have every permission already.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.key LIKE 'asset_audits:%'
WHERE r.is_system AND r.name = 'Admin'
ON CONFLICT DO NOTHING;
