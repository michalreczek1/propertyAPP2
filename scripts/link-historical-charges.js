'use strict';
const { createHash } = require('node:crypto');
const Database = require('better-sqlite3');
const { effectiveContractsForPeriod } = require('../src/utils/contract-amendments');
const { dueDate, isValidPeriod, currentPeriod } = require('../src/utils/period');
const { assertContractDates } = require('../src/utils/rental-lifecycle');

// Hold back partial months, changing terms and closed reports for manual review.
function planLinks(db) {
  const payments = db
    .prepare(
      `SELECT p.*, t.owner_user_id tenant_owner, pr.owner_user_id property_owner,
 EXISTS(SELECT 1 FROM report_versions v WHERE v.period=p.period) AS versioned
 FROM payments p LEFT JOIN tenants t ON t.id=p.tenant_id LEFT JOIN units u ON u.id=p.unit_id
 LEFT JOIN properties pr ON pr.id=u.property_id WHERE p.contract_id IS NULL ORDER BY p.id`,
    )
    .all();
  const candidates = db.prepare(
    "SELECT * FROM contracts WHERE unit_id=? AND tenant_id=? AND status IN ('active','ended') ORDER BY id",
  );
  const conflict = db.prepare('SELECT 1 FROM payments WHERE period=? AND contract_id=?');
  const changed = db.prepare(
    "SELECT 1 FROM contract_amendments WHERE contract_id=? AND status='signed' AND effective_date>? AND effective_date<=? AND (rent IS NOT NULL OR media_advance IS NOT NULL)",
  );
  const links = [],
    skipped = {};
  function skip(reason) {
    skipped[reason] = (skipped[reason] || 0) + 1;
  }
  for (const p of payments) {
    if (!isValidPeriod(p.period) || p.period > currentPeriod() || !p.unit_id || !p.tenant_id) {
      skip('missing_or_future');
      continue;
    }
    if (p.closed_at || p.versioned) {
      skip('closed');
      continue;
    }
    if (p.owner_user_id !== p.tenant_owner || p.owner_user_id !== p.property_owner) {
      skip('owner');
      continue;
    }
    const rows = candidates.all(p.unit_id, p.tenant_id);
    const matches = effectiveContractsForPeriod(db, rows, p.period);
    if (matches.length !== 1) {
      skip(matches.length ? 'ambiguous' : 'no_contract');
      continue;
    }
    const c = matches[0],
      start = p.period + '-01',
      end = dueDate(p.period, 31);
    if (
      !c.start_date ||
      c.start_date > start ||
      (c.tenancy_end_date && c.tenancy_end_date < end) ||
      changed.get(c.id, start, end)
    ) {
      skip('partial_or_changed');
      continue;
    }
    try {
      assertContractDates(c);
      assertContractDates({ ...c, end_date: c.tenancy_end_date });
    } catch {
      skip('invalid_dates');
      continue;
    }
    if (
      c.rent == null ||
      c.media_advance == null ||
      c.current_terms.rent !== p.rent_amount ||
      c.current_terms.media_advance !== p.media_amount
    ) {
      skip('different_terms');
      continue;
    }
    if (conflict.get(p.period, c.id)) {
      skip('existing');
      continue;
    }
    links.push([p.id, c.id]);
  }
  return { links, skipped, token: createHash('sha256').update(JSON.stringify(links)).digest('hex') };
}

function protectedDigest(db) {
  const hash = createHash('sha256');
  for (const table of [
    'payments',
    'payment_entries',
    'report_versions',
    'contracts',
    'contract_amendments',
    'tenants',
    'units',
  ]) {
    for (const row of db.prepare('SELECT * FROM ' + table + ' ORDER BY id').iterate()) {
      if (table === 'payments') delete row.contract_id;
      hash.update(JSON.stringify(row));
    }
  }
  return hash.digest('hex');
}

function applyLinks(db, token) {
  return db
    .transaction(() => {
      const plan = planLinks(db);
      if (plan.token !== token) throw Error('Link plan changed');
      const before = protectedDigest(db);
      const update = db.prepare('UPDATE payments SET contract_id=? WHERE id=? AND contract_id IS NULL');
      const audit = db.prepare(
        "INSERT INTO audit_log(action,resource,target_id,status_code,request_path) VALUES('link','payments',?,200,?)",
      );
      for (const [id, contract] of plan.links) {
        if (update.run(contract, id).changes !== 1) throw Error('Link conflict');
        audit.run(String(id), '/maintenance/link-historical-charges/contracts/' + contract);
      }
      if (
        protectedDigest(db) !== before ||
        db.pragma('foreign_key_check').length ||
        db.pragma('quick_check', { simple: true }) !== 'ok'
      )
        throw Error('Integrity check failed');
      return { linked: plan.links.length, protectedDigest: before };
    })
    .immediate();
}

if (require.main === module) {
  const apply = process.argv[2] === '--apply';
  const db = new Database(process.env.DB_FILE, { readonly: !apply, fileMustExist: true });
  try {
    if (apply) console.log(applyLinks(db, process.argv[3]));
    else
      db.transaction(() => {
        const { links, skipped, token } = planLinks(db);
        console.log({ eligible: links.length, skipped, token, protectedDigest: protectedDigest(db) });
      })();
  } finally {
    db.close();
  }
}
module.exports = { planLinks, applyLinks, protectedDigest };
