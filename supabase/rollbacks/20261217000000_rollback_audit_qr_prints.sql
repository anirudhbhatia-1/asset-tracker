-- Rollback for 20261217000000_audit_qr_prints.sql (run it before rolling back
-- 20261208100000_asset_audits.sql, whose tables it refers to). The record of
-- which labels were printed is lost. Afterwards delete this migration's row
-- from app_migrations.
BEGIN;
DROP TABLE IF EXISTS asset_audit_qr_prints;
COMMIT;
