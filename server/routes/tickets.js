const express = require('express');
const { body, param } = require('express-validator');
const validateRequest = require('../middleware/validateRequest');
const { validateSession, requirePermission } = require('../middleware/validateSession');
const ticketService = require('../services/ticketService');
const { parsePagination } = require('../utils/pagination');

// Longest free text accepted (the forms enforce the same limits).
const TEXT_LIMITS = { description: 2000, resolutionNotes: 2000, note: 1000 };

const router = express.Router();

router.use(validateSession);

// Every :id / :itemId here is a numeric database id; reject anything else with
// 400 instead of letting Postgres fail with a 500.
const requireNumericParam = (req, res, next, value, name) => (
  /^[1-9]\d{0,9}$/.test(value)
    ? next()
    : res.status(400).json({ error: true, message: `${name} must be a positive integer`, code: 400 })
);
router.param('id', requireNumericParam);
router.param('itemId', requireNumericParam);

// GET /api/tickets — list support tickets
router.get('/', requirePermission('tickets:read'), async (req, res, next) => {
  try {
    const filters = {
      scope: req.query.scope
    };
    // Optional paging (?limit=&offset=); without it, the full list as before.
    const page = parsePagination(req.query);
    if (page) {
      const { rows, total } = await ticketService.getTicketsPage(req.user, filters, page);
      return res.status(200).json({ data: rows, total, limit: page.limit, offset: page.offset, message: 'OK' });
    }
    const tickets = await ticketService.getTickets(req.user, filters);
    res.status(200).json({
      data: tickets,
      total: tickets.length,
      message: 'OK'
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/tickets/:id — one ticket (deep links from notifications)
router.get('/:id', [
  requirePermission('tickets:read'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  validateRequest,
], async (req, res, next) => {
  try {
    const ticket = await ticketService.getTicketById(Number(req.params.id), req.user);
    res.status(200).json({ data: ticket, message: 'OK' });
  } catch (err) {
    next(err);
  }
});

// GET /api/tickets/:id/history — admin and owner can see
router.get('/:id/history', requirePermission('tickets:read'), async (req, res, next) => {
  try {
    const history = await ticketService.getTicketHistory(req.params.id, req.user);
    res.status(200).json({
      data: history,
      message: 'OK'
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/tickets — create a ticket
router.post('/', [
  requirePermission('tickets:create'),
  body('type').isIn(['issue', 'request']).withMessage('Invalid ticket type'),
  body('title').isString().bail().trim().notEmpty().withMessage('Title is required').isLength({ max: 150 }),
  body('description').optional({ nullable: true, checkFalsy: true }).isString().trim()
    .isLength({ max: TEXT_LIMITS.description }).withMessage(`Description must be at most ${TEXT_LIMITS.description} characters`),
  body('assetId').optional({ nullable: true, checkFalsy: true }).isInt({ min: 1 }),
  body('categoryId').optional({ nullable: true, checkFalsy: true }).isInt({ min: 1 }),
  body('targetAdminType').optional({ nullable: true, checkFalsy: true }).isIn(['it', 'hardware', 'hr']).withMessage('Invalid department'),
  body('priority').optional({ nullable: true, checkFalsy: true }).isIn(['low', 'medium', 'high', 'urgent']).withMessage('Priority must be low, medium, high or urgent'),
  body('requestedItem').optional({ nullable: true, checkFalsy: true }).isString().trim().isLength({ max: 100 }).withMessage('What you need must be 100 characters or fewer'),
  validateRequest
], async (req, res, next) => {
  try {
    const ticket = await ticketService.createTicket(req.user, req.body);
    res.status(201).json({
      data: ticket,
      message: 'Ticket created successfully'
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/tickets/:id — update a ticket
router.patch('/:id', [
  requirePermission('tickets:update'),
  body('status').optional().isIn(['open', 'in_progress', 'resolved', 'rejected']).withMessage('Invalid status'),
  body('expectedStatus').optional().isString(),
  body('resolutionNotes').optional({ nullable: true }).isString().trim()
    .isLength({ max: TEXT_LIMITS.resolutionNotes }).withMessage(`Resolution notes must be at most ${TEXT_LIMITS.resolutionNotes} characters`),
  body('resolvedAssetId').optional({ nullable: true }).isInt({ min: 1 }),
  body('priority').optional().isIn(['low', 'medium', 'high', 'urgent']).withMessage('Priority must be low, medium, high or urgent'),
  validateRequest
], async (req, res, next) => {
  try {
    const ticket = await ticketService.updateTicket(req.params.id, req.body, req.user);
    res.status(200).json({
      data: ticket,
      message: 'Ticket updated successfully'
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/tickets/:id/transfer — transfer ticket to another admin queue
router.patch('/:id/transfer', [
  requirePermission('tickets:resolve'),
  body('targetAdminType').isIn(['it', 'hardware', 'hr']).withMessage('Invalid target admin type'),
  body('note').optional({ nullable: true }).isString().trim()
    .isLength({ max: TEXT_LIMITS.note }).withMessage(`Note must be at most ${TEXT_LIMITS.note} characters`),
  validateRequest
], async (req, res, next) => {
  try {
    const ticket = await ticketService.transferTicket(req.params.id, req.body.targetAdminType, req.body.note, req.user);
    res.status(200).json({
      data: ticket,
      message: 'Ticket transferred successfully'
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/tickets/:id/confirm-close — employee confirms a resolved ticket
router.patch('/:id/confirm-close', [
  requirePermission('tickets:read'),
  validateRequest
], async (req, res, next) => {
  try {
    const ticket = await ticketService.confirmTicket(req.params.id, req.user, 'confirm');
    res.status(200).json({
      data: ticket,
      message: 'Ticket closed successfully'
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/tickets/:id/reopen — employee reopens a resolved ticket
router.patch('/:id/reopen', [
  requirePermission('tickets:read'),
  body('note').optional({ nullable: true }).isString().trim()
    .isLength({ max: TEXT_LIMITS.note }).withMessage(`Note must be at most ${TEXT_LIMITS.note} characters`),
  validateRequest
], async (req, res, next) => {
  try {
    const ticket = await ticketService.confirmTicket(req.params.id, req.user, 'reopen', req.body.note);
    res.status(200).json({
      data: ticket,
      message: 'Ticket reopened successfully'
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
