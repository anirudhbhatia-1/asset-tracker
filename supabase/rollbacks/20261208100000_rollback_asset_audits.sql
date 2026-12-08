-- Rollback for 20261208100000_asset_audits.sql. Roll the code back first.
-- Run by hand after a backup (this deletes every audit and its timeline);
-- afterwards delete this migration's row from app_migrations.
BEGIN;
DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE key LIKE 'asset_audits:%');
DELETE FROM permissions WHERE key LIKE 'asset_audits:%';
DROP TABLE IF EXISTS asset_audit_events;
DROP TABLE IF EXISTS asset_audit_items;
DROP TABLE IF EXISTS asset_audits;
COMMIT;
