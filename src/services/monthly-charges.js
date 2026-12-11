'use strict';
const { assertContractDates } = require('../utils/rental-lifecycle');
const { dueDate } = require('../utils/period');
const { ownerId } = require('../utils/scope');
const { effectiveContractsForPeriod } = require('../utils/contract-amendments');
function generateMonthlyCharges(
  db,
  req,
  period,
  fallbackDueDay = 10,
  preview = false,
  onlyContractId = null,
) {
  const monthEnd = dueDate(period, 31);
  const scoped = req.user && req.user.id && req.user.role !== 'admin';
  const uid = ownerId(req);
  const tx = db.transaction(() => {
    const contractRows = db
      .prepare(
        `
      SELECT * FROM contracts
      WHERE (? IS NULL OR id = ?) AND status IN ('active', 'ended')
        AND (status = 'ended' OR tenant_id IN (SELECT id FROM tenants WHERE status = 'active'))
        AND unit_id IN (SELECT u.id FROM units u JOIN properties p ON p.id = u.property_id WHERE u.archived_at IS NULL AND p.archived_at IS NULL)
        AND (start_date IS NULL OR DATE(start_date) <= DATE(?))
        ${scoped ? 'AND unit_id IN (SELECT u.id FROM units u JOIN properties p ON p.id = u.property_id WHERE p.owner_user_id = ?)' : ''}
      ORDER BY unit_id
    `,
      )
      .all(onlyContractId, onlyContractId, monthEnd, ...(scoped ? [uid] : []));
    const invalidContracts = [];
    const contracts = effectiveContractsForPeriod(db, contractRows, period).filter((c) => {
      try {
        assertContractDates({ ...c, end_date: c.current_terms.end_date });
        return true;
      } catch {
        invalidContracts.push({
          contract_id: c.id,
          tenant_id: c.tenant_id,
          unit_id: c.unit_id,
          reason: 'invalid_contract_dates',
          requires_manual_decision: true,
        });
        return false;
      }
    });
    const contractUnitIds = new Set(contracts.map((contract) => Number(contract.unit_id)));
    const tenantFallbacks = db
      .prepare(
        `
      SELECT
        t.id AS tenant_id,
        t.current_unit_id AS unit_id,
        COALESCE(u.base_rent, 0) AS rent_amount,
        COALESCE(u.base_media, 0) AS media_amount
      FROM tenants t
      JOIN units u ON u.id = t.current_unit_id
      JOIN properties p ON p.id = u.property_id
      WHERE t.status = 'active'
        AND t.current_unit_id IS NOT NULL AND u.archived_at IS NULL AND p.archived_at IS NULL
        ${scoped ? 'AND t.owner_user_id = ? AND p.owner_user_id = ?' : ''}
      ORDER BY t.current_unit_id
    `,
      )
      .all(...(scoped ? [uid, uid] : []))
      .filter((tenant) => !contractUnitIds.has(Number(tenant.unit_id)));
    const items = [];
    let created = 0,
      skipped = 0;
    const upsert = db.prepare(`
      INSERT INTO payments (owner_user_id,period,tenant_id,unit_id,contract_id,due_day,due_date,rent_amount,media_amount,late_fee_amount,late_fee_paid,late_fee_manual,total_paid,status,source)
      VALUES (@owner_user_id,@period,@tenant_id,@unit_id,@contract_id,@due_day,@due_date,@rent_amount,@media_amount,0,0,0,0,'pending',@source)
      ON CONFLICT DO NOTHING
    `);

    function insertPayment(row, source) {
      const dueDay = row.due_day || fallbackDueDay;
      const data = {
        period,
        owner_user_id: uid,
        contract_id: row.contract_id || null,
        tenant_id: row.tenant_id,
        unit_id: row.unit_id,
        due_day: dueDay,
        due_date: dueDate(period, dueDay),
        rent_amount: row.rent_amount || row.rent || 0,
        media_amount: row.media_amount || row.media_advance || 0,
        source,
      };
      const existing = row.contract_id
        ? db
            .prepare(
              'SELECT id, rent_amount, media_amount FROM payments WHERE period = ? AND (contract_id = ? OR (contract_id IS NULL AND unit_id = ? AND tenant_id = ?))',
            )
            .get(period, row.contract_id, row.unit_id, row.tenant_id)
        : db
            .prepare(
              'SELECT id, rent_amount, media_amount FROM payments WHERE period = ? AND unit_id = ? AND tenant_id = ?',
            )
            .get(period, row.unit_id, row.tenant_id);
      items.push({
        ...data,
        ...(existing
          ? {
              rent_amount: existing.rent_amount,
              media_amount: existing.media_amount,
              calculated_rent: data.rent_amount,
              calculated_media: data.media_amount,
              amount_mismatch:
                existing.rent_amount !== data.rent_amount || existing.media_amount !== data.media_amount,
            }
          : {}),
        tenant_name: db.prepare('SELECT name FROM tenants WHERE id = ?').get(row.tenant_id)?.name,
        start_date: row.start_date,
        end_date: row.end_date,
        prorated: !!row.prorated,
        exists: !!existing,
      });
      if (existing) {
        skipped++;
        return;
      }
      if (preview) {
        created++;
        return;
      }
      const r = upsert.run(data);
      if (r.changes) created++;
      else skipped++;
    }

    for (const c of contracts) {
      const terms = c.current_terms;
      const start = c.start_date && c.start_date > period + '-01' ? c.start_date : period + '-01';
      const end = c.tenancy_end_date && c.tenancy_end_date < monthEnd ? c.tenancy_end_date : monthEnd;
      const days = Number(monthEnd.slice(-2));
      const ratio = (Number(end.slice(-2)) - Number(start.slice(-2)) + 1) / days;
      insertPayment(
        {
          contract_id: c.id,
          start_date: start,
          end_date: end,
          prorated: ratio < 1,
          tenant_id: c.tenant_id,
          unit_id: c.unit_id,
          due_day: terms.pay_by_day || 31,
          rent_amount: Math.round((terms.rent || 0) * ratio * 100) / 100,
          media_amount: Math.round((terms.media_advance || 0) * ratio * 100) / 100,
        },
        'contract',
      );
    }

    return {
      created,
      skipped,
      items,
      manual_decisions: [
        ...invalidContracts,
        ...tenantFallbacks.map((t) => ({
          ...t,
          reason: 'no_contract_for_period',
          requires_manual_decision: true,
          tenant_name: db.prepare('SELECT name FROM tenants WHERE id = ?').get(t.tenant_id)?.name,
        })),
      ],
      source_counts: {
        contracts: contracts.length,
        tenants: 0,
        manual_decisions: tenantFallbacks.length,
      },
      fallback_used: false,
    };
  });
  return { period, ...tx() };
}
module.exports = { generateMonthlyCharges };
