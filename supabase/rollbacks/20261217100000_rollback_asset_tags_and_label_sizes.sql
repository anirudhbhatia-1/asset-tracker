-- Rollback for 20261217100000_asset_tags_and_label_sizes.sql. Roll the code
-- back first. Run by hand after a backup: printed labels that carry an Asset
-- ID (TV-LAP-0001) stop scanning, and re-applying the migration later may
-- number assets differently. Afterwards delete this migration's row from
-- app_migrations.
BEGIN;
ALTER TABLE asset_audit_qr_prints DROP COLUMN IF EXISTS asset_tag;
ALTER TABLE asset_audit_items DROP COLUMN IF EXISTS asset_tag;
DROP TRIGGER IF EXISTS assets_assign_tag ON assets;
DROP FUNCTION IF EXISTS assign_asset_tag();
ALTER TABLE assets DROP COLUMN IF EXISTS asset_tag;
DROP TABLE IF EXISTS asset_tag_counters;
DROP FUNCTION IF EXISTS format_asset_tag(TEXT, BIGINT);
DROP FUNCTION IF EXISTS asset_tag_series(TEXT, TEXT);
DROP TRIGGER IF EXISTS categories_tag_prefix ON categories;
DROP FUNCTION IF EXISTS set_category_tag_prefix();
ALTER TABLE categories
  DROP COLUMN IF EXISTS tag_prefix,
  DROP COLUMN IF EXISTS label_qr_mm,
  DROP COLUMN IF EXISTS label_width_mm,
  DROP COLUMN IF EXISTS label_height_mm,
  DROP COLUMN IF EXISTS label_layout;
DROP FUNCTION IF EXISTS default_tag_prefix(TEXT);
COMMIT;
