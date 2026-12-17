-- Only explicit, successful print confirmations are recorded.
CREATE TABLE IF NOT EXISTS asset_audit_qr_prints (
  item_id integer PRIMARY KEY REFERENCES asset_audit_items(id) ON DELETE CASCADE,
  serial_number text NOT NULL,
  printed_at timestamptz NOT NULL DEFAULT now(),
  printed_by integer REFERENCES employees(id) ON DELETE SET NULL
);
ALTER TABLE asset_audit_qr_prints ENABLE ROW LEVEL SECURITY;
