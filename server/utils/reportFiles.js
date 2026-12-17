const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { APP_TIMEZONE } = require('./dates');

// Turns a report ({ title, filters, generatedAt, columns, rows }) into a
// file. Columns are { key, header, width, type? }; width is in characters.

const formatDateTime = (value) => (value ? new Date(value).toLocaleString('en-GB', {
  timeZone: APP_TIMEZONE, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
}) : '');

const cellText = (column, row) => {
  const value = row[column.key];
  if (column.type === 'datetime') return formatDateTime(value);
  return value === null || value === undefined ? '' : String(value);
};

const reportToXlsx = async ({ title, filters, generatedAt, columns, rows }) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'AssetTrack';
  const sheet = workbook.addWorksheet(title.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' },
  });
  sheet.addRow([title]).font = { bold: true, size: 14 };
  sheet.addRow([`${filters} | ${rows.length} rows | Generated ${formatDateTime(generatedAt)}`]).font = { color: { argb: 'FF6B7280' } };
  sheet.addRow([]);
  const header = sheet.addRow(columns.map((column) => column.header));
  header.eachCell((cell) => {
    // eslint-disable-next-line no-param-reassign
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    // eslint-disable-next-line no-param-reassign
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
  });
  for (const row of rows) {
    // Text stays text (serials keep their digits); counts are real numbers.
    sheet.addRow(columns.map((column) => (column.type === 'number' ? row[column.key] : cellText(column, row))))
      .alignment = { vertical: 'top', wrapText: true };
  }
  columns.forEach((column, i) => { sheet.getColumn(i + 1).width = column.width + 2; });
  sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: columns.length } };
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

const MARGIN = 28;
const FONT_SIZE = 7.5;
const PAD = 3;

// The built-in PDF fonts cover Western characters only; anything else would
// print as random symbols.
const printable = (text) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E -ÿ\n–—…•]/g, '?');

const reportToPdf = ({ title, filters, generatedAt, columns, rows }) => new Promise((resolve, reject) => {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: MARGIN, bufferPages: true, info: { Title: title, Author: 'AssetTrack' } });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  doc.on('end', () => resolve(Buffer.concat(chunks)));
  doc.on('error', reject);

  const tableWidth = doc.page.width - 2 * MARGIN;
  const totalWidth = columns.reduce((sum, column) => sum + column.width, 0);
  const widths = columns.map((column) => (tableWidth * column.width) / totalWidth);
  const bottom = doc.page.height - MARGIN - 14;

  const drawRow = (texts, { header = false, shaded = false } = {}) => {
    doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(FONT_SIZE);
    const heights = texts.map((text, i) => doc.heightOfString(text || ' ', { width: widths[i] - 2 * PAD }));
    // A very long remark must not be taller than a page.
    const height = Math.min(Math.max(...heights), bottom - MARGIN - 60) + 2 * PAD;
    if (!header && doc.y + height > bottom) {
      doc.addPage();
      drawHeader();
    }
    const top = doc.y;
    if (header || shaded) doc.rect(MARGIN, top, tableWidth, height).fill(header ? '#1f2937' : '#f3f4f6');
    doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(FONT_SIZE).fillColor(header ? '#ffffff' : '#111827');
    let x = MARGIN;
    texts.forEach((text, i) => {
      doc.text(text, x + PAD, top + PAD, { width: widths[i] - 2 * PAD, height: height - 2 * PAD, ellipsis: true });
      x += widths[i];
    });
    doc.x = MARGIN;
    doc.y = top + height;
  };
  const drawHeader = () => drawRow(columns.map((column) => column.header), { header: true });

  doc.font('Helvetica-Bold').fontSize(14).fillColor('#111827').text(title);
  doc.font('Helvetica').fontSize(8).fillColor('#6b7280')
    .text(printable(`${filters} | ${rows.length} rows | Generated ${formatDateTime(generatedAt)}`));
  doc.moveDown(0.8);
  drawHeader();
  rows.forEach((row, index) => drawRow(columns.map((column) => printable(cellText(column, row))), { shaded: index % 2 === 1 }));
  if (!rows.length) doc.moveDown().font('Helvetica').fontSize(9).fillColor('#6b7280').text('Nothing to report for these filters.');

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i += 1) {
    doc.switchToPage(i);
    // Writing inside the bottom margin would otherwise start a new page.
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7).fillColor('#6b7280')
      .text(`AssetTrack | ${title} | Page ${i + 1} of ${count}`, MARGIN, doc.page.height - MARGIN, { width: tableWidth, align: 'center', lineBreak: false });
  }
  doc.end();
});

module.exports = { reportToXlsx, reportToPdf };
