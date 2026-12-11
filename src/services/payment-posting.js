'use strict';
// The ledger keeps each real cash date; paid_date is only the latest remaining receipt on the charge.
function postPaymentAmount(db, payment, amount, receivedOn) {
  if (!db.inTransaction) throw new Error('payment_posting_requires_transaction');
  const total = Math.round((Number(payment.total_paid || 0) + amount) * 100) / 100;
  if (total < 0) throw Object.assign(new Error('reversal_exceeds_balance'), { status: 409 });
  db.prepare('UPDATE payments SET total_paid=?,paid_date=? WHERE id=?').run(total, receivedOn, payment.id);
  const latest =
    total > 0
      ? db
          .prepare(
            `SELECT received_on FROM payment_entries WHERE payment_id=? AND received_on IS NOT NULL
    GROUP BY received_on HAVING ROUND(SUM(amount),2)>0 ORDER BY received_on DESC LIMIT 1`,
          )
          .get(payment.id)
      : null;
  const expected =
    Number(payment.rent_amount || 0) + Number(payment.media_amount || 0) + Number(payment.other_amount || 0);
  db.prepare('UPDATE payments SET paid_date=?,status=? WHERE id=?').run(
    latest?.received_on || null,
    total >= expected ? 'paid' : total > 0 ? 'partial' : 'pending',
    payment.id,
  );
  return db.prepare('SELECT * FROM payments WHERE id=?').get(payment.id);
}
module.exports = { postPaymentAmount };
