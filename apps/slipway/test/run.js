// node test/run.js — the parts of Slipway that don't need a window.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const repo = require('../src/repo');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`  ✓ ${name}`); };

t('bumpVersion', () => {
  assert.equal(repo.bumpVersion('1.4.9', 'patch'), '1.4.10');
  assert.equal(repo.bumpVersion('1.4.9', 'minor'), '1.5.0');
  assert.equal(repo.bumpVersion('1.4.9', 'major'), '2.0.0');
  assert.equal(repo.bumpVersion('0.2', 'patch'), '0.2.1');
  assert.equal(repo.bumpVersion('1.0.0-beta.1', 'patch'), '1.0.1');
});
t('validVersion', () => { assert.ok(repo.validVersion('0.1.0')); assert.ok(!repo.validVersion('1.2')); assert.ok(!repo.validVersion('v1.2.3')); });

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'slipway-test-'));
fs.mkdirSync(path.join(root, 'apps', 'demo'), { recursive: true });
fs.mkdirSync(path.join(root, 'tools'));
fs.writeFileSync(path.join(root, 'tools', 'utility.mjs'), '');
fs.writeFileSync(path.join(root, 'suite.json'), '{}');
const pj = '{\n    "name": "demo",\n    "version": "0.3.1",\n    "dependencies": { "x": { "version": "9.9.9" } }\n}\n';
fs.writeFileSync(path.join(root, 'apps', 'demo', 'package.json'), pj);
fs.writeFileSync(path.join(root, 'apps', 'demo', 'package-lock.json'), JSON.stringify({ name: 'demo', version: '0.3.1', lockfileVersion: 3, packages: { '': { name: 'demo', version: '0.3.1' }, 'node_modules/x': { version: '9.9.9' } } }, null, 2) + '\n');

t('isPackageRoot', () => { assert.ok(repo.isPackageRoot(root)); assert.ok(!repo.isPackageRoot(os.tmpdir())); });
t('setVersion keeps formatting and other versions', () => {
  repo.setVersion(root, 'demo', '0.3.2');
  const text = fs.readFileSync(path.join(root, 'apps', 'demo', 'package.json'), 'utf8');
  assert.equal(text, pj.replace('"0.3.1"', '"0.3.2"'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'apps', 'demo', 'package-lock.json'), 'utf8'));
  assert.equal(lock.version, '0.3.2'); assert.equal(lock.packages[''].version, '0.3.2'); assert.equal(lock.packages['node_modules/x'].version, '9.9.9');
  assert.throws(() => repo.setVersion(root, 'demo', 'nope'));
});
t('notesFor reads the changelog', () => {
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), '# Changelog\n\n- 2026-12-01 09:15 — **Demo 0.3.2** (2 changed) — Faster start\n- 2026-11-20 — **Demo Pro 1.0.0** — other app\n- 2026-11-02 — **Demo 0.3.1**\n');
  const notes = repo.notesFor(root, 'Demo');
  assert.equal(notes.length, 2);
  assert.deepEqual(notes[0], { date: '2026-12-01 09:15', version: '0.3.2', text: 'Faster start' });
  assert.equal(notes[1].text, '');
});
fs.rmSync(root, { recursive: true, force: true });
console.log(`\n  ${n} passed`);
