// Cel — what you've spent on fal.ai, from Cel's own estimates (fal's bill is the real number; the balance in Settings is live).
// Used for the monthly budget and the AI plugins' per-call and per-day limits.
'use strict';
const fs = require('fs');
const path = require('path');

class Ledger {
  constructor(file) { this.file = file; try { this.rows = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.rows = []; } }
  save() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); const keep = this.rows.filter((r) => Date.now() - r.t < 400 * 864e5); this.rows = keep; fs.writeFileSync(this.file, JSON.stringify(keep)); }
  add(row) { if (!(row.cost > 0)) return; this.rows.push({ t: Date.now(), ...row }); this.save(); }
  sum(since, filter = () => true) { return this.rows.filter((r) => r.t >= since && filter(r)).reduce((s, r) => s + (r.cost || 0), 0); }
  month() { const d = new Date(); return this.sum(new Date(d.getFullYear(), d.getMonth(), 1).getTime()); }
  today(byAi) { const d = new Date(); d.setHours(0, 0, 0, 0); return this.sum(d.getTime(), byAi ? (r) => r.by && r.by !== 'you' : undefined); }
  summary() {
    const d = new Date(); const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime(); const by = {};
    for (const r of this.rows.filter((x) => x.t >= start)) { const k = r.model || r.endpoint || 'other'; by[k] = (by[k] || 0) + r.cost; }
    return { month: this.month(), today: this.today(), todayAi: this.today(true), byModel: Object.entries(by).sort((a, b) => b[1] - a[1]).map(([model, cost]) => ({ model, cost })), recent: this.rows.slice(-30).reverse() };
  }
}
module.exports = { Ledger };
