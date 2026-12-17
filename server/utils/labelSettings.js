// QR label settings stored on a category. Null sizes mean "the default for
// this kind of asset", which the web app works out (client utils/labelSizes).
const LABEL_FIELDS = ['label_qr_mm', 'label_width_mm', 'label_height_mm', 'label_layout'];
const LABEL_COLUMNS = LABEL_FIELDS.map((field) => `c.${field}`).join(', ');

const millimetres = (value) => (value === null || value === undefined ? null : Number(value));

const mapLabelSettings = (row) => ({
  qrMm: millimetres(row.label_qr_mm),
  widthMm: millimetres(row.label_width_mm),
  heightMm: millimetres(row.label_height_mm),
  layout: row.label_layout || null,
});

module.exports = { LABEL_COLUMNS, mapLabelSettings };
