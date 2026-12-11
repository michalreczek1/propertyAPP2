'use strict';
const assert = require('assert/strict');
const crypto = require('crypto');

const protectedTables = [
  'contracts',
  'contract_amendments',
  'payments',
  'payment_entries',
  'payment_receipt_requests',
  'report_versions',
  'monthly_summary',
  'expenses',
  'recurring_costs',
  'recurring_cost_month_status',
  'bank_transactions',
  'bank_matches',
  'settings',
  'user_settings',
];
function financialFingerprint(db) {
  const hash = crypto.createHash('sha256');
  for (const table of protectedTables) {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) continue;
    hash.update(table);
    for (const row of db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).iterate())
      hash.update(JSON.stringify(row));
  }
  return hash.digest('hex');
}
function planRecovery(db, baseline) {
  const candidates = [],
    conflicts = [];
  const auditCursor = baseline.prepare('SELECT COALESCE(MAX(id),0) id FROM audit_log').get().id;
  for (const previous of baseline.prepare('SELECT * FROM tenants WHERE current_unit_id IS NOT NULL').all()) {
    const current = db.prepare('SELECT * FROM tenants WHERE id=?').get(previous.id);
    if (current?.current_unit_id === previous.current_unit_id) continue;
    const unit = db
      .prepare(
        'SELECT u.*,p.archived_at property_archived_at FROM units u JOIN properties p ON p.id=u.property_id WHERE u.id=?',
      )
      .get(previous.current_unit_id);
    const contracts = db
      .prepare(
        "SELECT id,start_date,end_date FROM contracts WHERE tenant_id=? AND unit_id=? AND status='active'",
      )
      .all(previous.id, previous.current_unit_id);
    const manuallyChanged = db
      .prepare(
        `SELECT 1 FROM audit_log WHERE id>? AND (
      (resource='tenants' AND target_id=?) OR (resource='units' AND target_id=?) OR
      (resource='contracts' AND target_id IN (SELECT CAST(id AS TEXT) FROM contracts WHERE tenant_id=?))) LIMIT 1`,
      )
      .get(auditCursor, String(previous.id), String(previous.current_unit_id), previous.id);
    const occupied = db
      .prepare("SELECT 1 FROM tenants WHERE status='active' AND current_unit_id=? AND id!=?")
      .get(previous.current_unit_id, previous.id);
    if (
      !current ||
      current.status !== previous.status ||
      current.current_unit_id !== null ||
      current.owner_user_id !== previous.owner_user_id ||
      !unit ||
      (previous.status === 'active' &&
        (unit.archived_at || unit.property_archived_at || contracts.length !== 1 || occupied)) ||
      manuallyChanged
    ) {
      conflicts.push({ tenant_id: previous.id, reason: 'requires_manual_review' });
      continue;
    }
    const beforeContract =
      contracts.length === 1
        ? baseline.prepare('SELECT * FROM contracts WHERE id=?').get(contracts[0].id)
        : null;
    if (
      previous.status === 'active' &&
      (!beforeContract ||
        beforeContract.status !== 'active' ||
        beforeContract.tenant_id !== previous.id ||
        beforeContract.unit_id !== previous.current_unit_id ||
        beforeContract.end_date !== contracts[0].end_date)
    ) {
      conflicts.push({ tenant_id: previous.id, reason: 'contract_changed' });
      continue;
    }
    candidates.push({ tenant_id: previous.id, unit_id: previous.current_unit_id, status: previous.status });
  }
  return { candidates, conflicts };
}
function recoverAssignments(db, baseline, expectedCount) {
  return db
    .transaction(() => {
      const plan = planRecovery(db, baseline);
      assert.equal(plan.conflicts.length, 0, 'Manual changes or conflicts require review');
      assert.equal(plan.candidates.length, expectedCount, 'Recovery count changed; run a fresh preview');
      const before = financialFingerprint(db);
      for (const item of plan.candidates) {
        const result = db
          .prepare('UPDATE tenants SET current_unit_id=? WHERE id=? AND status=? AND current_unit_id IS NULL')
          .run(item.unit_id, item.tenant_id, item.status);
        assert.equal(result.changes, 1);
        if (item.status === 'active')
          db.prepare("UPDATE units SET status='rented' WHERE id=?").run(item.unit_id);
        db.prepare(
          `INSERT INTO audit_log(action,resource,target_id,status_code,request_path)
        VALUES('repair','tenants',?,200,'/maintenance/restore-expired-tenancy-assignment')`,
        ).run(String(item.tenant_id));
      }
      assert.equal(
        financialFingerprint(db),
        before,
        'Financial or contract history changed; recovery rolled back',
      );
      assert.equal(db.pragma('foreign_key_check').length, 0);
      return { restored: plan.candidates.length, financialHistoryUnchanged: true };
    })
    .immediate();
}
module.exports = { planRecovery, recoverAssignments, financialFingerprint };
