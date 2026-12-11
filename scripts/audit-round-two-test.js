'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const Database = require('better-sqlite3');
const { syncRentalOccupancy, assertContractDates } = require('../src/utils/rental-lifecycle');
const { monthlyFinanceSummary } = require('../src/services/finance-summary');
const { getVersion } = require('../src/services/report-versions');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'propertyapp-audit2-'));
const file = path.join(folder, 'test.db');
let db;
function migrate() {
  const result = spawnSync(process.execPath, ['scripts/migrate.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, DB_FILE: file, NODE_ENV: 'test' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
}
try {
  migrate();
  db = new Database(file);
  db.pragma('foreign_keys = ON');
  db.exec(`
    INSERT INTO users(id,username,password_hash) VALUES(1,'audit2','test');
    INSERT INTO users(id,username,password_hash) VALUES(2,'audit2_other','test');
    INSERT INTO properties(id,name,owner_user_id) VALUES(1,'Audit2',1);
    INSERT INTO properties(id,name,owner_user_id) VALUES(2,'Other',2);
    INSERT INTO units(id,property_id,name,status) VALUES(1,1,'Lokal','vacant');
    INSERT INTO units(id,property_id,name,status) VALUES(2,2,'Other','vacant');
    INSERT INTO tenants(id,name,owner_user_id) VALUES(1,'Najemca',1);
    INSERT INTO tenants(id,name,owner_user_id) VALUES(2,'Other',2);
    INSERT INTO contracts(id,unit_id,tenant_id,start_date,end_date,status) VALUES(1,1,1,'2027-01-15','2027-01-31','active');
    INSERT INTO payments(owner_user_id,period,unit_id,tenant_id,rent_amount,total_paid,paid_date,closed_at)
      VALUES(1,'2026-10',1,1,1000,1000,'2026-10-10',CURRENT_TIMESTAMP);
    INSERT INTO payments(owner_user_id,period,unit_id,tenant_id,closed_at) VALUES(1,'2026-09',1,1,CURRENT_TIMESTAMP);
    INSERT INTO payments(owner_user_id,period,unit_id,tenant_id) VALUES(2,'2026-09',2,2);
    DROP TRIGGER report_versions_immutable;
    DROP TABLE report_versions;
    ALTER TABLE properties DROP COLUMN archived_at;
    ALTER TABLE units DROP COLUMN archived_at;
    DELETE FROM schema_migrations WHERE id = '2026-12-10-019-rental-archives-report-versions';
  `);
  db.close();
  db = null;
  migrate();
  db = new Database(file);
  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM report_versions').get().n,
    3,
    'Legacy close produces separate global and owner baselines',
  );
  assert.match(getVersion(db, '2026-10', null).reason, /z dnia migracji/);
  assert.equal(
    getVersion(db, '2026-09', null),
    undefined,
    'One owner closure must not close another owner or the global portfolio',
  );
  assert.ok(getVersion(db, '2026-09', { user: { id: 1, role: 'user' } }));
  assert.equal(getVersion(db, '2026-09', { user: { id: 2, role: 'user' } }), undefined);
  const frozen = monthlyFinanceSummary(db, '2026-10');
  assert.equal(frozen.totals.tax_total, 85);
  db.exec(
    "INSERT INTO settings(key,value) VALUES('tax.rate','20') ON CONFLICT(key) DO UPDATE SET value = '20'",
  );
  assert.equal(monthlyFinanceSummary(db, '2026-10').totals.tax_total, 85);
  assert.equal(monthlyFinanceSummary(db, '2026-10').correction_preview.totals.tax_total, 200);
  db.exec("UPDATE settings SET value = '8.5' WHERE key = 'tax.rate'");
  assert.equal(monthlyFinanceSummary(db, '2026-10').closure.has_changes, false);
  db.exec(
    "INSERT INTO payments(owner_user_id,period,unit_id,tenant_id,rent_amount,total_paid,paid_date) VALUES(1,'2026-11',1,1,100,100,'2026-10-31')",
  );
  assert.equal(
    monthlyFinanceSummary(db, '2026-10').closure.has_changes,
    true,
    'Cash-only changes require a visible correction too',
  );
  assert.equal(monthlyFinanceSummary(db, '2026-10').correction_preview.cash_received_delta, 100);
  assert.throws(() => db.exec("UPDATE report_versions SET snapshot_json = '{}'"), /immutable/);
  syncRentalOccupancy(db, '2027-01-14');
  assert.equal(db.prepare('SELECT status FROM units WHERE id = 1').get().status, 'vacant');
  syncRentalOccupancy(db, '2027-01-15');
  assert.equal(db.prepare('SELECT status FROM units WHERE id = 1').get().status, 'rented');
  assert.equal(db.prepare('SELECT current_unit_id FROM tenants WHERE id = 1').get().current_unit_id, 1);
  syncRentalOccupancy(db, '2027-02-01');
  assert.equal(db.prepare('SELECT status FROM units WHERE id = 1').get().status, 'rented');
  assert.equal(db.prepare('SELECT current_unit_id FROM tenants WHERE id = 1').get().current_unit_id, 1);
  db.exec(
    "UPDATE contracts SET status='ended' WHERE id=1; UPDATE tenants SET current_unit_id=NULL WHERE id=1",
  );
  syncRentalOccupancy(db, '2027-02-02');
  assert.equal(db.prepare('SELECT status FROM units WHERE id = 1').get().status, 'vacant');
  assert.throws(
    () => assertContractDates({ start_date: '2027-01-15', end_date: '2027-01-14' }),
    /end_before_start/,
  );
  assert.throws(() => assertContractDates({ start_date: '2027-02-30' }), /invalid_contract_date/);
  db.close();
  db = null;
  migrate();
  db = new Database(file);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM report_versions').get().n, 3, 'Migration is idempotent');
  assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
  assert.equal(db.pragma('foreign_key_check').length, 0);
  console.log(
    '✓ Round-two regression: migration baselines, immutable report parameters, idempotency and date-driven occupancy',
  );
} finally {
  if (db?.open) db.close();
  fs.rmSync(folder, { recursive: true, force: true });
}
