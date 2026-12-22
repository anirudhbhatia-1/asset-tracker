const ExcelJS = require('exceljs');
const { pool } = require('../db');

// The downloadable Excel template for Inventory → Import Excel.
//
// It is the same layout as the export (sheet names and headers the importer
// reads in its strict mode) plus what keeps the data consistent while it is
// typed: a "How to fill" sheet with worked examples, dropdowns for Status,
// Category, Location and the holder's email (from this app's own lists),
// real date cells, serials stored as text, and a note on every header.
// Sheets the importer does not know ("How to fill", "Lists") are ignored.

const DATA_ROWS = 1000;
const LAST_ROW = DATA_ROWS + 1;

const COMPANY_STATUSES = ['available', 'in-use', 'retired'];
const CLIENT_STATUSES = ['in-use', 'returned']; // never in our stock

// Column kinds: text, serial (stored as text), date, money, status, category,
// location, email. `required` only changes the header colour and note.
const COMMON_HOLDING = (statuses) => [
  { header: 'Serial Number', kind: 'serial', required: true, width: 26,
    note: 'Required, unique. Type it exactly as printed on the device. Write NA only if it really has none (a serial is generated).' },
  { header: 'Status', kind: 'status', statuses, required: true, width: 12,
    note: `Required. ${statuses.join(' / ')}.\nin-use = someone has it now (fill Issued To Email and Date of Issue).\n${statuses.includes('available') ? 'available = in stock' : 'returned = back with the client'}.` },
  { header: 'Issued To Email', kind: 'email', width: 32,
    note: 'Who has it (in-use), or who gave it back (with a Return Date). Pick from the list; add new employees in AssetTrack first. Leave empty if nobody had it.' },
  { header: 'Date of Issue', kind: 'date', width: 14,
    note: 'Date it was handed to the employee in Issued To Email.' },
  { header: 'Return Date', kind: 'date', width: 14,
    note: `Date it came back. Needed when Status is ${statuses.filter((status) => status !== 'in-use').join('/')} and Issued To Email is filled. Leave empty while the employee still has it.` },
];

const PURCHASE = [
  { header: 'Date of Invoice', kind: 'date', width: 14, note: 'Purchase / invoice date.' },
  { header: 'Purchase Price', kind: 'money', width: 14, note: 'Rupees, numbers only (e.g. 61900 or 595.50). Use 0 for free items.' },
  { header: 'Vendor', kind: 'text', width: 28, note: 'Shop or distributor it was bought from.' },
  { header: 'Service/Warranty', kind: 'text', width: 16, note: 'e.g. 3 Year ADP, 12 Months.' },
  { header: 'Warranty Last Date', kind: 'date', width: 16, note: 'Last day of warranty.' },
];

const TAIL = [
  { header: 'Location', kind: 'location', width: 14, note: 'Office it is at. Pick from the list.' },
  { header: 'Parent Serial', kind: 'serial', width: 22, note: 'Only for accessories (adaptor, charger): serial of the laptop it belongs to. It follows that laptop.' },
  { header: 'Asset Name', kind: 'text', width: 24, note: 'Optional. Defaults to Brand + Model.' },
  { header: 'Comments', kind: 'text', width: 36, note: 'Free notes, e.g. "with mouse pad". Do NOT write returns here: use Status, Issued To Email and Return Date.' },
];

const SHEETS = [
  {
    name: 'Laptops',
    columns: [
      ...COMMON_HOLDING(COMPANY_STATUSES),
      { header: 'Category', kind: 'category', width: 18, note: 'Usually Laptop (used when empty).' },
      { header: 'Brand', kind: 'text', width: 12, note: 'e.g. Lenovo, Dell.' },
      { header: 'Model', kind: 'text', width: 20, note: 'e.g. IdeaPad 5.' },
      { header: 'Adaptor S/N', kind: 'serial', width: 26, note: 'Charger serial; it becomes a linked accessory. NA if not recorded.' },
      { header: 'Processor', kind: 'text', width: 26 },
      { header: 'RAM', kind: 'text', width: 16 },
      { header: 'HDD', kind: 'text', width: 16, note: 'Storage, e.g. 512 GB SSD.' },
      { header: 'Screen Size', kind: 'text', width: 12 },
      { header: 'Graphics Card', kind: 'text', width: 20 },
      { header: 'OS', kind: 'text', width: 14 },
      { header: 'MS Office', kind: 'text', width: 18 },
      { header: 'Anti-Virus', kind: 'text', width: 12 },
      ...PURCHASE,
      { header: 'Warranty Upgrade', kind: 'text', width: 16 },
      ...TAIL,
    ],
  },
  {
    name: 'Headphones',
    columns: [
      ...COMMON_HOLDING(COMPANY_STATUSES),
      { header: 'Category', kind: 'category', required: true, width: 18, note: 'Required. Usually Audio & Headset.' },
      { header: 'Type', kind: 'text', width: 14, note: 'e.g. Headphone, Earphone.' },
      { header: 'Brand', kind: 'text', width: 12 },
      { header: 'Model', kind: 'text', width: 18 },
      { header: 'Color', kind: 'text', width: 10 },
      ...PURCHASE,
      ...TAIL,
    ],
  },
  {
    name: 'Keyboard Mouse',
    columns: [
      ...COMMON_HOLDING(COMPANY_STATUSES),
      { header: 'Category', kind: 'category', required: true, width: 18, note: 'Required. e.g. Keyboard & Mouse, Monitor, Adaptor.' },
      { header: 'Hardware Type', kind: 'text', width: 22, note: 'e.g. Wireless Mouse, Monitor, Laptop Stand.' },
      { header: 'Brand', kind: 'text', width: 12 },
      { header: 'Model', kind: 'text', width: 26 },
      { header: 'Color', kind: 'text', width: 10 },
      ...PURCHASE,
      ...TAIL,
    ],
  },
  {
    name: 'Client Laptops',
    columns: [
      ...COMMON_HOLDING(CLIENT_STATUSES).map((column) => (column.header === 'Return Date'
        ? { ...column, header: 'Returned On', note: 'Date it went back to the client (Status returned).' }
        : column)),
      { header: 'Client Name', kind: 'text', width: 18, note: 'The client that owns it.' },
      { header: 'Received On', kind: 'date', width: 14, note: 'Date we received it from the client.' },
      { header: 'Category', kind: 'category', width: 18, note: 'Usually Laptop.' },
      { header: 'Type', kind: 'text', width: 12, note: 'e.g. Laptop.' },
      { header: 'Brand', kind: 'text', width: 12 },
      { header: 'Model', kind: 'text', width: 20 },
      ...TAIL,
    ],
  },
];

// Scenario examples on the "How to fill" sheet (never imported).
const EXAMPLES = [
  ['New mouse in the cupboard, never issued', 'available', '', '', '', ''],
  ['Mouse given to an employee', 'in-use', 'employee@yourcompany.com', '01-Nov-2026', '', ''],
  ['Mouse the employee gave back (stays on their history)', 'available', 'employee@yourcompany.com', '01-Nov-2026', '03-Dec-2026', 'Working, back in stock'],
  ['Mouse handed to someone else after it came back', 'in-use', 'new.person@yourcompany.com', '05-Dec-2026', '', 'Write only the latest holder'],
  ['Broken mouse an employee returned', 'retired', 'employee@yourcompany.com', '01-Nov-2026', '03-Dec-2026', 'Scroll wheel broken'],
  ['Client laptop given back to the client', 'returned', 'employee@yourcompany.com', '01-Nov-2026', '10-Dec-2026', 'Client Laptops sheet only'],
];

const RULES = [
  'Fill one row per physical item. Use the sheet that matches the item (other accessories, monitors and stands go on Keyboard Mouse).',
  'Pick Status, Category, Location and Issued To Email from the dropdowns. Typed values that are not on the list are refused.',
  'Status says where the item is NOW. Never put "returned by …" or "in stock" in Issued To or Comments.',
  'in-use: Issued To Email and Date of Issue are filled, Return Date is empty.',
  'available / retired after an employee had it: keep their email in Issued To Email and fill Return Date. The return is then recorded on their history.',
  'available / retired and nobody had it: leave Issued To Email, Date of Issue and Return Date empty.',
  'Client laptops are never in our stock: in-use while an employee has one, returned once it is given back. A returned one cannot be issued again.',
  'Dates: type them as dates (e.g. 03-Dec-2026). They show as DD-MMM-YYYY so you can see at once if Excel read the day and month the wrong way round. No future dates.',
  'Serial Number is stored as text, so long numbers keep every digit. Paste with "Paste Special → Values" so the formatting stays.',
  'Asset IDs (TV-LAP-0001, CLI-LAP-0001) are given out automatically on import. Serial Number is always the manufacturer’s serial, never an Asset ID.',
  'A new employee must be added in AssetTrack (Employees) before items can be issued to them; then download a fresh template.',
  'Upload with Inventory → Import Excel. You will see every error and change first; nothing is saved until you confirm.',
];

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
const REQUIRED_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } };

const columnLetter = (index) => {
  let n = index;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
};

const listRule = (formula, title, message) => ({
  type: 'list',
  allowBlank: true,
  formulae: [formula],
  showErrorMessage: true,
  errorStyle: 'stop',
  errorTitle: title,
  error: message,
});

const buildAssetImportTemplate = async (dependencies = {}) => {
  const databasePool = dependencies.pool || pool;
  const [categories, locations, employees] = await Promise.all([
    databasePool.query('SELECT name FROM categories ORDER BY name'),
    databasePool.query('SELECT name FROM locations ORDER BY name'),
    databasePool.query(`SELECT LOWER(email) AS email FROM employees
      WHERE deleted_at IS NULL AND email IS NOT NULL AND email <> '' ORDER BY LOWER(email)`),
  ]);
  const lists = {
    company: COMPANY_STATUSES,
    client: CLIENT_STATUSES,
    category: categories.rows.map((row) => row.name),
    location: locations.rows.map((row) => row.name),
    email: [...new Set(employees.rows.map((row) => row.email))],
  };

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'AssetTrack';
  workbook.created = new Date();

  // ── How to fill ──
  const guide = workbook.addWorksheet('How to fill', { properties: { tabColor: { argb: 'FF16A34A' } } });
  guide.getColumn(1).width = 52;
  for (let c = 2; c <= 6; c += 1) guide.getColumn(c).width = c === 3 ? 30 : 16;
  guide.getColumn(6).width = 30;
  guide.addRow(['AssetTrack import template']).font = { bold: true, size: 16 };
  guide.addRow(['Fill the four item sheets (Laptops, Headphones, Keyboard Mouse, Client Laptops). This sheet and Lists are ignored on upload.']);
  guide.addRow([]);
  guide.addRow(['Rules']).font = { bold: true, size: 13 };
  RULES.forEach((rule, i) => {
    const row = guide.addRow([`${i + 1}. ${rule}`]);
    guide.mergeCells(row.number, 1, row.number, 6);
    row.alignment = { wrapText: true, vertical: 'top' };
    row.height = 30;
  });
  guide.addRow([]);
  guide.addRow(['Examples (how the same mouse is written in each situation)']).font = { bold: true, size: 13 };
  const head = guide.addRow(['Situation', 'Status', 'Issued To Email', 'Date of Issue', 'Return Date', 'Comments']);
  head.eachCell((cell) => { cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = HEADER_FILL; });
  for (const example of EXAMPLES) guide.addRow(example).alignment = { wrapText: true, vertical: 'top' };
  guide.addRow([]);
  const legend = guide.addRow(['Blue headers are required. Hover over any header for what to put in it.']);
  legend.font = { italic: true };

  // ── Lists (dropdown sources) ──
  const listSheet = workbook.addWorksheet('Lists');
  const listColumns = [['company', 'Status (company)'], ['client', 'Status (client)'], ['category', 'Category'], ['location', 'Location'], ['email', 'Employee email']];
  const listRange = {};
  listColumns.forEach(([key, title], i) => {
    const col = i + 1;
    const letter = columnLetter(col);
    listSheet.getColumn(col).width = key === 'email' ? 36 : 20;
    listSheet.getCell(1, col).value = title;
    listSheet.getCell(1, col).font = { bold: true };
    lists[key].forEach((value, r) => { listSheet.getCell(r + 2, col).value = value; });
    listRange[key] = lists[key].length ? `Lists!$${letter}$2:$${letter}$${lists[key].length + 1}` : null;
  });
  listSheet.state = 'hidden';

  // ── Item sheets ──
  for (const definition of SHEETS) {
    const sheet = workbook.addWorksheet(definition.name, { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
    definition.columns.forEach((column, i) => {
      const col = i + 1;
      const letter = columnLetter(col);
      const range = `${letter}2:${letter}${LAST_ROW}`;
      sheet.getColumn(col).width = column.width || 16;

      const cell = sheet.getCell(1, col);
      cell.value = column.header;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = column.required ? REQUIRED_FILL : HEADER_FILL;
      cell.alignment = { vertical: 'middle' };
      if (column.note) cell.note = column.note;

      if (column.kind === 'serial' || column.kind === 'text' || column.kind === 'email') sheet.getColumn(col).numFmt = '@';
      if (column.kind === 'date') {
        sheet.getColumn(col).numFmt = 'dd-mmm-yyyy';
        sheet.dataValidations.add(range, {
          type: 'date', operator: 'between', allowBlank: true,
          formulae: [new Date(Date.UTC(2000, 0, 1)), new Date(Date.UTC(2100, 11, 31))],
          showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Not a date',
          error: 'Type a real date, e.g. 03-Dec-2026.',
        });
      }
      if (column.kind === 'money') {
        sheet.getColumn(col).numFmt = '#,##0.00';
        sheet.dataValidations.add(range, {
          type: 'decimal', operator: 'between', allowBlank: true, formulae: [0, 21474836.47],
          showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Not an amount',
          error: 'Numbers only, in rupees (e.g. 61900). Use 0 for free items.',
        });
      }
      const listKey = column.kind === 'status' ? (column.statuses === CLIENT_STATUSES ? 'client' : 'company') : column.kind;
      if (['status', 'category', 'location', 'email'].includes(column.kind) && listRange[listKey]) {
        const messages = {
          status: `Choose one of: ${lists[listKey].join(', ')}.`,
          category: 'Choose a category from the list. Ask an admin to add a new category in AssetTrack first.',
          location: 'Choose an office from the list.',
          email: 'Choose the employee email from the list. Add new employees in AssetTrack first, then download a fresh template.',
        };
        sheet.dataValidations.add(range, listRule(listRange[listKey], `Invalid ${column.header}`, messages[column.kind]));
      }
    });
    sheet.getRow(1).height = 22;
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: definition.columns.length } };
  }

  return workbook;
};

module.exports = { buildAssetImportTemplate, TEMPLATE_SHEETS: SHEETS };
