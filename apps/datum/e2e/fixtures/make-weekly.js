// Makes a synthetic "weekly sign-ups" workbook like a real tab-per-week export: one tab per week (10-04-26…),
// a summary tab, made-up records (no real people). Used by the end-to-end tests.
const ExcelJS = require('exceljs');
const SOURCES = ['D2D', 'ORG', 'Direct Mail', 'Facebook', 'Google'];
const STATUS = ['Awaiting approval', 'Active', 'Inactive', 'AwaitingActivation', 'In deployment'];
const MARKETS = ['Sinton', 'Beeville', 'Marshall', 'Uvalde'];
const PLANS = ['500 Mbps', '1 Gig', '2 Gig'];
function rnd(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
module.exports = async function makeWeekly(file, weeks = ['09-27-26', '10-04-26', '10-11-26', '10-18-26']) {
  const wb = new ExcelJS.Workbook();
  const r = rnd(42);
  const sum = wb.addWorksheet('Summary');
  sum.addRow(['Week', 'Sign-ups']);
  let id = 50000;
  for (const wk of weeks) {
    const [m, d, y] = wk.split('-').map(Number);
    const start = new Date(2000 + y, m - 1, d);
    const ws = wb.addWorksheet(wk);
    ws.addRow(['Created', 'Account #', 'Status', 'Source', 'Market', 'City', 'Plan', 'Promo Code']);
    const n = 40 + Math.floor(r() * 40);
    for (let i = 0; i < n; i++) {
      const day = new Date(start.getTime() + Math.floor(r() * 7) * 864e5);
      const mk = MARKETS[Math.floor(r() * MARKETS.length)];
      ws.addRow([day, String(id++), STATUS[Math.floor(r() * r() * STATUS.length)], SOURCES[Math.floor(r() * r() * SOURCES.length)], mk, mk, PLANS[Math.floor(r() * PLANS.length)], r() > 0.7 ? 'FALL26' : '']);
    }
    ws.getColumn(1).numFmt = 'mm/dd/yyyy';
    sum.addRow([wk, n]);
  }
  await wb.xlsx.writeFile(file);
  return file;
};
if (require.main === module) module.exports(process.argv[2] || 'weekly.xlsx').then((f) => console.log('wrote', f));
