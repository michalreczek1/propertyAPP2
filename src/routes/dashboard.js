'use strict';
const router = require('express').Router();
const db = require('../db');
const { balanceExpr, overdueExpr, decoratePayment } = require('../utils/payment-balance');
const { currentPeriod, isValidPeriod, dueDate, todayLocalISO } = require('../utils/period');
const { monthlyFinanceSummary } = require('../services/finance-summary');
const { contractsEndingWithinDays, decorateContractsWithTerms } = require('../utils/contract-amendments');

const { canSeeAll, ownerId } = require('../utils/scope');

router.get('/badges', (req, res) => {
  const all = canSeeAll(req);
  const scope = all ? '' : ' AND owner_user_id = ?';
  const sql = `SELECT
 (SELECT count(*) FROM tenants WHERE status = 'active'${scope}) AS tenants,
 (SELECT count(*) FROM payments p WHERE ${overdueExpr('p')}${scope}) AS payments,
 (SELECT count(*) FROM tasks WHERE status = 'open'${scope}) AS tasks`;
  res.json(db.prepare(sql).get(...(all ? [] : Array(3).fill(ownerId(req)))));
});

router.get('/', (req, res) => {
  const period = req.query.period || currentPeriod();
  if (!isValidPeriod(period)) return res.status(400).json({ error: 'invalid_period' });
  const summary = monthlyFinanceSummary(db, period, req);
  const scoped = req.user && req.user.id && req.user.role !== 'admin';
  const scopeSql = `WHERE p.archived_at IS NULL AND u.archived_at IS NULL ${scoped ? 'AND p.owner_user_id = ?' : ''}`;
  const scopeParams = scoped ? [req.user.id] : [];

  // Lokale do statusu (z najemcą)
  const occUnits = db
    .prepare(
      `
    SELECT u.id, u.property_id, t.id AS tenant_id, u.name AS unit_name, u.code, p.name AS property_name,
           t.name AS tenant_name, u.base_rent + u.base_media AS monthly
    FROM units u
    JOIN properties p ON p.id = u.property_id
    LEFT JOIN tenants t ON t.current_unit_id = u.id AND t.status='active'
    ${scopeSql}
    ORDER BY p.name, u.code
  `,
    )
    .all(...scopeParams);

  const current = period === currentPeriod();
  const asOf = current ? todayLocalISO() : dueDate(period, 31);
  const rows = db
    .prepare(
      `SELECT c.*, t.name AS tenant_name FROM contracts c
    JOIN tenants t ON c.tenant_id=t.id JOIN units u ON c.unit_id=u.id JOIN properties p ON p.id=u.property_id
    ${scopeSql} AND c.status IN ('active','ended') AND c.start_date <= ?
    AND (c.tenancy_end_date >= ? OR (c.status='active' AND c.tenancy_end_date IS NULL))
    AND (c.status='ended' OR t.status='active') ORDER BY c.start_date,c.id`,
    )
    .all(...scopeParams, asOf, asOf);
  const contracts = new Map(decorateContractsWithTerms(db, rows, { asOf }).map((c) => [c.unit_id, c]));
  for (const unit of occUnits) {
    const contract = contracts.get(unit.id);
    if (!current) {
      unit.tenant_id = contract?.tenant_id ?? null;
      unit.tenant_name = contract?.tenant_name ?? null;
      unit.monthly = null;
    }
    if (contract && unit.tenant_id === contract.tenant_id)
      unit.monthly = contract.current_terms.rent + contract.current_terms.media_advance;
  }
  const rented = occUnits.filter((u) => u.tenant_id).length;
  const occupancy = {
    total: occUnits.length,
    rented,
    vacant: occUnits.length - rented,
    as_of: asOf,
    by_contract: !current,
  };

  // Bieżące płatności
  const currentPayments = db
    .prepare(
      `
    SELECT p.*, COALESCE(p.tenant_name_snapshot, t.name) AS tenant_name, t.avatar_color, u.name AS unit_name, u.code AS unit_code,
           pr.name AS property_name
    FROM payments p
    LEFT JOIN tenants t ON t.id = p.tenant_id
    LEFT JOIN units u ON u.id = p.unit_id
    LEFT JOIN properties pr ON pr.id = u.property_id
    WHERE p.period = ?
    ${scoped ? 'AND p.owner_user_id = ?' : ''}
    ORDER BY pr.name, u.code
  `,
    )
    .all(period, ...(scoped ? [req.user.id] : []));

  // Alerty
  const overdue = db
    .prepare(
      `
    SELECT COUNT(*) AS c, COALESCE(SUM(${balanceExpr('pm')}), 0) AS amount
    FROM payments pm
    LEFT JOIN units u ON u.id = pm.unit_id
    LEFT JOIN properties pr ON pr.id = u.property_id
    WHERE ${overdueExpr('pm')}
      ${scoped ? 'AND pm.owner_user_id = ?' : ''}
  `,
    )
    .get(...(scoped ? [req.user.id] : []));
  const activeContracts = db
    .prepare(
      `
    SELECT c.* FROM contracts c
    WHERE c.status='active'
      ${scoped ? 'AND unit_id IN (SELECT u.id FROM units u JOIN properties p ON p.id = u.property_id WHERE p.owner_user_id = ?)' : ''}
  `,
    )
    .all(...scopeParams);
  const endingContracts = contractsEndingWithinDays(db, activeContracts, 30).length;
  const openTasks = db
    .prepare(
      `
    SELECT COUNT(*) AS c
    FROM tasks t
    LEFT JOIN properties p ON p.id = t.property_id
    LEFT JOIN units u ON u.id = t.unit_id
    LEFT JOIN properties up ON up.id = u.property_id
    WHERE t.status='open'
      ${scoped ? 'AND t.owner_user_id = ?' : ''}
  `,
    )
    .get(...(scoped ? [req.user.id] : [])).c;

  res.json({
    period: summary.period,
    period_label: summary.period_label,
    settlement: summary.settlement,
    revenue: summary.revenue,
    expenses: summary.expenses,
    tax: summary.tax,
    net_for_owner: summary.net_for_owner,
    occupancy,
    units: occUnits,
    current_payments: currentPayments.map(decoratePayment),
    cash_flow: summary.cash_flow,
    closure: summary.closure,
    correction_preview: summary.correction_preview,
    alerts: {
      overdue_count: overdue.c,
      overdue_amount: overdue.amount,
      ending_contracts: endingContracts,
      open_tasks: openTasks,
    },
    chart_12m: summary.chart_12m,
  });
});

module.exports = router;
