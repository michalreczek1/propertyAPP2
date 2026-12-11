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
  const { planLinks, applyLinks, protectedDigest } = require('./link-historical-charges');
  const insert = db.prepare(
    'INSERT INTO payments(period,tenant_id,unit_id,rent_amount,media_amount,total_paid,closed_at) VALUES(?,?,?, ?,200,500,?)',
  );
  const eligible = insert.run('2025-01', tenant, unit, 1000, null).lastInsertRowid;
  insert.run('2025-02', tenant, unit, 900, null);
  insert.run('2025-03', tenant, unit, 1000, '2025-04-01');
  insert.run('2025-04', tenant, unit, 1000, null);
  insert.run('2025-05', tenant, unit, 1100, null);
  insert.run('2025-06', tenant, unit, 1100, null);
  insert.run('2025-07', tenant, unit, 1100, null);
  insert.run('2025-11', tenant, unit, 1100, null);
  db.prepare(
    "INSERT INTO contracts(tenant_id,unit_id,start_date,tenancy_end_date,status,rent,media_advance) VALUES(?,?,'2025-04-01','2025-04-30','ended',900,200)",
  ).run(tenant, unit);
  db.prepare(
    "INSERT INTO contract_amendments(contract_id,amendment_number,effective_date,status,rent) VALUES(?,'A','2025-05-10','signed',1100)",
  ).run(contract);
  db.prepare(
    "INSERT INTO report_versions(scope_key,period,version,reason,snapshot_json) VALUES('all','2025-07',1,'test','{}')",
  ).run();
  const before = protectedDigest(db);
  const plan = planLinks(db);
  assert.deepEqual(plan.links, [
    [eligible, contract],
    [eligible + 5, contract],
  ]);
  assert.deepEqual(plan.skipped, {
    different_terms: 1,
    closed: 2,
    ambiguous: 1,
    partial_or_changed: 1,
    existing: 1,
  });
  assert.throws(() => applyLinks(db, 'stale'), /plan changed/);
  assert.deepEqual(planLinks(db), plan);
  assert.equal(applyLinks(db, plan.token).linked, 2);
  assert.equal(planLinks(db).links.length, 0);
  assert.equal(protectedDigest(db), before);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='link'").get().n, 2);
  console.log(
    '✓ XLSX reimport preserves contract-linked charges and receipts; conflicting values require review',
  );
} finally {
  db?.close();
  fs.rmSync(folder, { recursive: true, force: true });
}
