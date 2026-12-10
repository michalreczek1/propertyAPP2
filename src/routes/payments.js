'use strict';
const router = require('express').Router();
const { z } = require('zod');
const db = require('../db');
const { validate } = require('../middleware/validate');
const { dueDate, currentPeriod, isValidPeriod } = require('../utils/period');
const { assertRefs, canAccessPayment, ownerId } = require('../utils/scope');
const { assertUnitOpen } = require('../utils/rental-lifecycle');
const { monthlyFinanceSummary } = require('../services/finance-summary');
const { getVersion, saveVersion } = require('../services/report-versions');
const { generateMonthlyCharges } = require('../services/monthly-charges');

const { statusExpr, decoratePayment } = require('../utils/payment-balance');

const LATE_FEE_AMOUNT = 50;

const PaymentSchema = z.object({
  period: z.string().refine(isValidPeriod, 'invalid_period'),
  tenant_id: z.coerce.number().int().positive().nullable().optional(),
  unit_id: z.coerce.number().int().positive().nullable().optional(),
  due_day: z.coerce.number().int().min(1).max(31).nullable().optional(),
  due_date: z.string().nullable().optional(),
  paid_date: z.string().nullable().optional(),
  rent_amount: z.coerce.number().min(0).default(0),
  media_amount: z.coerce.number().min(0).default(0),
  other_amount: z.coerce.number().min(0).default(0),
  late_fee_amount: z.coerce.number().min(0).optional(),
  late_fee_paid: z.coerce.number().min(0).optional(),
  late_fee_manual: z.coerce.number().int().min(0).max(1).optional(),
  late_fee_resolution: z.enum(['unpaid', 'paid', 'partial', 'deposit', 'waived']).optional(),
  total_paid: z.coerce.number().min(0).default(0),
  status: z.enum(['paid', 'pending', 'overdue', 'partial']).default('pending'),
  notes: z.string().nullable().optional(),
  source: z.string().default('manual'),
});

const LateFeeSettlementSchema = z.object({
  action: z.enum(['unpaid', 'paid', 'partial', 'deposit', 'waived']),
  amount: z.coerce.number().min(0).optional(),
  note: z.string().nullable().optional(),
});

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function isLatePayment(row) {
  return row && row.paid_date && row.due_date && new Date(row.paid_date) > new Date(row.due_date);
}

function lateFeePaid(row, amount) {
  return Math.min(num(amount), Math.max(0, num(row.late_fee_paid)));
}

function normalizeLateFee(row, previous = null, explicitAmount = false) {
  const manual = explicitAmount ? 1 : num(row.late_fee_manual ?? previous?.late_fee_manual);
  const status = row.status || previous?.status || 'pending';
  const shouldCharge = ['paid', 'partial'].includes(status) && isLatePayment(row);
  const amount = manual
    ? num(row.late_fee_amount ?? previous?.late_fee_amount)
    : shouldCharge
      ? LATE_FEE_AMOUNT
      : 0;
  return {
    late_fee_amount: amount,
    late_fee_paid: lateFeePaid(row, amount),
    late_fee_manual: manual,
  };
}

function hasManualLateFeeOnCreate(body) {
  return body.late_fee_amount !== undefined && body.late_fee_amount !== null && body.late_fee_amount !== '';
}

function hasManualLateFeeChange(body, previous) {
  if (body.late_fee_amount === undefined || body.late_fee_amount === null || body.late_fee_amount === '')
    return false;
  return (
    num(previous && previous.late_fee_manual) === 1 ||
    num(body.late_fee_amount) !== num(previous && previous.late_fee_amount)
  );
}

function paymentJoinSql(where = '') {
  return `
    SELECT p.*,
      (p.rent_amount + p.media_amount + p.other_amount) AS expected_total,
      (p.rent_amount + p.media_amount + p.other_amount + COALESCE(p.late_fee_amount, 0)) AS expected_with_late_fee,
      MAX(COALESCE(p.late_fee_amount, 0) - COALESCE(p.late_fee_paid, 0), 0) AS late_fee_balance,
      COALESCE(p.tenant_name_snapshot, t.name) AS tenant_name, t.avatar_color,
      u.name AS unit_name, u.code AS unit_code,
      pr.name AS property_name, pr.district
    FROM payments p
    LEFT JOIN tenants t ON t.id = p.tenant_id
    LEFT JOIN units u ON u.id = p.unit_id
    LEFT JOIN properties pr ON pr.id = u.property_id
    ${where}
  `;
}

router.get('/', (req, res) => {
  for (const key of ['period', 'from_period', 'to_period']) {
    if (req.query[key] && !isValidPeriod(req.query[key]))
      return res.status(400).json({ error: 'invalid_period' });
  }
  const where = [];
  const params = [];
  if (req.query.period) {
    where.push('p.period = ?');
    params.push(req.query.period);
  }
  if (req.query.from_period) {
    where.push('p.period >= ?');
    params.push(req.query.from_period);
  }
  if (req.query.to_period) {
    where.push('p.period <= ?');
    params.push(req.query.to_period);
  }
  if (req.query.status) {
    where.push(`${statusExpr('p')} = ?`);
    params.push(req.query.status);
  }
  if (req.query.tenant_id) {
    where.push('p.tenant_id = ?');
    params.push(req.query.tenant_id);
  }
  if (req.query.unit_id) {
    where.push('p.unit_id = ?');
    params.push(req.query.unit_id);
  }
  if (req.query.property_id) {
    where.push('pr.id = ?');
    params.push(req.query.property_id);
  }
  if (req.query.q) {
    where.push('(LOWER(t.name) LIKE ? OR LOWER(u.name) LIKE ? OR LOWER(pr.name) LIKE ?)');
    const q = '%' + String(req.query.q).toLowerCase() + '%';
    params.push(q, q, q);
  }
  if (req.user && req.user.id && req.user.role !== 'admin') {
    where.push('p.owner_user_id = ?');
    params.push(req.user.id);
  }
  const sql =
    paymentJoinSql(where.length ? 'WHERE ' + where.join(' AND ') : '') + ' ORDER BY p.period DESC, p.unit_id';
  res.json(
    db
      .prepare(sql)
      .all(...params)
      .map(decoratePayment),
  );
});

router.get('/periods', (req, res) => {
  const scoped = req.user && req.user.id && req.user.role !== 'admin';
  const rows = db
    .prepare(
      `
    SELECT period, COUNT(*) AS payments_count,
           SUM(p.total_paid) AS total,
           SUM(CASE WHEN ${statusExpr('p')}='paid' THEN 1 ELSE 0 END) AS paid_count
    FROM payments p
    LEFT JOIN units u ON u.id = p.unit_id
    LEFT JOIN properties pr ON pr.id = u.property_id
    LEFT JOIN tenants t ON t.id = p.tenant_id
    ${scoped ? 'WHERE p.owner_user_id = ?' : ''}
    GROUP BY period
    ORDER BY period DESC
  `,
    )
    .all(...(scoped ? [req.user.id] : []));
  res.json(rows);
});

router.get('/:id', (req, res) => {
  if (!canAccessPayment(db, req, req.params.id)) return res.status(404).json({ error: 'not_found' });
  const r = db.prepare(paymentJoinSql('WHERE p.id = ?')).get(req.params.id);
  if (!r) return res.status(404).json({ error: 'not_found' });
  res.json(decoratePayment(r));
});

router.post('/', validate(PaymentSchema), (req, res) => {
  const b = req.body;
  if (!assertRefs(db, req, { tenant_id: b.tenant_id, unit_id: b.unit_id }))
    return res.status(404).json({ error: 'related_not_found' });
  if (b.unit_id) {
    try {
      assertUnitOpen(db, b.unit_id);
    } catch (error) {
      return res.status(error.status).json({ error: error.message });
    }
  }
  if (!b.due_date && b.due_day) b.due_date = dueDate(b.period, b.due_day);
  Object.assign(b, normalizeLateFee(b, null, hasManualLateFeeOnCreate(req.body)));
  const r = db
    .prepare(
      `
    INSERT INTO payments (owner_user_id,period,tenant_id,unit_id,due_day,due_date,paid_date,rent_amount,media_amount,other_amount,late_fee_amount,late_fee_paid,late_fee_manual,late_fee_resolution,total_paid,status,notes,source)
    VALUES (@owner_user_id,@period,@tenant_id,@unit_id,@due_day,@due_date,@paid_date,@rent_amount,@media_amount,@other_amount,@late_fee_amount,@late_fee_paid,@late_fee_manual,@late_fee_resolution,@total_paid,@status,@notes,@source)
  `,
    )
    .run({
      ...b,
      owner_user_id: ownerId(req),
      tenant_id: b.tenant_id || null,
      unit_id: b.unit_id || null,
      due_day: b.due_day || null,
      due_date: b.due_date || null,
      paid_date: b.paid_date || null,
      late_fee_resolution: b.late_fee_resolution || (b.late_fee_paid > 0 ? 'partial' : 'unpaid'),
      notes: b.notes || null,
    });
  res.status(201).json(decoratePayment(db.prepare(paymentJoinSql('WHERE p.id = ?')).get(r.lastInsertRowid)));
});

router.put('/:id', validate(PaymentSchema.partial()), (req, res) => {
  if (!canAccessPayment(db, req, req.params.id)) return res.status(404).json({ error: 'not_found' });
  if (!assertRefs(db, req, { tenant_id: req.body.tenant_id, unit_id: req.body.unit_id }))
    return res.status(404).json({ error: 'related_not_found' });
  const cur = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
  if (!cur) return res.status(404).json({ error: 'not_found' });
  if (
    ['total_paid', 'paid_date'].some(
      (key) => req.body[key] !== undefined && (req.body[key] || null) !== (cur[key] || null),
    )
  ) {
    return res.status(409).json({ error: 'Użyj akcji Zaksięguj wpłatę. Historia wpłat jest zachowywana.' });
  }
  if (
    ['tenant_id', 'unit_id', 'period'].some(
      (key) => req.body[key] !== undefined && req.body[key] !== cur[key],
    )
  ) {
    return res
      .status(409)
      .json({ error: 'Nie można zmieniać przypisania historycznej należności. Utwórz nową pozycję.' });
  }
  const next = { ...cur, ...req.body };
  if (req.body.due_date === undefined && (req.body.due_day !== undefined || req.body.period !== undefined)) {
    next.due_date = next.due_day ? dueDate(next.period, next.due_day) : null;
  }
  Object.assign(next, normalizeLateFee(next, cur, hasManualLateFeeChange(req.body, cur)));
  const patch = {
    ...req.body,
    status: decoratePayment(next).status,
    due_date: next.due_date,
    late_fee_amount: next.late_fee_amount,
    late_fee_paid: next.late_fee_paid,
    late_fee_manual: next.late_fee_manual,
  };
  const fields = [
    'period',
    'tenant_id',
    'unit_id',
    'due_day',
    'due_date',
    'paid_date',
    'rent_amount',
    'media_amount',
    'other_amount',
    'late_fee_amount',
    'late_fee_paid',
    'late_fee_manual',
    'late_fee_resolution',
    'total_paid',
    'status',
    'notes',
    'source',
  ].filter((f) => patch[f] !== undefined);
  if (!fields.length) return res.status(400).json({ error: 'no_fields' });
  const sql = `UPDATE payments SET ${fields.map((f) => `${f}=?`).join(',')} WHERE id = ?`;
  const r = db.prepare(sql).run(...fields.map((f) => (patch[f] === '' ? null : patch[f])), req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'not_found' });
  res.json(decoratePayment(db.prepare(paymentJoinSql('WHERE p.id = ?')).get(req.params.id)));
});

router.put('/:id/late-fee', validate(LateFeeSettlementSchema), (req, res) => {
  if (!canAccessPayment(db, req, req.params.id)) return res.status(404).json({ error: 'not_found' });
  const cur = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
  if (!cur) return res.status(404).json({ error: 'not_found' });
  const fee = num(cur.late_fee_amount);
  if (!fee) return res.status(400).json({ error: 'no_late_fee' });

  const action = req.body.action;
  const rawAmount = req.body.amount == null ? fee : num(req.body.amount);
  let paid = 0;
  let resolution = action;
  if (action === 'paid' || action === 'deposit' || action === 'waived') {
    paid = fee;
  } else if (action === 'partial') {
    paid = Math.min(fee, rawAmount);
    resolution = paid >= fee ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
  }
  const note = String(req.body.note || '').trim();
  const noteSuffix = note ? `\n[kara ${cur.period}] ${note}` : '';
  const notes = noteSuffix ? `${cur.notes || ''}${noteSuffix}`.trim() : cur.notes;

  db.prepare(
    `
    UPDATE payments
    SET late_fee_paid = ?,
        late_fee_resolution = ?,
        late_fee_manual = 1,
        notes = ?
    WHERE id = ?
  `,
  ).run(paid, resolution, notes || null, req.params.id);

  res.json(decoratePayment(db.prepare(paymentJoinSql('WHERE p.id = ?')).get(req.params.id)));
});

const ReceiptSchema = z.object({
  amount: z.coerce
    .number()
    .positive()
    .max(100000000)
    .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001),
  received_on: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((v) => {
      const d = new Date(v + 'T00:00:00Z');
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
    }),
  request_key: z.string().uuid(),
});
router.get('/:id/entries', (req, res) => {
  if (!canAccessPayment(db, req, req.params.id)) return res.status(404).json({ error: 'not_found' });
  res.json(db.prepare('SELECT * FROM payment_entries WHERE payment_id = ? ORDER BY id').all(req.params.id));
});
router.post('/:id/receipts', validate(ReceiptSchema), (req, res) => {
  if (!canAccessPayment(db, req, req.params.id)) return res.status(404).json({ error: 'not_found' });
  const b = req.body;
  const duplicate = db
    .prepare('SELECT * FROM payment_receipt_requests WHERE request_key = ?')
    .get(b.request_key);
  if (duplicate) {
    if (
      duplicate.payment_id !== Number(req.params.id) ||
      duplicate.amount !== b.amount ||
      duplicate.received_on !== b.received_on
    )
      return res.status(409).json({ error: 'request_key_conflict' });
    return res.json(decoratePayment(db.prepare(paymentJoinSql('WHERE p.id = ?')).get(req.params.id)));
  }
  db.transaction(() => {
    const cur = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
    const next = {
      ...cur,
      total_paid: Math.round((cur.total_paid + b.amount) * 100) / 100,
      paid_date: b.received_on,
      status: 'partial',
    };
    Object.assign(next, normalizeLateFee(next, cur));
    db.prepare('UPDATE payments SET total_paid = ?, paid_date = ?, late_fee_amount = ? WHERE id = ?').run(
      next.total_paid,
      b.received_on,
      next.late_fee_amount,
      cur.id,
    );
    db.prepare(
      'INSERT INTO payment_receipt_requests(request_key, payment_id, amount, received_on) VALUES (?, ?, ?, ?)',
    ).run(b.request_key, cur.id, b.amount, b.received_on);
  })();
  res.status(201).json(decoratePayment(db.prepare(paymentJoinSql('WHERE p.id = ?')).get(req.params.id)));
});
for (const action of ['mark-paid', 'toggle-paid']) {
  router.put('/:id/' + action, (req, res) =>
    res.status(409).json({ error: 'Użyj akcji Zaksięguj wpłatę z kwotą i datą.' }),
  );
}
router.post('/approve-month', (req, res) => {
  const period = req.body && req.body.period;
  if (!isValidPeriod(period)) return res.status(400).json({ error: 'invalid_period' });
  const scoped = req.user && req.user.id && req.user.role !== 'admin';
  const result = db.transaction(() => {
    const existing = getVersion(db, period, req);
    if (existing) return { updated: 0, version: existing.version };
    const snapshot = monthlyFinanceSummary(db, period, req, { live: true });
    const saved = saveVersion(db, period, req, snapshot, 'Zamknięcie miesiąca');
    const r = db
      .prepare(
        `UPDATE payments SET closed_at = CURRENT_TIMESTAMP WHERE period = ? AND closed_at IS NULL ${scoped ? 'AND owner_user_id = ?' : ''}`,
      )
      .run(period, ...(scoped ? [req.user.id] : []));
    return { updated: r.changes, version: saved.version };
  })();
  res.json({ period, ...result });
});

router.delete('/:id', (req, res) => {
  if (!canAccessPayment(db, req, req.params.id)) return res.status(404).json({ error: 'not_found' });
  if (db.prepare('SELECT 1 FROM payment_entries WHERE payment_id = ?').get(req.params.id))
    return res.status(409).json({ error: 'Należność ma historię wpłat i nie może zostać usunięta.' });
  const r = db.prepare('DELETE FROM payments WHERE id = ?').run(req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

router.post(['/generate-month', '/preview-month'], (req, res) => {
  const preview = req.path === '/preview-month';
  const period = (req.body && req.body.period) || currentPeriod();
  if (!isValidPeriod(period)) return res.status(400).json({ error: 'invalid_period' });
  const fallbackDueDay = Number(req.body && req.body.default_due_day) || 10;
  if (fallbackDueDay < 1 || fallbackDueDay > 31) return res.status(400).json({ error: 'invalid_due_day' });
  res.json(generateMonthlyCharges(db, req, period, fallbackDueDay, preview));
});

module.exports = router;
