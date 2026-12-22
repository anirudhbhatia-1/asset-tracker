const express = require('express');
const { body, param, query } = require('express-validator');
const validateRequest = require('../middleware/validateRequest');
const { validateSession, requirePermission } = require('../middleware/validateSession');
const assetAuditService = require('../services/assetAuditService');
const reportService = require('../services/assetAuditReportService');
const { reportToXlsx, reportToPdf } = require('../utils/reportFiles');
const auditService = require('../services/auditService');
const { todayISO } = require('../utils/dates');
const { parsePagination } = require('../utils/pagination');

const router = express.Router();

router.use(validateSession);

const requireNumericParam = (req, res, next, value, name) => (
  /^[1-9]\d{0,9}$/.test(value) && Number(value) <= 2147483647
    ? next()
    : res.status(400).json({ error: true, message: `${name} must be a positive integer`, code: 400 })
);
router.param('id', requireNumericParam);
router.param('itemId', requireNumericParam);
router.param('assetId', requireNumericParam);

const revisionField = () => body('revision').optional().isInt({ min: 0, max: 2147483647 }).toInt();
const remarkField = (field, max = 2000) => body(field).optional({ nullable: true }).isString()
  .isLength({ max }).withMessage(`${field} must be at most ${max} characters`);

// GET /api/asset-audits?status=in_progress|completed|cancelled&employeeId=&limit=&offset=
router.get('/', [
  requirePermission('asset_audits:read'),
  (req, res, next) => {
    const repeated = Object.keys(req.query).filter((key) => Array.isArray(req.query[key]));
    if (repeated.length > 0) {
      return res.status(400).json({ error: true, message: `Filter given more than once: ${repeated.join(', ')}`, code: 400 });
    }
    return next();
  },
  query('status').optional().isIn(assetAuditService.STATUSES),
  query('employeeId').optional().isInt({ min: 1, max: 2147483647 }),
  validateRequest,
], async (req, res, next) => {
  try {
    const page = parsePagination(req.query);
    const filters = { status: req.query.status, employeeId: req.query.employeeId };
    if (page) {
      const { rows, total } = await assetAuditService.listAudits(filters, page);
      return res.status(200).json({ data: rows, total, limit: page.limit, offset: page.offset, message: 'OK' });
    }
    const audits = await assetAuditService.listAudits(filters);
    res.status(200).json({ data: audits, total: audits.length, message: 'OK' });
  } catch (err) {
    next(err);
  }
});

router.get('/candidates', [
  requirePermission('asset_audits:perform'),
  query('employeeId').optional().isString().isInt({ min: 1, max: 2147483647 }),
  validateRequest,
], async (req, res, next) => {
  try {
    const data = await assetAuditService.listAuditCandidates(req.user.id, req.query.employeeId);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

router.get('/labels', requirePermission('asset_audits:read'), async (req, res, next) => {
  try {
    res.json({ data: await assetAuditService.listLabels() });
  } catch (err) { next(err); }
});

router.post('/labels', [
  requirePermission('asset_audits:read'),
  requirePermission('asset_audits:perform'),
  body('labels').isArray({ min: 1, max: 500 }),
  body('labels.*.id').isInt({ min: 1, max: 2147483647 }).toInt(),
  body('labels.*.assetId').isInt({ min: 1, max: 2147483647 }).toInt(),
  body('labels.*.serialNumber').isString().notEmpty(),
  // Previously opened previews may still submit the original three fields.
  body('labels.*.result').optional().isIn(['pending', ...assetAuditService.RESULTS]),
  validateRequest,
], async (req, res, next) => {
  try {
    res.json({ data: await assetAuditService.confirmLabels(req.user, req.body.labels) });
  } catch (err) { next(err); }
});

const isoDate = (field) => query(field).optional().isString().bail()
  .matches(/^\d{4}-\d{2}-\d{2}$/).bail().isISO8601({ strict: true }).withMessage(`${field} must be a date (YYYY-MM-DD)`);

// GET /api/asset-audits/overview?since=YYYY-MM-DD — where every employee's
// current items stand in their latest audit, with company-wide totals.
router.get('/overview', [
  requirePermission('asset_audits:read'), isoDate('since'), validateRequest,
], async (req, res, next) => {
  try {
    res.json({ data: await reportService.getOverview({ since: req.query.since }) });
  } catch (err) { next(err); }
});

// GET /api/asset-audits/assets/:assetId/findings — every check of one asset
router.get('/assets/:assetId/findings', requirePermission('asset_audits:read'), async (req, res, next) => {
  try {
    res.json({ data: await reportService.getAssetFindings(Number(req.params.assetId)) });
  } catch (err) { next(err); }
});

// GET /api/asset-audits/reports/:type?format=json|xlsx|pdf&from=&to=&q=
router.get('/reports/:type', [
  requirePermission('asset_audits:read'),
  param('type').isIn(reportService.REPORT_TYPES).withMessage('Unknown report'),
  query('format').optional().isString().isIn(['json', 'xlsx', 'pdf']),
  isoDate('from'),
  isoDate('to'),
  query('q').optional().isString().trim().isLength({ max: 100 }),
  validateRequest,
], async (req, res, next) => {
  try {
    const { format = 'json', from, to, q } = req.query;
    if (from && to && from > to) {
      return res.status(400).json({ error: true, message: 'The start date is after the end date', code: 400 });
    }
    const report = await reportService.buildReport(req.params.type, { from, to, q });
    if (format === 'json') {
      const rows = report.rows.slice(0, reportService.SCREEN_ROWS);
      return res.json({ data: { ...report, rows, total: report.rows.length } });
    }
    const file = format === 'xlsx' ? await reportToXlsx(report) : await reportToPdf(report);
    await auditService.record(undefined, {
      eventType: 'data.exported', actor: req.user, targetType: 'system', targetName: 'Asset audits',
      details: { entity: 'asset_audits', report: req.params.type, format, count: report.rows.length },
    });
    res.setHeader('Content-Type', format === 'pdf' ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=AssetTrack_${report.fileName}_${todayISO()}.${format}`);
    res.setHeader('Cache-Control', 'no-store');
    return res.end(file);
  } catch (err) { return next(err); }
});

// GET /api/asset-audits/:id — the audit with its checklist and timeline
router.get('/:id', requirePermission('asset_audits:read'), async (req, res, next) => {
  try {
    const audit = await assetAuditService.getAuditById(Number(req.params.id));
    if (!audit) return res.status(404).json({ error: true, message: 'Audit not found', code: 404 });
    res.status(200).json({ data: audit, message: 'OK' });
  } catch (err) {
    next(err);
  }
});

// POST /api/asset-audits — start auditing an employee's items
router.post('/', [
  requirePermission('asset_audits:perform'),
  body('employeeId').not().isArray().bail().isInt({ min: 1, max: 2147483647 }).withMessage('Choose an employee'),
  remarkField('note', 1000),
  validateRequest,
], async (req, res, next) => {
  try {
    const audit = await assetAuditService.startAudit(req.user, {
      employeeId: Number(req.body.employeeId),
      note: req.body.note,
    });
    res.status(201).json({ data: audit, message: 'Audit started' });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/asset-audits/:id/items/:itemId — record a finding for one item
router.patch('/:id/items/:itemId', [
  requirePermission('asset_audits:perform'),
  revisionField(),
  body('stillHeld').optional().custom(value => typeof value === 'boolean'),
  body('currentSerial').optional({ nullable: true }).isString(),
  body('heldQuantity').optional({ nullable: true }).isInt({ min: 0, max: 2147483647 }).toInt(),
  body('expectedQuantity').optional().isInt({ min: 1, max: 2147483647 }).toInt(),
  body('result').isIn(assetAuditService.RESULTS).withMessage('result must be verified, damaged or missing'),
  remarkField('remarks', 1000),
  body('foundQuantity').optional({ nullable: true }).not().isArray().bail().isInt({ min: 0 }).withMessage('foundQuantity must be 0 or more'),
  validateRequest,
], async (req, res, next) => {
  try {
    const audit = await assetAuditService.checkItem(
      Number(req.params.id), Number(req.params.itemId), req.body, req.user
    );
    res.status(200).json({ data: audit, message: 'Item checked' });
  } catch (err) {
    next(err);
  }
});

// POST /api/asset-audits/:id/remarks — add a remark to the timeline
router.post('/:id/remarks', [
  requirePermission('asset_audits:perform'),
  body('note').isString().withMessage('Write a remark first').bail()
    .trim().isLength({ min: 1, max: 2000 }).withMessage('A remark is 1 to 2000 characters'),
  validateRequest,
], async (req, res, next) => {
  try {
    const audit = await assetAuditService.addRemark(Number(req.params.id), req.body, req.user);
    res.status(201).json({ data: audit, message: 'Remark added' });
  } catch (err) {
    next(err);
  }
});

// POST /api/asset-audits/:id/complete — close with an overall remark
router.post('/:id/complete', [
  requirePermission('asset_audits:perform'),
  revisionField(),
  remarkField('remarks'),
  validateRequest,
], async (req, res, next) => {
  try {
    const audit = await assetAuditService.completeAudit(Number(req.params.id), req.body, req.user);
    res.status(200).json({ data: audit, message: 'Audit completed' });
  } catch (err) {
    next(err);
  }
});

// POST /api/asset-audits/:id/cancel
router.post('/:id/cancel', [
  requirePermission('asset_audits:perform'),
  revisionField(),
  remarkField('reason', 1000),
  validateRequest,
], async (req, res, next) => {
  try {
    const audit = await assetAuditService.cancelAudit(Number(req.params.id), req.body, req.user);
    res.status(200).json({ data: audit, message: 'Audit cancelled' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
