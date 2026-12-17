// Our own Asset IDs (TV-LAP-0001, CLI-LAP-0001) are assigned by the database.
// One entered as a serial number, usually by scanning our label instead of the
// manufacturer's barcode, would make a single code mean two assets.
const ASSET_TAG_PATTERN = /^(TV|CLI)-[A-Z]{2,4}-\d{4,}$/i;

const assetTagAsSerialProblem = (serial) => (ASSET_TAG_PATTERN.test(String(serial ?? '').trim())
  ? `"${String(serial).trim()}" is an Asset ID, not a serial number; use the manufacturer's serial from the device`
  : null);

module.exports = { assetTagAsSerialProblem };
