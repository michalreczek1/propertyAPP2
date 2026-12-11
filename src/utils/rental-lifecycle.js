'use strict';
const { todayLocalISO } = require('./period');
const { decorateContractsWithTerms } = require('./contract-amendments');

function validDate(value) {
  if (!value) return true;
  const date = new Date(value + 'T00:00:00Z');
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}
function assertContractDates(contract) {
  if (!validDate(contract.start_date) || !validDate(contract.end_date))
    throw Object.assign(new Error('invalid_contract_date'), { status: 400 });
  if (contract.start_date && contract.end_date && contract.end_date < contract.start_date)
    throw Object.assign(new Error('contract_end_before_start'), { status: 400 });
}
function lifecycleStatus(contract, date = todayLocalISO()) {
  if (contract.status !== 'active') return contract.status;
  if (contract.start_date && contract.start_date > date) return 'planned';
  // Only an explicit manager action ends a tenancy. A nominal end date does not.
  return 'active';
}
function assertUnitOpen(db, unitId) {
  const unit = db
    .prepare(
      'SELECT u.archived_at, p.archived_at AS property_archived_at FROM units u JOIN properties p ON p.id = u.property_id WHERE u.id = ?',
    )
    .get(unitId);
  if (unit && (unit.archived_at || unit.property_archived_at))
    throw Object.assign(new Error('archived_unit_cannot_receive_new_charges_or_contracts'), { status: 409 });
}
// Start scheduled tenancies without deleting manual or historical assignments.
// An elapsed contract date must never evict a tenant or reactivate an inactive one.
function syncRentalOccupancy(db, date = todayLocalISO()) {
  const contracts = decorateContractsWithTerms(db, db.prepare('SELECT * FROM contracts').all(), {
    asOf: date,
  });
  const units = db
    .prepare(
      'SELECT u.*, p.archived_at AS property_archived_at FROM units u JOIN properties p ON p.id = u.property_id',
    )
    .all();
  const closed = new Set(units.filter((u) => u.archived_at || u.property_archived_at).map((u) => u.id));
  const active = contracts.filter((c) => lifecycleStatus(c, date) === 'active' && !closed.has(c.unit_id));
  db.transaction(() => {
    const tenants = db.prepare('SELECT id, current_unit_id, status FROM tenants').all();
    for (const tenant of tenants) {
      const current = active.find((c) => c.tenant_id === tenant.id);
      if (current && tenant.status === 'active' && tenant.current_unit_id === null) {
        const occupied = tenants.some(
          (other) =>
            other.id !== tenant.id && other.status === 'active' && other.current_unit_id === current.unit_id,
        );
        if (!occupied)
          db.prepare('UPDATE tenants SET current_unit_id = ? WHERE id = ?').run(current.unit_id, tenant.id);
        if (!occupied) {
          tenant.current_unit_id = current.unit_id;
          if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='audit_log'").get())
            db.prepare(
              `INSERT INTO audit_log(action,resource,target_id,status_code,request_path)
              VALUES('reconcile','tenants',?,200,'/maintenance/start-or-continue-tenancy')`,
            ).run(String(tenant.id));
        }
      }
    }
    const assigned = new Set(
      db
        .prepare(
          "SELECT current_unit_id FROM tenants WHERE status = 'active' AND current_unit_id IS NOT NULL",
        )
        .all()
        .map((t) => t.current_unit_id),
    );
    for (const unit of units) {
      if (!closed.has(unit.id) && !contracts.some((c) => c.unit_id === unit.id) && !assigned.has(unit.id))
        continue;
      const status = !closed.has(unit.id) && assigned.has(unit.id) ? 'rented' : 'vacant';
      if (unit.status !== status) db.prepare('UPDATE units SET status = ? WHERE id = ?').run(status, unit.id);
    }
  })();
}
module.exports = { assertContractDates, assertUnitOpen, lifecycleStatus, syncRentalOccupancy };
