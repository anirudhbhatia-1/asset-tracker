const express = require('express');
const { body, param } = require('express-validator');
const validateRequest = require('../middleware/validateRequest');
const categoryService = require('../services/categoryService');
const { parsePagination } = require('../utils/pagination');

const { validateSession, requirePermission } = require('../middleware/validateSession');

const router = express.Router();

// Asset ID code and QR label size (millimetres; null = default size).
const mm = (field, min, max) => body(`labelSettings.${field}`).optional({ nullable: true })
  .isFloat({ min, max }).withMessage(`${field} must be between ${min} and ${max} mm`).toFloat();
const tagAndLabelRules = [
  body('tagPrefix').optional({ nullable: true, checkFalsy: true }).isString().trim().toUpperCase()
    .matches(/^[A-Z]{2,4}$/).withMessage('Asset ID code must be 2 to 4 letters'),
  body('labelSettings').optional({ nullable: true }).isObject(),
  mm('qrMm', 10, 60),
  mm('widthMm', 14, 100),
  mm('heightMm', 14, 100),
  body('labelSettings.layout').optional({ nullable: true }).isIn(['full', 'compact']),
];

router.use(validateSession);

// GET /api/categories — list all categories
router.get('/', requirePermission('categories:read'), async (req, res, next) => {
  try {
    // Optional paging (?limit=&offset=); without it, the full list as before.
    const page = parsePagination(req.query);
    if (page) {
      const { rows, total } = await categoryService.getCategories(page);
      return res.status(200).json({ data: rows, total, limit: page.limit, offset: page.offset, message: 'OK' });
    }
    const categories = await categoryService.getCategories();
    res.status(200).json({
      data: categories,
      total: categories.length,
      message: 'OK',
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/categories/:id — get single category
router.get('/:id', [
  requirePermission('categories:read'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  validateRequest,
], async (req, res, next) => {
  try {
    const category = await categoryService.getCategoryById(Number(req.params.id));
    res.status(200).json({
      data: category,
      message: 'OK',
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/categories — create category
router.post('/', [
  requirePermission('categories:manage'),
  body('name').notEmpty().withMessage('Category name is required').trim().isLength({ max: 100 }),
  body('description').optional({ nullable: true, checkFalsy: true }).isString().trim().isLength({ max: 500 }),
  body('badgeChar').optional({ nullable: true, checkFalsy: true }).isString().trim().isLength({ max: 1 }).withMessage('badgeChar must be at most 1 character'),
  body('color').optional({ nullable: true, checkFalsy: true }).isString().trim().isLength({ max: 50 }),
  ...tagAndLabelRules,
  validateRequest,
], async (req, res, next) => {
  try {
    const created = await categoryService.createCategory(req.body);
    res.status(201).json({
      data: created,
      message: 'Category created successfully',
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/categories/:id — update category
router.put('/:id', [
  requirePermission('categories:manage'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  body('name').optional({ nullable: true, checkFalsy: true }).notEmpty().trim().isLength({ max: 100 }),
  body('description').optional({ nullable: true, checkFalsy: true }).isString().trim().isLength({ max: 500 }),
  body('badgeChar').optional({ nullable: true, checkFalsy: true }).isString().trim().isLength({ max: 1 }),
  body('color').optional({ nullable: true, checkFalsy: true }).isString().trim().isLength({ max: 50 }),
  ...tagAndLabelRules,
  validateRequest,
], async (req, res, next) => {
  try {
    const updated = await categoryService.updateCategory(Number(req.params.id), req.body);
    res.status(200).json({
      data: updated,
      message: 'Category updated successfully',
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/categories/:id — delete category with conflict check
router.delete('/:id', [
  requirePermission('categories:manage'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  validateRequest,
], async (req, res, next) => {
  try {
    const result = await categoryService.deleteCategory(Number(req.params.id));
    res.status(200).json({
      data: result,
      message: 'Category deleted successfully',
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
