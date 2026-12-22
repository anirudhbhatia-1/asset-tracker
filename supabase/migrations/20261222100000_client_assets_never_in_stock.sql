-- A client-owned asset is either with an employee or back with its client;
-- it is never company stock. Assets recorded as 'available' (an Excel import
-- did this when the last holder had left) are corrected, and the database
-- refuses that state from now on, whichever way an asset is added or edited.
INSERT INTO asset_history (asset_id, event_type, performed_by, note)
SELECT id, 'updated', 'system', 'Marked as returned to client: client-owned assets are not kept in stock'
FROM assets WHERE asset_type = 'client' AND status = 'available';

UPDATE assets SET status = 'returned', assigned_to = NULL, assigned_date = NULL, updated_at = NOW()
WHERE asset_type = 'client' AND status = 'available';

ALTER TABLE assets DROP CONSTRAINT IF EXISTS assets_client_never_in_stock;
ALTER TABLE assets ADD CONSTRAINT assets_client_never_in_stock
  CHECK (asset_type <> 'client' OR status <> 'available');
