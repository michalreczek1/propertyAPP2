'use strict';
const { canSeeAll, ownerId } = require('../utils/scope');
function scopeKey(req) {
  return canSeeAll(req) ? 'all' : `owner:${ownerId(req)}`;
}
function hasVersions(db) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'report_versions'").get();
}
function getVersion(db, period, req, version = null) {
  if (!hasVersions(db)) return null;
  return db
    .prepare(
      `SELECT * FROM report_versions WHERE scope_key = ? AND period = ? ${version ? 'AND version = ?' : ''} ORDER BY version DESC LIMIT 1`,
    )
    .get(scopeKey(req), period, ...(version ? [version] : []));
}
function listVersions(db, period, req) {
  if (!hasVersions(db)) return [];
  return db
    .prepare('SELECT * FROM report_versions WHERE scope_key = ? AND period = ? ORDER BY version DESC')
    .all(scopeKey(req), period)
    .map((row) => {
      const snapshot = JSON.parse(row.snapshot_json);
      return {
        version: row.version,
        created_at: row.created_at,
        reason: row.reason,
        totals: snapshot.totals,
        tax: snapshot.tax,
      };
    });
}
function saveVersion(db, period, req, snapshot, reason) {
  const previous = getVersion(db, period, req);
  const version = (previous?.version || 0) + 1;
  db.prepare(
    'INSERT INTO report_versions(scope_key, period, version, actor_user_id, reason, snapshot_json) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(scopeKey(req), period, version, ownerId(req), reason, JSON.stringify(snapshot));
  return getVersion(db, period, req);
}
function financialFingerprint(snapshot) {
  return JSON.stringify({
    totals: snapshot.totals,
    tax: snapshot.tax,
    costs: snapshot.costs_by_category,
    cash: {
      received: snapshot.cash_flow.received,
      unknown_date: snapshot.cash_flow.unknown_date,
      entries: snapshot.cash_flow.entries.map((entry) => [
        entry.id,
        entry.payment_id,
        entry.amount,
        entry.received_on,
      ]),
    },
    charges: snapshot.per_unit.map((row) => [
      row.payment_id,
      row.tenant_name,
      row.contract_id,
      row.rent_amount,
      row.media_amount,
      row.other_amount,
      row.total_paid,
      row.late_fee_amount,
      row.late_fee_paid,
      row.expenses,
    ]),
  });
}
module.exports = { scopeKey, getVersion, listVersions, saveVersion, financialFingerprint };
