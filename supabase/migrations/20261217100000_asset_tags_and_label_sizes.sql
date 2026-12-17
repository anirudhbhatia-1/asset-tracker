-- Permanent internal Asset IDs and QR label sizes per category. Company
-- assets are TV-LAP-0001, client-owned ones CLI-LAP-0001, each with its own
-- numbering.
--
-- The database assigns the Asset ID on every insert (form, accessories, CSV,
-- Excel) and refuses to change it, so no code path can skip, duplicate,
-- reuse or edit one. Purely additive: serial numbers, existing QR codes and
-- the previous version of the app keep working.

-- ── Category settings ──
-- Code used in the Asset IDs of new assets. Adaptors, headsets, stands,
-- mounts and anything unrecognised are accessories (ACC).
CREATE OR REPLACE FUNCTION default_tag_prefix(category_name TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN n ~ '(stand|mount|adaptor|adapter|charger|bag|cable|hub|dock|cover|sleeve|accessor)' THEN 'ACC'
    WHEN n ~ '(laptop|notebook|macbook)' THEN 'LAP'
    WHEN n ~ '(desktop|workstation|all-in-one)' THEN 'DSK'
    WHEN n ~ '(monitor|display|screen)' THEN 'MON'
    WHEN n ~ '(printer|scanner|plotter)' THEN 'PRN'
    WHEN n ~ '(network|router|switch|firewall|access point|modem|wi-?fi)' THEN 'NET'
    WHEN n ~ '(phone|mobile|tablet|ipad)' AND n !~ '(headphone|earphone|microphone)' THEN 'MOB'
    ELSE 'ACC'
  END
  FROM (SELECT lower(coalesce(category_name, '')) AS n) s
$$;

ALTER TABLE categories
  ADD COLUMN IF NOT EXISTS tag_prefix VARCHAR(4) CHECK (tag_prefix ~ '^[A-Z]{2,4}$'),
  -- Label size in millimetres. NULL = the app's default for the category.
  ADD COLUMN IF NOT EXISTS label_qr_mm NUMERIC(4,1) CHECK (label_qr_mm BETWEEN 10 AND 60),
  ADD COLUMN IF NOT EXISTS label_width_mm NUMERIC(4,1) CHECK (label_width_mm BETWEEN 14 AND 100),
  ADD COLUMN IF NOT EXISTS label_height_mm NUMERIC(4,1) CHECK (label_height_mm BETWEEN 14 AND 100),
  ADD COLUMN IF NOT EXISTS label_layout VARCHAR(10) CHECK (label_layout IN ('full', 'compact'));

UPDATE categories SET tag_prefix = default_tag_prefix(name) WHERE tag_prefix IS NULL;

CREATE OR REPLACE FUNCTION set_category_tag_prefix() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  NEW.tag_prefix := COALESCE(NEW.tag_prefix, default_tag_prefix(NEW.name));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS categories_tag_prefix ON categories;
CREATE TRIGGER categories_tag_prefix BEFORE INSERT OR UPDATE ON categories
  FOR EACH ROW EXECUTE FUNCTION set_category_tag_prefix();
ALTER TABLE categories ALTER COLUMN tag_prefix SET NOT NULL;

-- ── Asset IDs ──
-- The last number handed out per series (TV-LAP, CLI-LAP, TV-MON...). Never
-- goes down, so the ID of a deleted asset is not given to another one.
CREATE TABLE IF NOT EXISTS asset_tag_counters (
  series VARCHAR(8) PRIMARY KEY,
  last_number INTEGER NOT NULL CHECK (last_number >= 0)
);
ALTER TABLE asset_tag_counters ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION asset_tag_series(asset_type TEXT, code TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN asset_type = 'client' THEN 'CLI-' ELSE 'TV-' END || COALESCE(code, 'ACC')
$$;

-- At least four digits; grows past 9999 instead of being cut off.
CREATE OR REPLACE FUNCTION format_asset_tag(series TEXT, n BIGINT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT series || '-' || lpad(n::text, GREATEST(4, length(n::text)), '0')
$$;

ALTER TABLE assets ADD COLUMN IF NOT EXISTS asset_tag VARCHAR(20);

-- Existing assets, oldest first. updated_at is left alone.
WITH untagged AS (
  SELECT a.id, asset_tag_series(a.asset_type, c.tag_prefix) AS series
  FROM assets a LEFT JOIN categories c ON c.id = a.category_id
  WHERE a.asset_tag IS NULL
), numbered AS (
  SELECT u.id, u.series,
         ROW_NUMBER() OVER (PARTITION BY u.series ORDER BY u.id) + COALESCE(k.last_number, 0) AS n
  FROM untagged u LEFT JOIN asset_tag_counters k ON k.series = u.series
), tagged AS (
  UPDATE assets a SET asset_tag = format_asset_tag(numbered.series, numbered.n)
  FROM numbered WHERE numbered.id = a.id
  RETURNING numbered.series, numbered.n
)
INSERT INTO asset_tag_counters (series, last_number)
SELECT series, MAX(n) FROM tagged GROUP BY series
ON CONFLICT (series) DO UPDATE SET last_number = EXCLUDED.last_number;

ALTER TABLE assets ALTER COLUMN asset_tag SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS assets_asset_tag_unique ON assets (asset_tag);

CREATE OR REPLACE FUNCTION assign_asset_tag() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  code TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.asset_tag IS DISTINCT FROM OLD.asset_tag THEN
      RAISE EXCEPTION 'Asset ID % is permanent and cannot be changed', OLD.asset_tag;
    END IF;
    RETURN NEW;
  END IF;
  SELECT c.tag_prefix INTO code FROM categories c WHERE c.id = NEW.category_id;
  -- One lock for every series: two imports taking several of them in different
  -- orders would otherwise deadlock. Held until the transaction ends, so a
  -- rolled-back import (the check step) hands its numbers back.
  PERFORM pg_advisory_xact_lock(7420261217);
  INSERT INTO asset_tag_counters AS k (series, last_number) VALUES (asset_tag_series(NEW.asset_type, code), 1)
  ON CONFLICT (series) DO UPDATE SET last_number = k.last_number + 1
  RETURNING format_asset_tag(k.series, k.last_number) INTO NEW.asset_tag;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS assets_assign_tag ON assets;
CREATE TRIGGER assets_assign_tag BEFORE INSERT OR UPDATE OF asset_tag ON assets
  FOR EACH ROW EXECUTE FUNCTION assign_asset_tag();

-- ── Audits ──
-- Copied like the name and serial, so reports still show it after the asset
-- record is deleted.
ALTER TABLE asset_audit_items ADD COLUMN IF NOT EXISTS asset_tag VARCHAR(20);
UPDATE asset_audit_items i SET asset_tag = a.asset_tag
FROM assets a WHERE a.id = i.asset_id AND i.asset_tag IS NULL;

-- The Asset ID on the printed label. NULL on labels printed before Asset IDs
-- existed: those carry the serial number and still scan.
ALTER TABLE asset_audit_qr_prints ADD COLUMN IF NOT EXISTS asset_tag VARCHAR(20);
