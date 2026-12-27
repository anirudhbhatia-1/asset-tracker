const express = require('express');
const { body, param } = require('express-validator');
const validateRequest = require('../middleware/validateRequest');
const employeeService = require('../services/employeeService');
const onboardingService = require('../services/onboardingService');
const assetService = require('../services/assetService');
const crypto = require('crypto');
const { hashPassword } = require('../services/passwordPolicy');
const logger = require('../logger');

const { validateSession, requirePermission, hasPermission } = require('../middleware/validateSession');

const router = express.Router();

router.use(validateSession);

// GET /api/employees — list all employees
router.get('/', requirePermission('employees:read'), async (req, res, next) => {
  try {
    if (req.query.workMode !== undefined && !['office', 'hybrid', 'remote'].includes(req.query.workMode)) {
      return res.status(400).json({ error: true, message: 'workMode must be office, hybrid or remote', code: 400 });
    }
    const employees = await employeeService.getEmployees(req.query);
    res.status(200).json({
      data: employees,
      total: employees.length,
      message: 'OK',
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/employees/departments — list distinct departments
router.get('/departments', requirePermission('employees:read'), async (req, res, next) => {
  try {
    const departments = await employeeService.getDepartments();
    res.status(200).json({ data: departments, message: 'OK' });
  } catch (err) {
    next(err);
  }
});

// GET /api/employees/me — returns the logged-in user's own profile (all roles)
router.get('/me', async (req, res, next) => {
  try {
    const employee = await employeeService.getEmployeeById(req.user.id);
    res.status(200).json({ data: employee, message: 'OK' });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/employees/me — update own profile (all authenticated roles)
router.patch('/me', [
  body('name')
    .isString().bail().trim().notEmpty().withMessage('Name is required')
    .isLength({ max: 150 }).withMessage('Name must be 150 characters or less'),
  validateRequest,
], async (req, res, next) => {
  try {
    const { name } = req.body;
    const updated = await employeeService.updateEmployee(req.user.id, { name }, req.user);
    res.status(200).json({ data: updated, message: 'Profile updated successfully' });
  } catch (err) {
    next(err);
  }
});

// GET /api/employees/:id — get single employee
router.get('/:id', [
  requirePermission('employees:read'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  validateRequest,
], async (req, res, next) => {
  try {
    const employee = await employeeService.getEmployeeById(Number(req.params.id));
    res.status(200).json({
      data: employee,
      message: 'OK',
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/employees/:id/assets — get assets currently assigned to employee
router.get('/:id/assets', [
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  validateRequest,
], async (req, res, next) => {
  try {
    const requestedId = Number(req.params.id);
    if (!hasPermission(req.user, 'employees:read') && req.user.id !== requestedId) {
      return res.status(403).json({ error: true, message: 'Forbidden - Can only view own assets', code: 403 });
    }
    const assets = await employeeService.getEmployeeAssets(requestedId, {
      showCompanyCost: hasPermission(req.user, 'assets:read'),
    });
    res.status(200).json({
      data: assets,
      total: assets.length,
      message: 'OK',
    });
  } catch (err) {
    next(err);
  }
});

// A new hire's onboarding assets are assigned once their record exists. The
// employee is already saved, so a failure here is logged, not returned.
// The employee is already saved, so problems are returned as warnings
// rather than failing the request.
const linkOnboarding = async (employee, actorUser) => {
  try {
    return await onboardingService.assignFulfilledItemsToEmployee(employee, actorUser);
  } catch (err) {
    logger.error(`Could not assign onboarding assets to employee #${employee.id}: ${err.message}`);
    return [`Onboarding assets could not be assigned automatically: ${err.message}`];
  }
};

// POST /api/employees — create employee
router.post('/', [
  requirePermission('employees:create'),
  body('name').isString().bail().trim().notEmpty().withMessage('Employee name is required').isLength({ max: 150 }),
  body('email').notEmpty().withMessage('Email is required').isEmail().withMessage('Must be a valid email'),
  body('department').optional({ nullable: true, checkFalsy: true }).isString().trim().isLength({ max: 100 }),
  body('location').optional({ nullable: true, checkFalsy: true }).isString().trim().isLength({ max: 100 }),
  body('address').optional({ nullable: true, checkFalsy: true }).isString().trim().isLength({ max: 500 }),
  body('avatarUrl').optional({ nullable: true, checkFalsy: true }).isURL({ protocols: ['http', 'https'], require_protocol: true }).withMessage('Must be a valid URL'),
  body('workMode').optional({ nullable: true, checkFalsy: true }).isString().bail().isIn(['office', 'hybrid', 'remote']).withMessage('Work mode must be office, hybrid or remote'),
  body('grantAccess').optional().isBoolean(),
  body('role').optional().isString().trim(),
  body('roleId').optional().isInt({ min: 1 }),
  validateRequest,
], async (req, res, next) => {
  try {
    const { grantAccess, role, roleId, ...employeeData } = req.body;
    
    let effectiveRoleOrId = roleId || role || 'employee';

    if (grantAccess) {
      // Creating a login is its own permission, separate from adding a directory entry.
      if (!hasPermission(req.user, 'employees:grant-access')) {
        return res.status(403).json({ error: true, message: "Forbidden - Requires 'employees:grant-access' to create a login", code: 403 });
      }
      const { employee, temporaryPassword } = await employeeService.createEmployeeWithAccess({
        ...employeeData,
        roleId: typeof effectiveRoleOrId === 'number' ? effectiveRoleOrId : null,
        role: typeof effectiveRoleOrId === 'string' ? effectiveRoleOrId : null,
      }, req.user);
      const warnings = await linkOnboarding(employee, req.user);
      return res.status(201).json({ data: employee, temporaryPassword, warnings, message: 'Employee created with login access' });
    }

    const created = await employeeService.createEmployee(req.body, req.user);
    const warnings = await linkOnboarding(created, req.user);
    res.status(201).json({ data: created, warnings, message: 'Employee created successfully' });
  } catch (err) {
    next(err);
  }
});

// POST /api/employees/:id/restore — bring back someone who left
router.post('/:id/restore', [
  requirePermission('employees:create'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  body('name').optional({ nullable: true, checkFalsy: true }).isString().bail().trim().isLength({ max: 150 }),
  body('department').optional({ nullable: true, checkFalsy: true }).isString().bail().trim().isLength({ max: 100 }),
  body('location').optional({ nullable: true, checkFalsy: true }).isString().bail().trim().isLength({ max: 100 }),
  body('address').optional({ nullable: true, checkFalsy: true }).isString().bail().trim().isLength({ max: 500 }),
  body('workMode').optional({ nullable: true, checkFalsy: true }).isString().bail().isIn(['office', 'hybrid', 'remote']),
  validateRequest,
], async (req, res, next) => {
  try {
    const employee = await employeeService.restoreEmployee(Number(req.params.id), req.body, req.user);
    const warnings = await linkOnboarding(employee, req.user);
    res.status(200).json({ data: employee, warnings, message: 'Employee restored' });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/employees/:id — soft delete employee
router.delete('/:id', [
  requirePermission('employees:delete'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  validateRequest,
], async (req, res, next) => {
  try {
    const result = await employeeService.deleteEmployee(Number(req.params.id), req.user);
    res.status(200).json({
      data: result,
      message: 'Employee soft-deleted successfully',
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/employees/:id/role — change user role
router.patch('/:id/role', [
  requirePermission('roles:manage'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  body('role').optional().isString().trim(),
  body('roleId').optional().isInt({ min: 1 }),
  validateRequest,
], async (req, res, next) => {
  try {
    const roleOrId = req.body.roleId || req.body.role;
    if (!roleOrId) {
      return res.status(400).json({ error: true, message: 'role or roleId is required' });
    }
    const updated = await employeeService.updateEmployeeRole(Number(req.params.id), roleOrId, req.user);
    res.status(200).json({
      data: updated,
      message: 'Employee role updated successfully',
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/employees/:id/grant-access — create login account for employee
router.post('/:id/grant-access', [
  requirePermission('employees:grant-access'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  body('role').optional().isString().trim(),
  body('roleId').optional().isInt({ min: 1 }),
  validateRequest,
], async (req, res, next) => {
  try {
    const roleOrId = req.body.roleId || req.body.role || 'employee';
    const temporaryPassword = crypto.randomBytes(9).toString('base64url');
    const passwordHash = await hashPassword(temporaryPassword);
    
    const updated = await employeeService.grantEmployeeAccess(Number(req.params.id), roleOrId, passwordHash, req.user);
    
    res.status(200).json({
      data: updated,
      temporaryPassword,
      message: 'Login access granted successfully',
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/employees/:id/reset-password — issue a new temporary password
// (must be changed at next login); signs the employee out everywhere.
router.post('/:id/reset-password', [
  requirePermission('employees:grant-access'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  validateRequest,
], async (req, res, next) => {
  try {
    const temporaryPassword = crypto.randomBytes(9).toString('base64url');
    const passwordHash = await hashPassword(temporaryPassword);
    const updated = await employeeService.resetEmployeePassword(Number(req.params.id), passwordHash, req.user);
    res.status(200).json({
      data: updated,
      temporaryPassword,
      message: 'Password reset. Share the temporary password securely; it must be changed at next login.',
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/employees/:id/unlock — lift a lockout caused by repeated failed
// password sign-ins. Same rules as resetting a password.
router.post('/:id/unlock', [
  requirePermission('employees:grant-access'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  validateRequest,
], async (req, res, next) => {
  try {
    const updated = await employeeService.unlockEmployee(Number(req.params.id), req.user);
    res.status(200).json({ data: updated, message: 'Account unlocked' });
  } catch (err) {
    next(err);
  }
});

// POST /api/employees/:id/revoke-access — remove login (password and Google)
router.post('/:id/revoke-access', [
  requirePermission('employees:grant-access'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  validateRequest,
], async (req, res, next) => {
  try {
    const updated = await employeeService.revokeEmployeeAccess(Number(req.params.id), req.user);
    res.status(200).json({ data: updated, message: 'Login access revoked' });
  } catch (err) {
    next(err);
  }
});

// POST /api/employees/:id/grant-google-access — Grant Google-only login (TESTING ONLY)
router.post('/:id/grant-google-access', [
  requirePermission('employees:grant-access'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  validateRequest,
], async (req, res, next) => {
  if (!['development', 'test'].includes(process.env.NODE_ENV)) {
    return res.status(403).json({ error: true, message: 'Granting testing Google access is only available in development and test environments.' });
  }
  try {
    const updated = await employeeService.grantGoogleAccess(Number(req.params.id), req.user);
    res.status(200).json({
      data: updated,
      message: 'Google login access granted successfully',
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/employees/:id — update employee details
router.patch('/:id', [
  requirePermission('employees:manage'),
  param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer'),
  body('name').optional().isString().bail().trim().notEmpty().withMessage('Name cannot be empty').isLength({ max: 150 }),
  body('email').optional().isEmail().withMessage('Invalid email format'),
  body('department').optional({ nullable: true }).isString().bail().trim().isLength({ max: 100 }),
  body('location').optional({ nullable: true }).isString().bail().trim().isLength({ max: 100 }),
  body('address').optional({ nullable: true }).isString().bail().trim().isLength({ max: 500 }),
  body('avatarUrl').optional({ nullable: true, checkFalsy: true }).isURL({ protocols: ['http', 'https'], require_protocol: true }),
  body('workMode').optional({ nullable: true, checkFalsy: true }).isString().bail().isIn(['office', 'hybrid', 'remote']).withMessage('Work mode must be office, hybrid or remote'),
  validateRequest,
], async (req, res, next) => {
  try {
    const updated = await employeeService.updateEmployee(Number(req.params.id), req.body, req.user);
    res.status(200).json({ data: updated, message: 'Employee updated successfully' });
  } catch (err) {
    next(err);
  }
});

// POST /api/employees/:id/assign-assets — bulk assign available assets to employee
router.post('/:id/assign-assets', [
  requirePermission('employees:assign-assets'),
  param('id').isInt({ min: 1 }).withMessage('Employee ID must be a positive integer'),
  body('assetIds').isArray({ min: 1, max: 200 }).withMessage('assetIds must be a list of 1 to 200 asset ids'),
  body('assetIds.*').isInt({ min: 1 }).withMessage('Each assetId must be a positive integer'),
  body('note').optional({ nullable: true }).isString().trim().isLength({ max: 500 }),
  validateRequest,
], async (req, res, next) => {
  try {
    const result = await assetService.bulkAssignAssets(
      Number(req.params.id),
      req.body.assetIds,
      req.body.note || null,
      req.user,
      // Hands out company stock, like the Inventory bulk assign.
      { companyOnly: true }
    );
    res.status(200).json({ data: result, message: `${result.assigned} asset(s) assigned successfully` });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
