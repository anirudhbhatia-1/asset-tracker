-- Rollback for 20261222100000_client_assets_never_in_stock.sql. Assets it
-- marked as returned stay returned (see their history). Afterwards delete
-- this migration's row from app_migrations.
BEGIN;
ALTER TABLE assets DROP CONSTRAINT IF EXISTS assets_client_never_in_stock;
COMMIT;
