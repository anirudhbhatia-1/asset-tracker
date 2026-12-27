-- A client-owned asset is the client's to retire: here it is only in use or
-- returned to the client. The app refuses anything else; now the database
-- does too.
INSERT INTO asset_history (asset_id, event_type, performed_by, note)
SELECT id, 'updated', 'system', 'Marked as returned to client: client-owned assets are not retired here'
FROM assets WHERE asset_type = 'client' AND status = 'retired';

UPDATE assets SET status = 'returned', assigned_to = NULL, assigned_date = NULL, updated_at = NOW()
WHERE asset_type = 'client' AND status = 'retired';

ALTER TABLE assets DROP CONSTRAINT IF EXISTS assets_client_never_retired;
ALTER TABLE assets ADD CONSTRAINT assets_client_never_retired
  CHECK (asset_type <> 'client' OR status <> 'retired');

-- Same protection as every other table: only the API's own connection reads
-- them, never Supabase's public API.
ALTER TABLE asset_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE asset_audit_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE asset_audit_events ENABLE ROW LEVEL SECURITY;
