'use strict';
const assert = require('assert/strict');
const Database = require('better-sqlite3');
const migrate = require('../src/services/payment-history-migration');
const db = new Database(':memory:');
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE tenants(id INTEGER PRIMARY KEY, name TEXT);
  CREATE TABLE contracts(id INTEGER PRIMARY KEY, tenant_id INTEGER, unit_id INTEGER, start_date TEXT, end_date TEXT);
  CREATE TABLE payments(id INTEGER PRIMARY KEY, tenant_id INTEGER, unit_id INTEGER, period TEXT, total_paid REAL, paid_date TEXT);
  CREATE UNIQUE INDEX uniq_payments_period_unit_tenant ON payments(period, unit_id, tenant_id) WHERE unit_id IS NOT NULL AND tenant_id IS NOT NULL;
  INSERT INTO tenants VALUES(1, 'Poprzedni najemca');
  INSERT INTO contracts VALUES(1, 1, 1, '2025-01-01', '2025-11-30');
  INSERT INTO payments VALUES(1, 1, 1, '2025-11', 400, '2025-12-02');
  INSERT INTO payments VALUES(2, 1, 1, '2025-10', 250, NULL);
`);
db.transaction(() => migrate(db))();
assert.deepEqual(db.prepare('SELECT amount, received_on FROM payment_entries ORDER BY id').all(), [
  { amount: 400, received_on: '2025-12-02' },
  { amount: 250, received_on: null },
]);
db.exec(
  "UPDATE tenants SET name = 'Nowy najemca'; UPDATE payments SET total_paid = 1275, paid_date = '2025-12-03' WHERE id = 1",
);
assert.equal(
  db.prepare('SELECT tenant_name_snapshot FROM payments WHERE id = 1').get().tenant_name_snapshot,
  'Poprzedni najemca',
);
assert.equal(db.prepare('SELECT contract_id FROM payments WHERE id = 1').get().contract_id, 1);
assert.deepEqual(
  db
    .prepare('SELECT amount FROM payment_entries WHERE payment_id = 1 ORDER BY id')
    .all()
    .map((e) => e.amount),
  [400, 875],
);
db.exec('UPDATE payments SET closed_at = CURRENT_TIMESTAMP WHERE id = 1');
assert.equal(
  db.prepare('SELECT SUM(amount) AS total FROM payment_entries WHERE payment_id = 1').get().total,
  1275,
);
assert.throws(() => db.exec('UPDATE payment_entries SET amount = 0'), /immutable/);
assert.throws(() => db.exec('DELETE FROM payment_entries'), /immutable/);
assert.throws(() => db.exec('DELETE FROM payments WHERE id = 1'), /FOREIGN KEY/);
db.exec(
  "INSERT INTO payments(id,tenant_id,unit_id,period,total_paid,contract_id) VALUES(3,1,1,'2025-11',0,2)",
);
assert.equal(db.prepare("SELECT COUNT(*) AS c FROM payments WHERE period = '2025-11'").get().c, 2);
db.close();
console.log(
  '✓ Payment history migration: preserved amounts/dates, unknown dates, snapshots, additive settlement and immutable entries',
);
