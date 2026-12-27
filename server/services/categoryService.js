const { pool } = require('../db');
const { queryPage } = require('../utils/pagination');
const { LABEL_COLUMNS, mapLabelSettings } = require('../utils/labelSettings');

const mapCategory = (row) => {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description || null,
    badgeChar: row.badge_char || null,
    color: row.color || null,
    // Code in the Asset IDs of new assets in this category (TV-LAP-0001).
    tagPrefix: row.tag_prefix,
    labelSettings: mapLabelSettings(row),
    createdAt: row.created_at,
    assetCount: row.asset_count !== undefined ? Number(row.asset_count) : undefined,
    // Used by anything at all (client assets and bulk items too): not deletable.
    inUse: row.in_use,
  };
};

const IN_USE_SQL = `(EXISTS (SELECT 1 FROM assets used WHERE used.category_id = c.id)
             OR EXISTS (SELECT 1 FROM stock_items item WHERE item.category_id = c.id AND item.deleted_at IS NULL)
  OR EXISTS (SELECT 1 FROM onboarding_request_items oi JOIN onboarding_requests r ON r.id = oi.onboarding_request_id
             WHERE oi.category_id = c.id AND r.status NOT IN ('completed', 'cancelled'))
  OR EXISTS (SELECT 1 FROM tickets t WHERE t.category_id = c.id AND t.status IN ('open', 'in_progress')))`;

const CATEGORY_LIST_SQL = `
    SELECT c.id, c.name, c.description, c.badge_char, c.color, c.created_at, c.tag_prefix, ${LABEL_COLUMNS},
           COUNT(a.id) AS asset_count, ${IN_USE_SQL} AS in_use{{total}}
    FROM categories c
    LEFT JOIN assets a ON c.id = a.category_id AND a.asset_type <> 'client'
    GROUP BY c.id
    ORDER BY c.name ASC`;

// With `page` ({ limit, offset }) returns { rows, total } for that page.
const getCategories = async (page = null) => {
  if (page) {
    const { rows, total } = await queryPage(pool, `${CATEGORY_LIST_SQL}, c.id ASC`, [], page);
    return { rows: rows.map(mapCategory), total };
  }
  const result = await pool.query(CATEGORY_LIST_SQL.replace('{{total}}', ''));
  return result.rows.map(mapCategory);
};

const getCategoryById = async (id) => {
  const result = await pool.query(`
    SELECT c.id, c.name, c.description, c.badge_char, c.color, c.created_at, c.tag_prefix, ${LABEL_COLUMNS},
           COUNT(a.id) AS asset_count, ${IN_USE_SQL} AS in_use
    FROM categories c
    LEFT JOIN assets a ON c.id = a.category_id AND a.asset_type <> 'client'
    WHERE c.id = $1
    GROUP BY c.id
  `, [id]);
  
  if (result.rows.length === 0) {
    const err = new Error('Category not found');
    err.statusCode = 404;
    throw err;
  }
  return mapCategory(result.rows[0]);
};

const createCategory = async (data) => {
  const { name, description, badgeChar, color, tagPrefix } = data;
  const label = data.labelSettings || {};

  // Check unique name
  const existing = await pool.query('SELECT id FROM categories WHERE name = $1', [name]);
  if (existing.rows.length > 0) {
    const err = new Error('Category name already exists');
    err.statusCode = 409;
    throw err;
  }

  const result = await pool.query(`
    INSERT INTO categories (name, description, badge_char, color, tag_prefix,
                            label_qr_mm, label_width_mm, label_height_mm, label_layout, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
    RETURNING id
  `, [name, description ?? null, badgeChar ?? null, color ?? null, tagPrefix || null,
    label.qrMm ?? null, label.widthMm ?? null, label.heightMm ?? null, label.layout ?? null]);

  return getCategoryById(result.rows[0].id);
};

const updateCategory = async (id, data) => {
  const current = await getCategoryById(id); // throws 404 if not found
  const { name, description, badgeChar, color, tagPrefix } = data;
  // Sent as a whole: a size left out (or null) goes back to the default.
  const label = data.labelSettings === undefined ? current.labelSettings : data.labelSettings || {};

  if (name && name !== current.name) {
    const existing = await pool.query('SELECT id FROM categories WHERE name = $1 AND id != $2', [name, id]);
    if (existing.rows.length > 0) {
      const err = new Error('Category name already exists');
      err.statusCode = 409;
      throw err;
    }
  }

  await pool.query(`
    UPDATE categories
    SET name = $1,
        description = $2,
        badge_char = $3,
        color = $4,
        tag_prefix = $5,
        label_qr_mm = $6,
        label_width_mm = $7,
        label_height_mm = $8,
        label_layout = $9
    WHERE id = $10
  `, [
    name !== undefined ? name : current.name,
    description !== undefined ? description : current.description,
    badgeChar !== undefined ? badgeChar : current.badgeChar,
    color !== undefined ? color : current.color,
    tagPrefix || current.tagPrefix,
    label.qrMm ?? null,
    label.widthMm ?? null,
    label.heightMm ?? null,
    label.layout ?? null,
    id
  ]);

  return getCategoryById(id);
};

const deleteCategory = async (id) => {
  await getCategoryById(id); // throws 404 if not found

  // Check if any assets reference this category
  const countRes = await pool.query('SELECT COUNT(*) as count FROM assets WHERE category_id = $1', [id]);
  if (Number(countRes.rows[0].count) > 0) {
    const err = new Error(`Cannot delete category: referenced by ${countRes.rows[0].count} asset(s)`);
    err.statusCode = 409;
    throw err;
  }
  const stockRes = await pool.query(
    'SELECT COUNT(*) AS count FROM stock_items WHERE category_id = $1 AND deleted_at IS NULL', [id]
  );
  if (Number(stockRes.rows[0].count) > 0) {
    const err = new Error(`Cannot delete category: used by ${stockRes.rows[0].count} bulk item(s)`);
    err.statusCode = 409;
    throw err;
  }

  // Deleting it would erase what these still ask for.
  const { rows: [open] } = await pool.query(`
    SELECT (SELECT COUNT(*) FROM onboarding_request_items i JOIN onboarding_requests r ON r.id = i.onboarding_request_id
            WHERE i.category_id = $1 AND r.status NOT IN ('completed', 'cancelled'))::int AS onboarding,
           (SELECT COUNT(*) FROM tickets WHERE category_id = $1 AND status IN ('open', 'in_progress'))::int AS tickets`, [id]);
  if (open.onboarding + open.tickets > 0) {
    const err = new Error('Cannot delete category: open onboarding requests or tickets still ask for it');
    err.statusCode = 409;
    throw err;
  }

  await pool.query('DELETE FROM categories WHERE id = $1', [id]);
  return { id: Number(id), deleted: true };
};

module.exports = {
  getCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  deleteCategory,
};
