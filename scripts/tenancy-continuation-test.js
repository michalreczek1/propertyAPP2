'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const Database = require('better-sqlite3');
const { syncRentalOccupancy } = require('../src/utils/rental-lifecycle');
const { decorateContractsWithTerms } = require('../src/utils/contract-amendments');
const { generateMonthlyCharges } = require('../src/services/monthly-charges');
const {
  planRecovery,
  recoverAssignments,
  financialFingerprint,
} = require('../src/services/tenancy-assignment-recovery');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'propertyapp-continuation-'));
async function main() {
  const file = path.join(folder, 'current.db'),
    backupFile = path.join(folder, 'before.db');
  const migrated = spawnSync(process.execPath, ['scripts/migrate.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DB_FILE: file, NODE_ENV: 'test' },
    encoding: 'utf8',
  });
  assert.equal(migrated.status, 0, migrated.stderr);
  const db = new Database(file);
  db.pragma('foreign_keys=ON');
  let baseline;
  try {
    db.exec(`INSERT INTO properties(id,name) VALUES(1,'Synthetic');
      INSERT INTO units(id,property_id,name,status) VALUES(1,1,'Continued','rented'),(2,1,'Manual','rented'),(3,1,'Inactive','vacant'),(4,1,'Future','vacant'),(5,1,'Ended','vacant');
      INSERT INTO tenants(id,name,status,current_unit_id) VALUES(1,'Continued','active',1),(2,'Manual','active',2),(3,'Inactive','inactive',3),(4,'Future','active',NULL),(5,'Ended','inactive',NULL);
      INSERT INTO contracts(id,tenant_id,unit_id,start_date,end_date,status,rent,media_advance) VALUES
        (1,1,1,'2024-01-01','2025-01-31','active',1000,200),
        (3,3,3,'2024-01-01','2025-01-31','active',900,100),
        (4,4,4,'2099-01-01','2099-01-31','active',900,100),
        (5,5,5,'2024-01-01','2025-01-31','ended',900,100);
      INSERT INTO payments(id,period,tenant_id,unit_id,rent_amount,media_amount,total_paid,paid_date) VALUES(1,'2026-12',1,1,1000,200,400,'2026-12-02');`);
    const history = financialFingerprint(db);
    for (const date of ['2026-12-10', '2026-12-11', '2027-01-01']) syncRentalOccupancy(db, date);
    assert.deepEqual(db.prepare('SELECT id,current_unit_id,status FROM tenants ORDER BY id').all(), [
      { id: 1, current_unit_id: 1, status: 'active' },
      { id: 2, current_unit_id: 2, status: 'active' },
      { id: 3, current_unit_id: 3, status: 'inactive' },
      { id: 4, current_unit_id: null, status: 'active' },
      { id: 5, current_unit_id: null, status: 'inactive' },
    ]);
    assert.equal(
      financialFingerprint(db),
      history,
      'Calendar changes must preserve all financial and contract history',
    );
    const contract = decorateContractsWithTerms(
      db,
      [db.prepare('SELECT * FROM contracts WHERE id=1').get()],
      { asOf: '2026-12-11' },
    )[0];
    assert.equal(contract.lifecycle_status, 'active');
    assert.equal(contract.continued_indefinitely, true);
    assert.equal(contract.end_date, '2025-01-31');
    assert.equal(contract.tenancy_end_date, null);
    const preview = generateMonthlyCharges(db, {}, '2027-01', 10, true);
    assert.deepEqual(
      preview.items.map((i) => [i.tenant_id, i.rent_amount, i.media_amount]),
      [[1, 1000, 200]],
    );
    assert.ok(preview.manual_decisions.some((i) => i.tenant_id === 2));
    assert.equal(financialFingerprint(db), history, 'Preview must not change history');
    await db.backup(backupFile);
    baseline = new Database(backupFile, { readonly: true });
    db.exec(
      "UPDATE tenants SET current_unit_id=NULL WHERE id IN (1,3);UPDATE units SET status='vacant' WHERE id=1",
    );
    assert.equal(planRecovery(db, baseline).candidates.length, 2);
    assert.throws(() => recoverAssignments(db, baseline, 3), /count changed/);
    assert.equal(db.prepare('SELECT current_unit_id FROM tenants WHERE id=1').get().current_unit_id, null);
    assert.deepEqual(recoverAssignments(db, baseline, 2), { restored: 2, financialHistoryUnchanged: true });
    assert.equal(db.prepare('SELECT current_unit_id FROM tenants WHERE id=1').get().current_unit_id, 1);
    assert.deepEqual(db.prepare('SELECT current_unit_id,status FROM tenants WHERE id=3').get(), {
      current_unit_id: 3,
      status: 'inactive',
    });
    assert.equal(
      db.prepare('SELECT status FROM units WHERE id=3').get().status,
      'vacant',
      'Restoring inactive history must not occupy a unit',
    );
    assert.equal(financialFingerprint(db), history);
    assert.equal(recoverAssignments(db, baseline, 0).restored, 0, 'Recovery is idempotent');
    db.exec(
      "UPDATE tenants SET current_unit_id=NULL WHERE id=1;INSERT INTO audit_log(action,resource,target_id,status_code,request_path) VALUES('put','tenants','1',200,'/api/tenants/1')",
    );
    assert.equal(planRecovery(db, baseline).conflicts.length, 1);
    assert.throws(() => recoverAssignments(db, baseline, 1), /Manual changes/);
    assert.equal(financialFingerprint(db), history);
    db.exec(`
      INSERT INTO contract_amendments(contract_id,amendment_number,effective_date,new_end_date,status,rent)
        VALUES(1,'A1','2025-02-01','2026-03-31','signed',1200);
      UPDATE tenants SET current_unit_id=1 WHERE id=1;
      UPDATE contracts SET tenancy_end_date='2027-03-31',deactivate_on_end=1,workflow_stage='ending' WHERE id=1;
      INSERT INTO tenants(id,name,status) VALUES(10,'Successor','active');
      INSERT INTO contracts(id,tenant_id,unit_id,start_date,rent,status) VALUES(10,10,1,'2027-04-01',1500,'active');
    `);
    syncRentalOccupancy(db, '2027-03-31');
    assert.equal(db.prepare('SELECT current_unit_id FROM tenants WHERE id=1').get().current_unit_id, 1);
    assert.equal(db.prepare('SELECT current_unit_id FROM tenants WHERE id=10').get().current_unit_id, null);
    for (let i = 0; i < 2; i++) syncRentalOccupancy(db, '2027-04-01');
    assert.deepEqual(db.prepare('SELECT current_unit_id,status FROM tenants WHERE id=1').get(), {
      current_unit_id: null,
      status: 'inactive',
    });
    assert.equal(db.prepare('SELECT current_unit_id FROM tenants WHERE id=10').get().current_unit_id, 1);
    assert.equal(db.prepare('SELECT end_date FROM contracts WHERE id=1').get().end_date, '2025-01-31');
    assert.equal(
      db
        .prepare("SELECT count(*) n FROM contract_workflow_events WHERE contract_id=1 AND to_stage='ended'")
        .get().n,
      1,
    );
    const [ended] = decorateContractsWithTerms(db, [db.prepare('SELECT * FROM contracts WHERE id=1').get()], {
      asOf: '2027-04-01',
    });
    assert.equal(ended.base_terms.end_date, '2025-01-31');
    assert.equal(ended.effective_end_date, '2026-03-31');
    assert.equal(ended.tenancy_end_date, '2027-03-31');
    assert.equal(
      generateMonthlyCharges(db, {}, '2027-03', 10, true).items.find((p) => p.contract_id === 1).rent_amount,
      1200,
    );
    assert.ok(!generateMonthlyCharges(db, {}, '2027-04', 10, true).items.some((p) => p.contract_id === 1));
    console.log(
      '✓ Continuation preserves active/manual assignments, inactive tenants, future starts, full charges and financial history; guarded recovery is atomic and idempotent',
    );
  } finally {
    baseline?.close();
    db.close();
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => fs.rmSync(folder, { recursive: true, force: true }));
