const ExcelJS = require('exceljs');
const { checkXlsxStructure, createRowCounter, tooManyRowsError, MAX_DATA_ROWS_PER_SHEET } = require('./spreadsheetLimits');
const { pool, withTransaction } = require('../db');
const historyService = require('./historyService');
const { assetTagAsSerialProblem } = require('../utils/assetTag');
const { todayISO } = require('../utils/dates');
const {
  unwrapExcelValue,
  optionalExcelText,
  normalizeHeader,
  PLACEHOLDER_PATTERN,
  parseMoneyToCents,
  parseImportDate,
  SCIENTIFIC_SERIAL_PATTERN,
  createSerialGenerator,
  normalizeEmployeeImportName,
  EMPLOYEE_IMPORT_EMAIL_ALIASES,
  loadImportLookups,
  withRowSavepoint,
  lockExistingAsset,
  linkAccessory,
  claimImport,
} = require('./importHelpers');

// Lenient wrappers kept for callers that want "no value" instead of an error;
// the importers themselves use the strict parsers in importHelpers.
const excelDateToISO = (val) => parseImportDate(val) ?? null;

const excelNumberToCents = (val) => {
  const cents = parseMoneyToCents(val);
  return cents > 0 ? cents : 0;
};

const normalizeAssetStatus = (val, fallback = 'available') => {
  const fallbackStatus = ['available', 'in-use', 'retired'].includes(fallback) ? fallback : 'available';
  const text = optionalExcelText(val)?.toLowerCase().replace(/[_\s]+/g, '-');
  if (!text) return fallbackStatus;
  if (text === 'assigned' || text === 'inuse') return 'in-use';
  return ['available', 'in-use', 'retired'].includes(text) ? text : fallbackStatus;
};

// Single-lookup variant (one query per call). The importers prefetch every
// employee with loadImportLookups instead; this stays for other callers.
const findEmployeeIdByImportName = async (databasePool, value) => {
  const importIdentity = optionalExcelText(value);
  if (!importIdentity) return null;
  const normalizedName = normalizeEmployeeImportName(value);

  // Email is the primary, unique identifier in new workbooks. Name aliases are
  // retained only so previously exported/imported files continue to work.
  const suppliedEmail = importIdentity.includes('@') ? importIdentity.toLowerCase() : null;
  const emailAlias = suppliedEmail || EMPLOYEE_IMPORT_EMAIL_ALIASES[normalizedName];
  const query = emailAlias
    ? `SELECT id FROM employees
       WHERE LOWER(email) = LOWER($1) AND deleted_at IS NULL
       LIMIT 2`
    : `SELECT id FROM employees
       WHERE LOWER(REGEXP_REPLACE(name, '[^a-zA-Z0-9]', '', 'g')) = $1
         AND deleted_at IS NULL
       LIMIT 2`;
  const { rows } = await databasePool.query(query, [emailAlias || normalizedName]);

  if (rows.length > 1) {
    const err = new Error(`Multiple active employees match imported assignee: ${importIdentity}`);
    err.statusCode = 409;
    throw err;
  }
  return rows[0]?.id || null;
};

const normalizeKey = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Legacy sheets describe items by free-text "Type"; map the known spellings
// onto the existing categories. Anything else becomes its own category.
const CATEGORY_ALIASES = Object.freeze({
  headphone: 'Audio & Headset',
  headphones: 'Audio & Headset',
  headset: 'Audio & Headset',
  earphone: 'Audio & Headset',
  earphones: 'Audio & Headset',
  mouse: 'Keyboard & Mouse',
  wirelessmouse: 'Keyboard & Mouse',
  keyboard: 'Keyboard & Mouse',
  wirelesskeyboard: 'Keyboard & Mouse',
  keyboardmouse: 'Keyboard & Mouse',
  keyboardandmouse: 'Keyboard & Mouse',
  wirelesskeyboardmouse: 'Keyboard & Mouse',
  wirelesskeyboardandmouse: 'Keyboard & Mouse',
  laptop: 'Laptop',
  monitor: 'Monitor',
  adaptor: 'Adaptor',
  adapter: 'Adaptor',
  charger: 'Adaptor',
});

const CATEGORY_COLORS = ['Blue', 'Indigo', 'Purple', 'Teal', 'Cyan', 'Emerald', 'Amber', 'Rose'];

const importCategoryName = (type) => {
  const text = optionalExcelText(type);
  if (!text) return null;
  return CATEGORY_ALIASES[normalizeKey(text)] || text.replace(/\s+/g, ' ');
};

// Export note for an asset whose holder was deleted; stripped again on import
// (the importer writes its own "Previously held by" note instead).
const departedHolderNote = (email) => `[Holder ${email} is no longer an active employee]`;
const DEPARTED_HOLDER_NOTE_PATTERN = /\s*\[Holder \S+ is no longer an active employee\]/g;

// ────────────────────────────────────────────
// EXPORT — Generate .xlsx file with 4 sheets
// ────────────────────────────────────────────
//
// Every asset is exported exactly once, children included. A row goes on the
// sheet for its own ownership/category: client-owned items → Client Laptops,
// laptops → Laptops, audio → Headphones, everything else (monitors, adaptors,
// stands…) → Keyboard Mouse. Child rows carry their parent in "Parent Serial".
// For compatibility with the legacy layout, a laptop with exactly one adaptor
// also lists it in "Adaptor S/N"; the importer skips that column when the
// adaptor has a row of its own, so it is never created twice.
//
// Status, Category, Location, Parent Serial and Asset Name are appended to
// every sheet (Comments too where the legacy layout had none).
// options.ids — export only these assets (Inventory "export selected");
// omitted, everything is exported as before.
const exportAssetsToExcel = async (dependencies = {}, options = {}) => {
  const databasePool = dependencies.pool || pool;
  const ids = Array.isArray(options.ids) ? options.ids : null;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'AssetTrack';
  workbook.created = new Date();

  const { rows: assets } = await databasePool.query(`
    SELECT a.*,
           c.name AS category_name,
           e.name AS assignee_name,
           e.email AS assignee_email,
           e.deleted_at AS assignee_deleted_at,
           p.serial_number AS parent_serial_number
    FROM assets a
    LEFT JOIN categories c ON a.category_id = c.id
    LEFT JOIN employees e ON a.assigned_to = e.id
    LEFT JOIN assets p ON a.parent_id = p.id
    ${ids ? 'WHERE a.id = ANY($1::int[])' : ''}
    ORDER BY a.category_id, a.id
  `, ids ? [ids] : undefined);

  // A selection may leave out the adaptors of the laptops in it; read them
  // separately so the legacy column is the same as in a full export.
  const adaptorSource = ids
    ? (await databasePool.query(`
        SELECT a.parent_id, a.serial_number, c.name AS category_name
        FROM assets a LEFT JOIN categories c ON a.category_id = c.id
        WHERE a.parent_id = ANY($1::int[])
        ORDER BY a.category_id, a.id
      `, [ids])).rows
    : assets;

  // Adaptor children per parent, for the legacy "Adaptor S/N" column.
  const adaptorsByParent = new Map();
  for (const asset of adaptorSource) {
    if (!asset.parent_id) continue;
    if (asset.category_name && importCategoryName(asset.category_name) !== 'Adaptor') continue;
    adaptorsByParent.set(asset.parent_id, [...(adaptorsByParent.get(asset.parent_id) || []), asset.serial_number]);
  }
  const legacyAdaptorSerial = (asset) => {
    const adaptors = adaptorsByParent.get(asset.id) || [];
    return adaptors.length === 1 ? adaptors[0] : '';
  };

  const sheetFor = (asset) => {
    if (asset.asset_type === 'client') return 'Client Laptops';
    const category = importCategoryName(asset.category_name);
    if (category === 'Laptop') return 'Laptops';
    if (category === 'Audio & Headset') return 'Headphones';
    return 'Keyboard Mouse';
  };
  const assetsFor = (sheetName) => assets.filter((asset) => sheetFor(asset) === sheetName);

  // DATE columns arrive as 'YYYY-MM-DD' strings; a JS Date (older pg type
  // parsing) is local midnight, so format it with local getters.
  const exportDate = (value) => {
    if (!value) return '';
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) return '';
      const pad = (n) => String(n).padStart(2, '0');
      return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
    }
    return value;
  };

  // Helper to calculate remaining warranty days
  const remainingDays = (expiry) => {
    const expiryStr = exportDate(expiry);
    if (!expiryStr) return '';
    // Both are calendar days (parsed as UTC midnight), today being the company's.
    return Math.round((new Date(expiryStr.slice(0, 10)) - new Date(todayISO())) / (1000 * 60 * 60 * 24));
  };

  const holderEmail = (a) => a.assignee_email || '';
  // An in-use asset whose holder record is gone can't be re-imported as
  // in-use; export it as released (the note in Comments keeps the history).
  const exportStatus = (a) => (a.status === 'in-use' && !a.assignee_email
    ? (a.asset_type === 'client' ? 'returned' : 'available') : a.status);
  const comments = (a) => [
    a.notes,
    a.assignee_deleted_at && a.assignee_email ? departedHolderNote(a.assignee_email) : null,
  ].filter(Boolean).join('\n');
  // Free (0) and unknown (blank) are different answers.
  const cost = (a) => (a.cost_cents == null ? '' : a.cost_cents / 100);
  // A held asset may still carry the date it last came back; next to in-use
  // the importer would read that as a contradiction.
  const returnDate = (a) => (a.status === 'in-use' && a.assignee_email ? '' : exportDate(a.return_date));
  // Everything the app can record about any device, so nothing is lost when
  // the file is imported elsewhere. Each sheet adds the ones it doesn't list.
  const DETAIL_COLUMNS = [
    ['Date of Invoice', (a) => exportDate(a.purchase_date)], ['Purchase Price', cost], ['Vendor', (a) => a.vendor || ''],
    ['Service/Warranty', (a) => a.warranty_plan || ''], ['Warranty Last Date', (a) => exportDate(a.warranty_expiry_date)],
    ['Warranty Upgrade', (a) => a.warranty_upgrade || ''], ['Color', (a) => a.color || ''],
    ['Processor', (a) => a.processor || ''], ['RAM', (a) => a.ram || ''], ['HDD', (a) => a.storage || ''],
    ['Screen Size', (a) => a.screen_size || ''], ['Graphics Card', (a) => a.graphics_card || ''], ['OS', (a) => a.os || ''],
    ['MS Office', (a) => a.ms_office || ''], ['Anti-Virus', (a) => a.anti_virus || ''],
  ];
  const detailsBut = (...listed) => DETAIL_COLUMNS.filter(([header]) => !listed.includes(header));
  const HEADPHONE_DETAILS = detailsBut('Date of Invoice', 'Purchase Price', 'Vendor', 'Service/Warranty', 'Color');
  const KEYBOARD_DETAILS = detailsBut('Date of Invoice', 'Purchase Price', 'Vendor', 'Service/Warranty');
  const headersOf = (details) => details.map(([header]) => header);
  const valuesOf = (details, a) => details.map(([, value]) => value(a));
  const trailing = (a) => [a.category_name || '', a.location || '', a.parent_serial_number || '', a.name || '', a.asset_tag || ''];
  // Asset ID is for reference: the importer ignores it (the database assigns it).
  const TRAILING_HEADERS = ['Category', 'Location', 'Parent Serial', 'Asset Name', 'Asset ID'];

  // ── Sheet 1: Laptops ──
  const laptopSheet = workbook.addWorksheet('Laptops');
  laptopSheet.addRow([
    'Issued To Email','Brand','Model','Serial Number','Date of Invoice','Date of Issue',
    'Adaptor S/N','Processor','RAM','HDD','Screen Size','Graphics Card','OS',
    'MS Office','Anti-Virus','Service/Warranty','Purchase Price','Comments',
    'Warranty Last Date','Remaining Days','Warranty Upgrade','Vendor',
    'Status', ...TRAILING_HEADERS, 'Return Date', 'Color',
  ]);
  for (const a of assetsFor('Laptops')) {
    laptopSheet.addRow([
      holderEmail(a),
      a.brand || '', a.model || '', a.serial_number,
      exportDate(a.purchase_date), exportDate(a.assigned_date),
      legacyAdaptorSerial(a),
      a.processor || '', a.ram || '', a.storage || '',
      a.screen_size || '', a.graphics_card || '',
      a.os || '', a.ms_office || '', a.anti_virus || '',
      a.warranty_plan || '', cost(a),
      comments(a), exportDate(a.warranty_expiry_date),
      remainingDays(a.warranty_expiry_date),
      a.warranty_upgrade || '', a.vendor || '',
      a.status, ...trailing(a), returnDate(a), a.color || '',
    ]);
  }

  // ── Sheet 2: Headphones ──
  const headphoneSheet = workbook.addWorksheet('Headphones');
  headphoneSheet.addRow([
    'Issued To Email','Brand','Type','Model','Color','Serial Number',
    'Date of Invoice','Service/Warranty','Purchase Price',
    'Issue Date','Return Date','Status','Vendor',
    ...TRAILING_HEADERS, 'Comments', ...headersOf(HEADPHONE_DETAILS),
  ]);
  for (const a of assetsFor('Headphones')) {
    headphoneSheet.addRow([
      holderEmail(a), a.brand || '', a.hardware_type || '',
      a.model || '', a.color || '', a.serial_number,
      exportDate(a.purchase_date), a.warranty_plan || '',
      cost(a),
      exportDate(a.assigned_date), returnDate(a), exportStatus(a), a.vendor || '',
      ...trailing(a), comments(a), ...valuesOf(HEADPHONE_DETAILS, a),
    ]);
  }

  // ── Sheet 3: Keyboard / Mouse (and every other company category) ──
  const kbSheet = workbook.addWorksheet('Keyboard Mouse');
  kbSheet.addRow([
    'Issued To Email','Date of Issue','Hardware Type','Brand','Model',
    'Serial Number','Date of Invoice','Service/Warranty',
    'Purchase Price','Comments','Vendor Name',
    'Status', ...TRAILING_HEADERS, 'Return Date', ...headersOf(KEYBOARD_DETAILS),
  ]);
  for (const a of assetsFor('Keyboard Mouse')) {
    kbSheet.addRow([
      holderEmail(a), exportDate(a.assigned_date),
      a.hardware_type || '', a.brand || '', a.model || '',
      a.serial_number, exportDate(a.purchase_date),
      a.warranty_plan || '', cost(a),
      comments(a), a.vendor || '',
      exportStatus(a), ...trailing(a), returnDate(a), ...valuesOf(KEYBOARD_DETAILS, a),
    ]);
  }

  // ── Sheet 4: Client Laptops (every client-owned asset) ──
  const clientSheet = workbook.addWorksheet('Client Laptops');
  clientSheet.addRow([
    'Issued To Email','Brand','Type','Model','Serial Number',
    'Status','Received On','Returned On','Client Name','Comments',
    ...TRAILING_HEADERS, 'Date of Issue', ...headersOf(DETAIL_COLUMNS),
  ]);
  for (const a of assetsFor('Client Laptops')) {
    clientSheet.addRow([
      holderEmail(a), a.brand || '', a.hardware_type || '',
      a.model || '', a.serial_number, exportStatus(a),
      exportDate(a.received_on),
      returnDate(a), a.client_name || '', comments(a),
      ...trailing(a), exportDate(a.assigned_date), ...valuesOf(DETAIL_COLUMNS, a),
    ]);
  }

  // For the access audit log (data.exported).
  Object.defineProperty(workbook, 'exportedAssetCount', { value: assets.length, enumerable: false });
  return workbook;
};

// ────────────────────────────────────────────
// IMPORT — Read .xlsx file, insert rows to DB
// ────────────────────────────────────────────

// Status cells and comments carry the real lifecycle as free text, e.g.
// "Returned-Broken-In Store" or "Retuned on 13th Feb 2026" (sic).
const RETIRED_PATTERN = /broken|damaged?|not\s*working|faulty/i;
const RELEASED_PATTERN = /\b(return|returned|retuned)\b|in[\s-]*store|store\s*room|\bstored\b/i;
const IN_USE_PATTERN = /^(in[\s_-]*use|assigned)$/i;

const parseLifecycleText = (value) => {
  const text = optionalExcelText(value);
  if (!text) return null;
  if (RETIRED_PATTERN.test(text)) return 'retired';
  if (RELEASED_PATTERN.test(text)) return 'available';
  if (IN_USE_PATTERN.test(text.trim())) return 'in-use';
  if (/^retired$/i.test(text.trim())) return 'retired';
  if (/^available$/i.test(text.trim())) return 'available';
  return null;
};

// Explicit statuses accepted from an export-format Status column.
const parseStatusKeyword = (value) => {
  const text = optionalExcelText(value)?.toLowerCase().replace(/[\s_]+/g, '-');
  if (!text) return null;
  if (text === 'in-use' || text === 'inuse' || text === 'assigned') return 'in-use';
  return ['available', 'retired', 'returned'].includes(text) ? text : undefined;
};

const withoutPlaceholder = (value) => (value && !PLACEHOLDER_PATTERN.test(value) ? value : null);

// Columns are matched by normalized header name, so reordered or extra
// columns work. Each field lists the legacy spellings and the export headers.
const COLUMN_ALIASES = Object.freeze({
  issuedTo: ['issued_to', 'assigned_to', 'employee', 'employee_name', 'holder'],
  // The holder's email: matched first, since names can repeat or be misspelt.
  holderEmail: ['issued_to_email', 'assigned_to_email', 'email', 'email_id', 'email_address', 'employee_email'],
  brand: ['brand'],
  model: ['model'],
  serial: ['serial_number', 'serial_no', 'serial'],
  purchaseDate: ['date_of_invoice', 'invoice_date', 'purchase_date'],
  issueDate: ['date_of_issue', 'issue_date', 'assigned_date'],
  adaptorSerial: ['adaptor_s_n', 'adapter_s_n', 'adaptor_sn', 'adapter_sn', 'adaptor_serial', 'adaptor_serial_number'],
  processor: ['processor'],
  ram: ['ram'],
  storage: ['hdd', 'ssd', 'storage'],
  screenSize: ['screen_size'],
  graphicsCard: ['graphics_card'],
  os: ['os'],
  msOffice: ['ms_office'],
  antiVirus: ['anti_virus', 'antivirus'],
  warrantyPlan: ['service_warranty', 'warranty_plan', 'warranty'],
  cost: ['purchase_price', 'price', 'cost'],
  comments: ['comments', 'comment', 'remarks', 'notes'],
  warrantyExpiryDate: ['warranty_last_date', 'warranty_expiry_date', 'warranty_expiry'],
  warrantyUpgrade: ['warranty_upgrade'],
  vendor: ['vendor', 'vendor_name', 'vender', 'vender_name'],
  hardwareType: ['type', 'hardware_type'],
  color: ['color', 'colour'],
  returnDate: ['return_date', 'returned_on'],
  status: ['status'],
  receivedOn: ['received_on', 'recieved_on'],
  clientName: ['client_name'],
  category: ['category'],
  location: ['location'],
  parentSerial: ['parent_serial', 'parent_serial_number'],
  name: ['asset_name', 'name'],
});
const FIELD_BY_HEADER = new Map(
  Object.entries(COLUMN_ALIASES).flatMap(([field, headers]) => headers.map((header) => [header, field]))
);
const IDENTITY_FIELDS = ['issuedTo', 'holderEmail', 'brand', 'model'];

// "Issued To" values that mean the item is in stock, not with a person.
const STOCK_HOLDER_PATTERN = /^\s*(in[\s-]*stock|stock|spare|store|it[\s-]*(store|stock)|office[\s-]*stock|unassigned)\b/i;
// Columns only the new export has. A sheet with any of them is read in
// export format: its Status column is authoritative (no inference from
// comments) and must hold available / in-use / assigned / retired / returned.
const EXPORT_FORMAT_FIELDS = ['category', 'location', 'parentSerial'];

const SHEETS = Object.freeze({
  Laptops: { code: 'LAP', assetType: 'company', defaultType: 'Laptop', fixedType: true },
  Headphones: { code: 'HP', assetType: 'company', defaultType: 'Headphone' },
  'Keyboard Mouse': { code: 'KM', assetType: 'company', defaultType: 'Keyboard' },
  'Client Laptops': { code: 'CL', assetType: 'client', defaultType: 'Laptop' },
});

const displayValue = (val) => {
  const value = unwrapExcelValue(val);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString().substring(0, 10);
  return String(value ?? '').trim();
};

// Maps a sheet's header row to { field: columnNumber } and the header text
// as written (for error messages).
const readSheetColumns = (sheet) => {
  const columns = {};
  const labels = {};
  sheet.getRow(1).eachCell((cell, columnNumber) => {
    const field = FIELD_BY_HEADER.get(normalizeHeader(cell.value));
    if (field && !(field in columns)) {
      columns[field] = columnNumber;
      labels[field] = displayValue(cell.value);
    }
  });
  return { columns, labels };
};

const missingHeadersFor = (columns) => {
  const missing = [];
  if (!columns.serial) missing.push('Serial Number');
  if (!IDENTITY_FIELDS.some((field) => columns[field])) missing.push('one of Issued To, Brand, Model');
  return missing;
};

// Parses one sheet row into a normalized record. Every invalid value is
// collected in `problems` so the row is reported instead of aborting.
const parseSheetRow = (excelRow, rowNum, sheetName, layout, lookups, nextSerial) => {
  const config = SHEETS[sheetName];
  const { columns, labels } = layout;
  const exportFormat = EXPORT_FORMAT_FIELDS.some((field) => columns[field]);
  const problems = [];
  const cellOf = (field) => (columns[field] ? excelRow.getCell(columns[field]) : null);
  const raw = (field) => cellOf(field)?.value ?? null;
  const text = (field) => optionalExcelText(raw(field));
  // Each date column is parsed (and reported) once, however often it is read.
  const parsedDates = new Map();
  const date = (field) => {
    if (parsedDates.has(field)) return parsedDates.get(field);
    const parsed = parseImportDate(raw(field));
    if (parsed === undefined) {
      problems.push(`${labels[field]} "${displayValue(raw(field))}" is not a valid date (use DD/MM/YYYY or YYYY-MM-DD, years 1900–2100)`);
    }
    parsedDates.set(field, parsed ?? null);
    return parsed ?? null;
  };

  // ── Serial ──
  const serialCell = cellOf('serial');
  const serialValue = unwrapExcelValue(serialCell?.value);
  if (typeof serialValue === 'number'
    && (Math.abs(serialValue) > 2 ** 53 || /E[+-]/i.test(serialCell.numFmt || ''))) {
    problems.push(`Serial Number ${serialValue} is stored as a number in scientific notation, so its digits are lost; format the column as Text and re-enter it`);
  }
  const rawSerial = optionalExcelText(serialValue);
  if (rawSerial && SCIENTIFIC_SERIAL_PATTERN.test(rawSerial)) {
    problems.push(`Serial Number "${rawSerial}" looks like Excel scientific notation, so its digits are lost; re-enter the full serial`);
  }

  for (const serial of [rawSerial, text('adaptorSerial')]) {
    const problem = assetTagAsSerialProblem(serial);
    if (problem) problems.push(problem);
  }

  // ── Money ──
  let costCents = parseMoneyToCents(raw('cost'));
  if (costCents === undefined) {
    problems.push(`${labels.cost} "${displayValue(raw('cost'))}" is not a valid amount (digits with up to 2 decimals, at most 21474836.47)`);
    costCents = 0;
  }

  // ── Holder ──
  // The email column wins when it matches someone; the name is the fallback
  // (VLOOKUP emails can be #N/A, names can repeat). "In-Stock Office" and the
  // like mean nobody holds it.
  const holderName = text('issuedTo');
  const holderEmailText = text('holderEmail');
  const holderEmail = holderEmailText && /^[^\s@]+@[^\s@]+$/.test(holderEmailText) ? holderEmailText : null;
  const inStock = Boolean(holderName && STOCK_HOLDER_PATTERN.test(holderName));
  const issuedTo = inStock ? null : (holderName || holderEmail);
  let holder = null;
  if (issuedTo) {
    const byEmail = holderEmail ? lookups.resolveEmployee(holderEmail) : null;
    holder = byEmail || (holderName ? lookups.resolveEmployee(holderName) : null);
    if (holder?.ambiguous) {
      problems.push(`${labels.issuedTo} "${holderName}" matches more than one active employee`
        + `${holderEmail ? ` and ${labels.holderEmail} ${holderEmail} matches none` : ''}; put their email in ${labels.holderEmail || 'an Email column'}`);
    }
  }

  // ── Status ──
  const statusText = text('status');
  const comments = text('comments')?.replace(DEPARTED_HOLDER_NOTE_PATTERN, '').trim() || null;
  const strictStatus = exportFormat && Boolean(columns.status);
  let lifecycle;
  if (strictStatus) {
    lifecycle = parseStatusKeyword(statusText);
    if (lifecycle === undefined) problems.push(`Status "${statusText}" must be available, in-use, assigned, retired or returned`);
    if (lifecycle === 'returned' && config.assetType !== 'client') problems.push('Status returned is only for client-owned assets (Client Laptops sheet)');
    if (lifecycle === 'retired' && config.assetType === 'client') problems.push('Client-owned assets cannot be retired (use Status returned once it goes back to the client)');
    if (lifecycle === 'available' && config.assetType === 'client') {
      problems.push('Client-owned assets are not kept in stock: use Status in-use with the employee who has it, or returned if it went back to the client');
    }
    if (lifecycle === 'in-use' && !issuedTo) problems.push(`Status in-use needs ${labels.issuedTo || labels.holderEmail || 'Issued To'}`);
  } else {
    // Legacy layout: lifecycle is free text in the status cell or comments.
    lifecycle = parseLifecycleText(statusText) || parseLifecycleText(comments);
  }

  // ── Consistency (AssetTrack layout / template only) ──
  // The template spells everything out, so contradictions are errors here
  // rather than guesses: who has it, since when, and when it came back.
  const notices = [];
  const issueDate = date('issueDate') ?? (config.assetType === 'client' ? date('receivedOn') : null);
  const returnDate = date('returnDate');
  if (strictStatus) {
    const emailLabel = labels.holderEmail || 'Issued To Email';
    const returnLabel = labels.returnDate || 'Return Date';
    const issueLabel = labels.issueDate || 'Date of Issue';
    if (!statusText) problems.push(`Status is empty; choose ${config.assetType === 'client' ? 'in-use or returned' : 'available, in-use or retired'}`);
    if (holderEmailText && !holderEmail) {
      problems.push(`${emailLabel} "${holderEmailText}" is not an email address; pick the employee's email from the list`);
    }
    const released = ['available', 'retired', 'returned'].includes(lifecycle);
    if (released && issuedTo && !returnDate) {
      problems.push(`Status is ${lifecycle} but ${emailLabel} is filled. If ${issuedTo} gave it back, fill ${returnLabel}; `
        + `if they still have it, set Status to in-use; if nobody had it, clear ${emailLabel}`);
    }
    if (released && returnDate && issueDate && returnDate < issueDate) {
      problems.push(`${returnLabel} ${returnDate} is before ${issueLabel} ${issueDate}`);
    }
    if (lifecycle === 'in-use' && returnDate && (!issueDate || returnDate > issueDate)) {
      problems.push(`Status is in-use but ${returnLabel} is ${returnDate}. If it came back, set Status to available; `
        + `if it was issued again later, put that date in ${issueLabel}`);
    }
    const latestAllowed = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    for (const [field, value] of [['issueDate', issueDate], ['returnDate', returnDate], ['receivedOn', date('receivedOn')]]) {
      if (value && value > latestAllowed && labels[field]) problems.push(`${labels[field]} ${value} is in the future`);
    }
    if (lifecycle === 'in-use' && issuedTo && holder?.id && !issueDate) {
      notices.push(`no ${issueLabel}, so the assignment has no date`);
    }
    if (lifecycle === 'in-use' && comments && RELEASED_PATTERN.test(comments)) {
      notices.push(`Comments say "${comments}" but Status is in-use; check whether it was returned`);
    }
  } else if (inStock) {
    // "In-Stock Office" + "Return By Karan Jain - 03-12-26" (in Comments or
    // Status): the return is only free text, not on that employee's history.
    const returnNote = [[labels.comments, comments], [labels.status, statusText]]
      .find(([, value]) => value && /\b(return(ed)?|retuned)\s*by\b/i.test(value));
    if (returnNote) {
      notices.push(`in stock, but ${returnNote[0]} says "${returnNote[1]}". The return is not linked to that employee or dated; `
        + 'in the AssetTrack template put their email in Issued To Email, Status available and the Return Date');
    }
  }

  // ── Category and location ──
  const categoryText = text('category');
  let category = null;
  let categoryType = null;
  if (categoryText) {
    category = lookups.categoriesByName.get(categoryText.toLowerCase())
      || lookups.categoriesByName.get(String(importCategoryName(categoryText)).toLowerCase());
    if (!category) {
      problems.push(`Category "${categoryText}" does not exist (available: ${lookups.categoryRows.map((row) => row.name).join(', ')})`);
    }
  } else if (exportFormat && columns.category && !config.fixedType && !text('hardwareType')) {
    // No category and no type to derive one from: guessing the sheet default
    // would file a monitor under Keyboard & Mouse.
    problems.push(`Category is empty; choose one from the list${columns.hardwareType ? ` or fill ${labels.hardwareType}` : ''}`);
  } else {
    categoryType = config.fixedType ? config.defaultType : (text('hardwareType') || config.defaultType);
  }
  const locationText = text('location');
  const location = locationText ? lookups.locationsByName.get(locationText.toLowerCase()) : null;
  if (locationText && !location) {
    problems.push(`Location "${locationText}" does not exist (available: ${lookups.locationRows.map((row) => row.name).join(', ')})`);
  }

  const receivedOn = date('receivedOn');
  const fields = {
    brand: text('brand'),
    model: text('model'),
    assetType: config.assetType,
    purchaseDate: date('purchaseDate'),
    processor: text('processor'),
    ram: text('ram'),
    storage: text('storage'),
    screenSize: text('screenSize'),
    graphicsCard: text('graphicsCard'),
    os: text('os'),
    msOffice: text('msOffice'),
    antiVirus: text('antiVirus'),
    warrantyPlan: text('warrantyPlan'),
    costCents,
    warrantyExpiryDate: date('warrantyExpiryDate'),
    warrantyUpgrade: text('warrantyUpgrade'),
    vendor: text('vendor'),
    hardwareType: config.fixedType ? null : text('hardwareType'),
    color: text('color'),
    returnDate,
    receivedOn,
    clientName: text('clientName'),
    location,
  };

  const row = {
    sheetName,
    rowNum,
    issuedTo,
    employeeId: holder?.id || null,
    holderInactive: Boolean(holder?.deleted),
    rawSerial,
    serial: rawSerial,
    categoryType,
    category,
    // Client sheets record the hand-over date as "Received on".
    issueDate,
    statusText,
    comments,
    strictStatus,
    lifecycle,
    adaptorSerial: text('adaptorSerial'),
    parentSerial: text('parentSerial'),
    assetName: text('name'),
    fields,
    problems,
    notices,
  };

  if (!rawSerial || PLACEHOLDER_PATTERN.test(rawSerial)) {
    row.serialGenerated = true;
    row.serial = nextSerial(config.code, [
      normalizeEmployeeImportName(issuedTo), fields.brand, fields.model,
      category?.name || importCategoryName(categoryType), fields.purchaseDate, costCents,
    ]);
  }
  return row;
};

const rowLifecycle = (row) => (
  'lifecycle' in row ? row.lifecycle : parseLifecycleText(row.statusText) || parseLifecycleText(row.comments)
);
const isReleased = (row) => ['available', 'retired', 'returned'].includes(rowLifecycle(row));

// Rows sharing a serial are either one item changing hands (the earlier holder
// returned it, or it is the same person) or different items that share a
// product code (e.g. two identical laptop stands). Handovers are merged into
// one asset; distinct items get "-2", "-3" suffixes so nothing is dropped.
const groupRowsIntoItems = (rows) => {
  const bySerial = new Map();
  for (const row of rows) {
    // "abc1" and "ABC1" are one serial, as everywhere in the app.
    const key = row.serial.toLowerCase();
    if (!bySerial.has(key)) bySerial.set(key, []);
    bySerial.get(key).push(row);
  }

  const items = [];
  for (const group of bySerial.values()) {
    const { serial } = group[0];
    group.sort((a, b) => (a.issueDate || '').localeCompare(b.issueDate || '') || a.order - b.order);
    const serialItems = [];
    for (const row of group) {
      const handover = serialItems.find((item) => {
        const last = item.rows[item.rows.length - 1];
        const sameHolder = last.employeeId && row.employeeId
          ? last.employeeId === row.employeeId
          : normalizeKey(last.issuedTo) === normalizeKey(row.issuedTo);
        return isReleased(last) || sameHolder;
      });
      if (handover) {
        handover.rows.push(row);
      } else {
        const suffix = serialItems.length === 0 ? '' : `-${serialItems.length + 1}`;
        serialItems.push({ serial: `${serial}${suffix}`, rows: [row] });
      }
    }
    items.push(...serialItems);
  }
  return items.sort((a, b) => a.rows[0].order - b.rows[0].order);
};

// Serial for a laptop's "Adaptor S/N" when the sheet only says "N/A".
const generatedAdaptorSerialFor = (laptopSerial) => createSerialGenerator('ADP')([laptopSerial]);

const importAssetsFromExcel = async (filePath, actorUser, dependencies = {}, { dryRun = false } = {}) => {
  const databasePool = dependencies.pool || pool;
  const runInTransaction = dependencies.withTransaction || withTransaction;
  // The app's own assign / return / retire, used to bring assets already in
  // inventory in line with the sheet (same rules, history and accessories).
  // eslint-disable-next-line global-require -- loaded lazily: assetService is heavier than an import needs up front
  const assetService = () => require('./assetService');
  const assetActions = {
    assign: (...args) => assetService().assignAsset(...args),
    return: (...args) => assetService().returnAsset(...args),
    retire: (...args) => assetService().retireAsset(...args),
    ...dependencies.assetActions,
  };
  // History rows are collected while assets are inserted and written in bulk
  // at the end: one INSERT per event made a 300-row file take minutes.
  const logHistoryEvents = dependencies.logEvents
    || (dependencies.logEvent
      ? async (events, actor, client) => {
        for (const e of events) await dependencies.logEvent(e.assetId, e.eventType, actor, e.employeeId, e.note, null, client);
      }
      : historyService.logEvents);
  // Sheet count and unpacked size are checked before the workbook is loaded.
  await checkXlsxStructure(filePath);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);

  // ── Locate the supported sheets and map their columns by header ──
  const sheets = [];
  const missingBySheet = [];
  for (const sheetName of Object.keys(SHEETS)) {
    const sheet = workbook.worksheets.find((ws) => normalizeHeader(ws.name) === normalizeHeader(sheetName));
    if (!sheet) continue;
    // actualRowCount counts rows with values (header included).
    if (sheet.actualRowCount - 1 > MAX_DATA_ROWS_PER_SHEET) throw tooManyRowsError(`sheet "${sheet.name}"`);
    const layout = readSheetColumns(sheet);
    const missing = missingHeadersFor(layout.columns);
    if (missing.length > 0) missingBySheet.push(`${sheetName}: ${missing.join('; ')}`);
    sheets.push({ sheetName, sheet, layout });
  }
  if (sheets.length === 0) {
    const err = new Error(`The workbook has none of the expected sheets: ${Object.keys(SHEETS).join(', ')}`);
    err.statusCode = 400;
    throw err;
  }
  if (missingBySheet.length > 0) {
    const err = new Error(`Missing required columns. ${missingBySheet.join('. ')}`);
    err.statusCode = 400;
    throw err;
  }

  const results = {
    dryRun,
    total: 0,
    imported: 0,
    skipped: [],
    errors: [],
    warnings: [],
    categoriesCreated: [],
    generatedSerials: 0,
    handovers: 0,
    // Assets already in inventory changed to match the sheet, e.g.
    // "PF3ZP0KN: Prateek Jain → Sunny Nehra" or "66081499: Udit Goyal → stock".
    updated: [],
    // Assets already in inventory that match the sheet.
    unchanged: 0,
    // A sheet in the old free-text layout (no Category / Location / Parent
    // Serial columns): statuses were inferred from Comments. The app then
    // suggests the template.
    legacyFormat: sheets.some(({ layout }) => !EXPORT_FORMAT_FIELDS.some((field) => layout.columns[field])),
  };

  const lookups = await loadImportLookups(databasePool);
  const serialGenerators = new Map();
  const generateSerial = (code, parts) => {
    if (!serialGenerators.has(code)) serialGenerators.set(code, createSerialGenerator(code));
    return serialGenerators.get(code)(parts);
  };

  // ── Read every supported sheet into normalized rows ──
  const rows = [];
  const serialsWithOwnRow = new Set();
  for (const { sheetName, sheet, layout } of sheets) {
    const countRow = createRowCounter(`sheet "${sheet.name}"`);
    sheet.eachRow((excelRow, rowNum) => {
      if (rowNum === 1) return;
      countRow();
      const row = parseSheetRow(excelRow, rowNum, sheetName, layout, lookups, generateSerial);
      const hasContent = row.issuedTo || row.fields.brand || row.fields.model || row.assetName;
      if (row.serialGenerated && !hasContent) {
        results.skipped.push(`Row missing serial (${sheetName} sheet, row ${rowNum})`);
        return;
      }
      results.total++;
      if (row.rawSerial) serialsWithOwnRow.add(row.rawSerial.toLowerCase());
      if (row.problems.length > 0) {
        results.errors.push({ row: rowNum, sheet: sheetName, serial: row.rawSerial || null, messages: row.problems });
        return;
      }
      for (const notice of row.notices) {
        results.warnings.push(`${sheetName} row ${rowNum}${row.rawSerial ? ` (serial ${row.rawSerial})` : ''}: ${notice}`);
      }
      row.order = rows.length;
      rows.push(row);
    });
  }

  // Accessories must point at an asset in this file or already in inventory.
  const fileSerials = new Set(rows.map((row) => row.serial.toLowerCase()));
  const validRows = rows.filter((row) => {
    if (!row.parentSerial || fileSerials.has(row.parentSerial.toLowerCase())
      || lookups.assetIdsBySerial.has(row.parentSerial.toLowerCase())) return true;
    results.errors.push({
      row: row.rowNum, sheet: row.sheetName, serial: row.rawSerial || null,
      messages: [`Parent Serial "${row.parentSerial}" is not in this file or in inventory`],
    });
    return false;
  });
  results.errors.sort((a, b) => a.sheet.localeCompare(b.sheet) || a.row - b.row);

  // In old sheets a repeated serial can be two items sharing a product code;
  // in the template it is a mistake (usually a new row added instead of
  // editing the old one), and must not create a made-up second asset.
  const items = groupRowsIntoItems(validRows).filter((item) => {
    const [row] = item.rows;
    if (!row.strictStatus || item.serial.toLowerCase() === row.serial.toLowerCase()) return true;
    const first = validRows.find((other) => other !== row && other.serial.toLowerCase() === row.serial.toLowerCase());
    results.errors.push(...item.rows.map((repeat) => ({
      row: repeat.rowNum, sheet: repeat.sheetName, serial: repeat.rawSerial || null,
      messages: [`Serial ${repeat.serial} is also on ${first.sheetName} row ${first.rowNum}. Each serial can be listed once: keep the row that is true now. `
        + 'If the item changed hands, fill the Return Date and Status on the earlier row'],
    })));
    return false;
  });
  results.errors.sort((a, b) => a.sheet.localeCompare(b.sheet) || a.row - b.row);

  // A laptop's "Adaptor S/N" whose adaptor also has its own row: that row
  // is linked to the laptop even when it has no Parent Serial of its own.
  const laptopByAdaptorSerial = new Map();
  for (const row of validRows) {
    const adaptorSerial = withoutPlaceholder(row.adaptorSerial);
    if (adaptorSerial) laptopByAdaptorSerial.set(adaptorSerial.toLowerCase(), row.serial);
  }

  // ── Insert in one transaction (rolled back for a dry run) ──
  const DRY_RUN_ROLLBACK = Symbol('dry run');
  try {
    await runInTransaction(async (client) => {
      await claimImport(client);
      const categoryIds = new Map([...lookups.categoriesByName].map(([key, row]) => [key, row.id]));
      // Same name apart from case, spaces or punctuation ("Laptop-Stand",
      // "laptop stand") reuses the existing category instead of creating one.
      const squash = (value) => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
      const categoryIdsBySquashedName = new Map([...lookups.categoriesByName].map(([key, row]) => [squash(key), row.id]));
      const resolveCategory = async (type) => {
        const name = importCategoryName(type);
        if (!name) return null;
        const key = name.toLowerCase();
        if (categoryIds.has(key)) return categoryIds.get(key);
        if (categoryIdsBySquashedName.has(squash(name))) return categoryIdsBySquashedName.get(squash(name));

        const created = await client.query(`
          INSERT INTO categories (name, badge_char, color, description, created_at)
          VALUES ($1, $2, $3, $4, NOW()) RETURNING id
        `, [
          name,
          name.charAt(0).toUpperCase(),
          CATEGORY_COLORS[results.categoriesCreated.length % CATEGORY_COLORS.length],
          'Created by Excel import',
        ]);
        const id = created.rows[0].id;
        results.categoriesCreated.push(name);
        categoryIds.set(key, id);
        categoryIdsBySquashedName.set(squash(name), id);
        return id;
      };

      // Serials already in inventory or inserted earlier in this run.
      const idsBySerial = new Map(lookups.assetIdsBySerial);
      const links = [];

      const insertAsset = async (assetData, pending) => {
        const key = assetData.serialNumber.toLowerCase();
        if (idsBySerial.has(key)) {
          pending.skipped.push(assetData.parentSerial
            ? `Adaptor S/N ${assetData.serialNumber} of laptop ${assetData.parentSerial} is already `
              + `${lookups.existingAssetsBySerial.has(key) ? 'in inventory' : 'listed for another laptop in this file'}; not added again`
            : `Duplicate serial: ${assetData.serialNumber} appears more than once in this file; only the first was imported`);
          return null;
        }

        const { rows: inserted } = await client.query(`
          INSERT INTO assets (
            name, category_id, model, serial_number, status, asset_type,
            purchase_date, assigned_to, assigned_date, cost_cents, notes,
            warranty_expiry_date, brand, vendor, processor, ram, storage,
            screen_size, graphics_card, os, ms_office, anti_virus,
            warranty_plan, warranty_upgrade, color, hardware_type,
            client_name, return_date, received_on, parent_id, location, created_at, updated_at
          ) VALUES (
            $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,
            $17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,NOW(),NOW()
          ) RETURNING id
        `, [
          assetData.name, assetData.categoryId, assetData.model ?? null,
          assetData.serialNumber, assetData.status,
          assetData.assetType || 'company',
          assetData.purchaseDate ?? null, assetData.assignedTo ?? null, assetData.assignedDate ?? null,
          assetData.costCents ?? null, assetData.notes ?? null,
          assetData.warrantyExpiryDate ?? null, assetData.brand ?? null, assetData.vendor ?? null,
          assetData.processor ?? null, assetData.ram ?? null, assetData.storage ?? null,
          assetData.screenSize ?? null, assetData.graphicsCard ?? null, assetData.os ?? null,
          assetData.msOffice ?? null, assetData.antiVirus ?? null, assetData.warrantyPlan ?? null,
          assetData.warrantyUpgrade ?? null, assetData.color ?? null, assetData.hardwareType ?? null,
          assetData.clientName ?? null, assetData.returnDate ?? null, assetData.receivedOn ?? null,
          assetData.parentId ?? null, assetData.location ?? null,
        ]);

        pending.history.push({
          assetId: inserted[0].id, eventType: 'created', employeeId: null, note: assetData.createdNote || 'Imported via Excel upload',
        });
        pending.inserted.push([key, inserted[0].id]);
        // Visible to the rest of this chunk; taken back if the chunk rolls back.
        idsBySerial.set(key, inserted[0].id);
        return inserted[0].id;
      };

      // Replays each sheet row as issue/return events so the asset timeline
      // shows every past holder, not just the current one.
      const logHoldingHistory = (pending, assetId, itemRows, finalStatus) => {
        for (const [index, row] of itemRows.entries()) {
          const isLast = index === itemRows.length - 1;
          const holder = row.issuedTo || 'unknown holder';
          if (row.issuedTo) {
            pending.history.push({ assetId, eventType: 'assigned', employeeId: row.employeeId,
              note: `Issued to ${holder}${row.issueDate ? ` on ${row.issueDate}` : ''} (from Excel import)` });
          }
          const released = isLast ? finalStatus !== 'in-use' && row.issuedTo : true;
          if (released && row.issuedTo) {
            const retired = isLast && finalStatus === 'retired';
            const reason = [row.strictStatus ? null : row.statusText, row.comments].filter(Boolean).join(' — ');
            const on = row.fields.returnDate ? ` on ${row.fields.returnDate}` : '';
            pending.history.push({ assetId, eventType: retired ? 'retired' : 'returned', employeeId: row.employeeId,
              note: `${retired ? 'Retired' : 'Returned'} by ${holder}${on}${reason ? `: ${reason}` : ''} (from Excel import)` });
          }
        }
      };

      // A serial already in inventory is never inserted again; instead the
      // sheet's current state is applied to it the way the app would:
      //   with someone else  -> reassigned (previous holder's return recorded)
      //   back in stock      -> returned (to the client, for client assets)
      //   retired            -> retired
      // The app wins when it has newer information: a change is made only
      // when the sheet's date (Date of Issue, or Return Date) is on or after
      // the date the app assigned it. Anything already matching is counted
      // as up to date. Accessories follow their laptop, as in the app.
      const nameOf = (id) => lookups.employeeNamesById.get(String(id)) || `employee #${id}`;
      const stateText = (status, holderId) => {
        if (status === 'in-use') return nameOf(holderId);
        if (status === 'returned') return 'returned to client';
        return status === 'retired' ? 'retired' : 'stock';
      };
      // An import only moves existing assets between holders; other details
      // changed in the sheet are not applied, so the result says so.
      const detailsDiffer = (listed, { fields, assetName }) => [
        [listed.name, assetName], [listed.model, fields.model], [listed.brand, fields.brand],
        [listed.location, fields.location], [listed.cost_cents, fields.costCents],
      ].some(([now, sheet]) => now !== undefined && sheet != null && sheet !== ''
        && String(sheet).trim().toLowerCase() !== String(now ?? '').trim().toLowerCase());
      const differing = [];
      const syncExistingAsset = async (pending, listed, { item, finalRow, status, assignedTo, unresolvedHolder }) => {
        const label = `${finalRow.sheetName}, serial ${item.serial}`;
        const matchesSheet = (asset) => (status === 'in-use'
          ? asset.status === 'in-use' && Number(asset.assigned_to) === Number(assignedTo)
          : asset.status === status);
        // Most rows match already; only one about to change is read again and
        // locked, or an accessory, which its main device's row may have moved.
        const existing = !listed.parent_id && (unresolvedHolder || matchesSheet(listed)) ? listed : await lockExistingAsset(client, listed.id);
        const heldBy = existing.status === 'in-use' ? existing.assigned_to : null;
        const appState = stateText(existing.status, heldBy);

        // The sheet names someone the directory does not have (or who left):
        // say so, and leave the asset as it is in the app.
        if (unresolvedHolder) {
          pending.warnings.push(`${unresolvedHolder.inactive ? `Employee ${unresolvedHolder.name} is no longer active` : `Employee not found: ${unresolvedHolder.name}`}`
            + ` (${label}); left as ${appState}`);
          pending.unchanged += 1;
          return;
        }
        if (matchesSheet(existing)) {
          if (detailsDiffer(listed, finalRow)) pending.differing.push(item.serial);
          pending.unchanged += 1;
          return;
        }

        const sheetState = stateText(status, assignedTo);
        const keep = (why) => {
          pending.warnings.push(`${label}: the sheet has it ${status === 'in-use' ? `with ${sheetState}` : `as ${sheetState}`}, `
            + `the app ${heldBy ? `with ${appState}` : `as ${appState}`}; ${why}`);
          pending.unchanged += 1;
        };
        if (existing.asset_type !== finalRow.fields.assetType) {
          return keep(`it is ${existing.asset_type}-owned in the app but on a ${finalRow.fields.assetType} sheet, so it was not changed.`);
        }
        if (existing.status === 'retired') return keep('it is retired in the app, so it was not changed.');
        if (existing.asset_type === 'client' && existing.status === 'returned') {
          return keep('it has already gone back to the client, so it was not changed.');
        }

        // The app's date for its current state: when the holder got it, or
        // when it last came back. The sheet must be as new (same day counts:
        // the check step lists every change before anything is saved).
        const sheetDate = status === 'in-use' ? finalRow.issueDate : (finalRow.fields.returnDate || finalRow.issueDate);
        const appDate = heldBy ? existing.assigned_date : existing.last_released_on;
        const appEvent = heldBy ? 'assignment' : 'return';
        const retiringFromStock = status === 'retired' && !heldBy;
        if (appDate && !sheetDate && !retiringFromStock) {
          return keep(`the app's ${appEvent} is dated ${appDate} and the sheet row has no date; `
            + `add ${status === 'in-use' ? 'the Date of Issue' : 'a Return Date or Date of Issue'} to apply it.`);
        }
        if (appDate && sheetDate && sheetDate < appDate) {
          return keep(`the app's ${appEvent} on ${appDate} is newer than the sheet's ${sheetDate}, so it was kept.`);
        }
        if (status === 'in-use' && !sheetDate) {
          return keep('add the Date of Issue to apply it.');
        }

        const sheetNote = `(from Excel import, ${finalRow.sheetName} row ${finalRow.rowNum})`;
        if (status === 'in-use') {
          await assetActions.assign(existing.id, assignedTo, sheetDate,
            `Issued to ${nameOf(assignedTo)} on ${sheetDate} ${sheetNote}`, actorUser, { reassign: true, client });
        } else if (status === 'retired') {
          await assetActions.retire(existing.id, `Retired ${sheetNote}`, true, actorUser, { client });
        } else if (heldBy) {
          await assetActions.return(existing.id, `Returned${sheetDate ? ` (sheet date ${sheetDate})` : ''} ${sheetNote}`,
            actorUser, { client, returnDate: finalRow.fields.returnDate });
        } else {
          return keep('only a held asset can be returned, so it was not changed.');
        }
        pending.updated.push(`${item.serial}: ${appState} → ${sheetState}`);
      };

      const history = [];
      const prepared = [];
      const leftOutSerials = new Set();
      for (const item of items) {
        const finalRow = item.rows[item.rows.length - 1];
        const { fields } = finalRow;
        const lifecycle = rowLifecycle(finalRow);
        const rowLabel = `${finalRow.sheetName}, serial ${item.serial}`;
        const warnings = [];

        // Nobody has it: company assets are in stock, a client's asset is back
        // with the client.
        const releasedStatus = fields.assetType === 'client' ? 'returned' : 'available';
        let status;
        if (finalRow.strictStatus) {
          status = lifecycle || (finalRow.issuedTo ? 'in-use' : releasedStatus);
        } else if (lifecycle === 'retired' || lifecycle === 'available') {
          // A released client asset went back to the client, not into stock —
          // and is never retired (a legacy note saying so means it went back).
          status = fields.assetType === 'client' ? 'returned' : lifecycle;
        } else {
          status = finalRow.issuedTo ? 'in-use' : releasedStatus;
        }

        // A holder who left (soft-deleted) or is not in the directory cannot
        // hold the asset: import it as available (a client's asset as returned
        // to the client) and say who had it.
        let previousHolder = null;
        let unresolvedHolder = null;
        if (status === 'in-use' && !finalRow.employeeId) {
          previousHolder = finalRow.issuedTo;
          unresolvedHolder = { name: finalRow.issuedTo, inactive: finalRow.holderInactive };
          status = releasedStatus;
          warnings.push(finalRow.holderInactive
            ? `Employee ${finalRow.issuedTo} is no longer active (${rowLabel}); imported as ${status === 'returned' ? 'returned to client' : status}`
            : `Employee not found: ${finalRow.issuedTo} (${rowLabel}); imported as available`);
        }
        const assignedTo = status === 'in-use' ? finalRow.employeeId : null;

        const notes = [];
        for (const row of item.rows) {
          if (row.comments) notes.push(row.comments);
          if (!row.strictStatus && row.statusText && !IN_USE_PATTERN.test(row.statusText)) notes.push(`Sheet status: ${row.statusText}`);
        }
        if (previousHolder) notes.push(`Previously held by ${previousHolder}`);
        else if (status !== 'in-use' && finalRow.issuedTo) notes.push(`Last issued to ${finalRow.issuedTo}`);
        if (finalRow.serialGenerated) notes.push('No serial number in the sheet; serial generated on import');
        if (item.serial.toLowerCase() !== finalRow.serial.toLowerCase()) notes.push(`Sheet serial ${finalRow.serial} is shared with another item`);

        // Categories are created outside the row savepoint so a failed row
        // cannot roll back a category a later row still refers to.
        // Assets already in inventory keep theirs, so none is created for them.
        const known = (serial) => lookups.assetIdsBySerial.has(serial.toLowerCase());
        let categoryId = finalRow.category?.id ?? null;
        if (!finalRow.category && !known(item.serial)) categoryId = await resolveCategory(finalRow.categoryType);
        const adaptorText = finalRow.adaptorSerial;
        const adaptorSerial = adaptorText && (withoutPlaceholder(adaptorText) || generatedAdaptorSerialFor(item.serial));
        // An adaptor with its own row (new exports) is created from that row.
        const adaptorHasOwnRow = Boolean(adaptorSerial) && serialsWithOwnRow.has(adaptorSerial.toLowerCase());
        const adaptorCategoryId = adaptorSerial && !adaptorHasOwnRow && !known(adaptorSerial) ? await resolveCategory('Adaptor') : null;

        // Returned to client is final, so a name that may just be misspelt
        // must not decide it: such a row is left out, with its accessories.
        const leftOut = status === 'returned' && unresolvedHolder && !unresolvedHolder.inactive && !known(item.serial);
        if (leftOut) leftOutSerials.add(item.serial.toLowerCase());

        const work = async (pending) => {
          const existing = lookups.existingAssetsBySerial.get(item.serial.toLowerCase());
          if (existing) {
            await syncExistingAsset(pending, existing, { item, finalRow, status, assignedTo, unresolvedHolder });
            // An Adaptor S/N added to the sheet later: create and link it.
            if (adaptorSerial && !adaptorHasOwnRow && !idsBySerial.has(adaptorSerial.toLowerCase())) {
              const laptop = await client.query('SELECT status, assigned_to, assigned_date::text AS assigned_date FROM assets WHERE id = $1', [existing.id]);
              const now = laptop.rows[0] || {};
              await insertAsset({
                name: `Adaptor for ${item.serial}`,
                categoryId: adaptorCategoryId,
                serialNumber: adaptorSerial,
                status: now.status === 'in-use' ? 'in-use' : releasedStatus,
                assignedTo: now.status === 'in-use' ? now.assigned_to : null,
                assignedDate: now.status === 'in-use' ? now.assigned_date : null,
                parentId: existing.id,
                parentSerial: item.serial,
                assetType: fields.assetType,
                createdNote: `Adaptor linked to laptop ${item.serial} via Excel upload`,
              }, pending);
            }
            return;
          }
          if (finalRow.parentSerial && leftOutSerials.has(finalRow.parentSerial.toLowerCase())) {
            pending.skipped.push(`${rowLabel}: not imported, because its main device ${finalRow.parentSerial} was not. Correct that row and import both again.`);
            return;
          }
          if (leftOut) {
            pending.skipped.push(`Employee not found: ${unresolvedHolder.name} (${rowLabel}); not imported. Correct the name or add them `
              + 'under Employees, or set the Status to returned if it went back to the client');
            return;
          }
          const assetId = await insertAsset({
            ...fields,
            name: finalRow.assetName
              || [fields.brand, fields.model].map(withoutPlaceholder).filter(Boolean).join(' ')
              || item.serial,
            categoryId,
            serialNumber: item.serial,
            status,
            assignedTo,
            assignedDate: assignedTo ? finalRow.issueDate : null,
            notes: notes.length ? notes.join('\n') : null,
          }, pending);
          if (!assetId) return;

          logHoldingHistory(pending, assetId, item.rows, status);

          // Adaptor S/N (Laptops sheet) becomes a linked accessory that
          // follows its laptop's holder and status.
          if (adaptorSerial && !adaptorHasOwnRow) {
            await insertAsset({
              name: `Adaptor for ${item.serial}`,
              categoryId: adaptorCategoryId,
              serialNumber: adaptorSerial,
              status,
              assignedTo,
              assignedDate: assignedTo ? finalRow.issueDate : null,
              parentId: assetId,
              parentSerial: item.serial,
              assetType: fields.assetType,
              createdNote: `Adaptor linked to laptop ${item.serial} via Excel upload`,
            }, pending);
          }
        };
        prepared.push({ item, finalRow, warnings, work });
      }

      const newPending = () => ({ inserted: [], skipped: [], history: [], updated: [], warnings: [], differing: [], unchanged: 0 });
      const undo = (pending) => {
        for (const [key] of pending.inserted) idsBySerial.delete(key);
      };
      const record = ({ item, finalRow, warnings }, pending) => {
        results.skipped.push(...pending.skipped);
        results.updated.push(...pending.updated);
        results.warnings.push(...pending.warnings);
        results.unchanged += pending.unchanged;
        differing.push(...pending.differing);
        if (pending.inserted.length === 0) return;
        history.push(...pending.history);
        results.imported += pending.inserted.length;
        results.warnings.push(...warnings);
        if (finalRow.serialGenerated) results.generatedSerials++;
        if (item.rows.length > 1) results.handovers += item.rows.length - 1;
        const parentSerial = finalRow.parentSerial || laptopByAdaptorSerial.get(item.serial.toLowerCase());
        if (parentSerial) links.push({ item, finalRow, parentSerial });
      };

      // Items are saved in chunks behind one savepoint each. If anything in a
      // chunk fails, the chunk is rolled back and replayed one item per
      // savepoint, so a bad row still fails alone with its own error.
      const CHUNK = 50;
      for (let start = 0; start < prepared.length; start += CHUNK) {
        const chunk = prepared.slice(start, start + CHUNK);
        const pendings = [];
        const chunkOutcome = await withRowSavepoint(client, async () => {
          for (const entry of chunk) {
            const pending = newPending();
            pendings.push(pending);
            await entry.work(pending);
          }
        });
        if (chunkOutcome.ok) {
          chunk.forEach((entry, i) => record(entry, pendings[i]));
          continue;
        }
        pendings.forEach(undo);
        for (const entry of chunk) {
          const pending = newPending();
          const outcome = await withRowSavepoint(client, () => entry.work(pending));
          if (!outcome.ok) {
            undo(pending);
            results.errors.push({
              row: entry.finalRow.rowNum, sheet: entry.finalRow.sheetName, serial: entry.item.serial,
              messages: [`Could not be saved: ${outcome.error.message}`],
            });
            continue;
          }
          record(entry, pending);
        }
      }

      if (differing.length > 0) {
        results.warnings.push(`${differing.length} asset(s) already in inventory have a different name, brand, model, location or price in the sheet `
          + `(${differing.slice(0, 5).join(', ')}${differing.length > 5 ? '…' : ''}). Importing does not change these; edit them in Inventory`);
      }

      await logHistoryEvents(history, actorUser, client);

      // Link accessories once every row exists, so a child may come before
      // its parent. A parent skipped as a duplicate links to the existing one.
      for (const { item, finalRow, parentSerial } of links) {
        const childId = idsBySerial.get(item.serial.toLowerCase());
        const parentId = idsBySerial.get(parentSerial.toLowerCase());
        if (!childId || childId === parentId) continue;
        if (!parentId) {
          results.warnings.push(`${finalRow.sheetName}, serial ${item.serial}: imported without its main device ${parentSerial}, which could not be imported`);
          continue;
        }
        const outcome = await withRowSavepoint(client, () => linkAccessory(client, parentId, childId));
        if (!outcome.ok) {
          results.errors.push({
            row: finalRow.rowNum, sheet: finalRow.sheetName, serial: item.serial,
            messages: [`Imported, but could not be linked to parent ${parentSerial}: ${outcome.error.message}`],
          });
        }
      }

      if (dryRun) throw DRY_RUN_ROLLBACK;
    });
  } catch (err) {
    if (err !== DRY_RUN_ROLLBACK) throw err;
  }

  return results;
};

module.exports = {
  exportAssetsToExcel,
  importAssetsFromExcel,
  excelDateToISO,
  excelNumberToCents,
  normalizeAssetStatus,
  optionalExcelText,
  normalizeEmployeeImportName,
  findEmployeeIdByImportName,
  importCategoryName,
  parseLifecycleText,
  parseStatusKeyword,
  groupRowsIntoItems,
  COLUMN_ALIASES,
};
