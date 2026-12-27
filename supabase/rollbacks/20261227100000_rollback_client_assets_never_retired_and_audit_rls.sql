-- Rollback for 20261227100000_client_assets_never_retired_and_audit_rls.sql.
-- Afterwards delete this migration's row from app_migrations.
BEGIN;
ALTER TABLE assets DROP CONSTRAINT IF EXISTS assets_client_never_retired;
ALTER TABLE asset_audits DISABLE ROW LEVEL SECURITY;
ALTER TABLE asset_audit_items DISABLE ROW LEVEL SECURITY;
ALTER TABLE asset_audit_events DISABLE ROW LEVEL SECURITY;
COMMIT;
