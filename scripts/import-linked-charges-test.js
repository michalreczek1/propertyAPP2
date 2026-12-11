'use strict';
const assert = require('assert/strict'),
  fs = require('fs'),
  os = require('os'),
  path = require('path');
const { spawnSync } = require('child_process');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'propertyapp-import-review-'));
process.env.DB_FILE = path.join(folder, 'test.db');
let db;
try {
  for (const script of ['scripts/migrate.js', 'scripts/seed.js']) {
    const result = spawnSync(process.execPath, [script], {
      cwd: path.resolve(__dirname, '..'),
      env: { ...process.env, NODE_ENV: 'test' },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
  }
  db = require('../src/db');
  const XLSX = require('@e965/xlsx');
  const tenant = db.prepare("INSERT INTO tenants(name) VALUES('Kontrolny')").run().lastInsertRowid;
  const unit = db.prepare("SELECT id FROM units WHERE code='P1'").get().id;
  const contract = db
    .prepare(
      "INSERT INTO contracts(tenant_id,unit_id,start_date,rent,media_advance) VALUES(?,?,'2025-01-01',1000,200)",
    )
    .run(tenant, unit).lastInsertRowid;
  db.prepare(
    "INSERT INTO payments(period,tenant_id,unit_id,contract_id,rent_amount,media_amount,total_paid,status) VALUES('2025-11',?,?,?,1000,200,1200,'paid')",
  ).run(tenant, unit, contract);
  const original = db.prepare('SELECT * FROM payments').all(),
    ledger = db.prepare('SELECT * FROM payment_entries').all();
  const file = path.join(folder, 'synthetic.xlsx');
  function workbook(amount) {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['listopad 2025'],
        ['Pokój', 'dane os.', 'Do kiedy', 'Wpłata', 'Czynsz', 'Zaliczki na media'],
        [1, 'Kontrolny', 10, amount, 1000, 200],
        [],
      ]),
      'Kontrola',
    );
    XLSX.writeFile(wb, file);
  }
  const { runImport } = require('./import-excel');
  workbook(1200);
  runImport(file, { allowWrite: true, quiet: true });
  assert.equal(
    db.prepare('SELECT COUNT(*) n FROM payments').get().n,
    1,
    'Reimport duplicated a contract-linked charge',
  );
  assert.deepEqual(db.prepare('SELECT * FROM payments').all(), original);
  assert.deepEqual(db.prepare('SELECT * FROM payment_entries').all(), ledger);
  workbook(900);
  assert.throws(
    () => runImport(file, { allowWrite: true, quiet: true }),
    /contract_linked_charge_requires_review/,
  );
  assert.deepEqual(db.prepare('SELECT * FROM payments').all(), original);
  assert.deepEqual(db.prepare('SELECT * FROM payment_entries').all(), ledger);
  console.log(
    '✓ XLSX reimport preserves contract-linked charges and receipts; conflicting values require review',
  );
} finally {
  db?.close();
  fs.rmSync(folder, { recursive: true, force: true });
}
