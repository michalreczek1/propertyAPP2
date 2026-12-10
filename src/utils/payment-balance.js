'use strict';
const { todayLocalISO } = require('./period');
function balanceExpr(a = 'p') {
  return `MAX(0, ROUND(COALESCE(${a}.rent_amount,0) + COALESCE(${a}.media_amount,0) + COALESCE(${a}.other_amount,0) - COALESCE(${a}.total_paid,0), 2))`;
}
function overdueExpr(a = 'p') {
  return `(${balanceExpr(a)} > 0 AND ${a}.due_date < '${todayLocalISO()}')`;
}
function statusExpr(a = 'p') {
  return `CASE WHEN ${balanceExpr(a)} = 0 THEN 'paid' WHEN ${overdueExpr(a)} THEN 'overdue' WHEN COALESCE(${a}.total_paid,0) > 0 THEN 'partial' ELSE 'pending' END`;
}
function decoratePayment(row) {
  if (row.payment_id === null) return { ...row, balance: 0, is_overdue: false, status: null };
  const expected =
    Number(row.rent_amount || 0) + Number(row.media_amount || 0) + Number(row.other_amount || 0);
  const balance = Math.max(0, Math.round((expected - Number(row.total_paid || 0)) * 100) / 100);
  const overdue = balance > 0 && !!row.due_date && row.due_date < todayLocalISO();
  return {
    ...row,
    balance,
    is_overdue: overdue,
    status: balance === 0 ? 'paid' : overdue ? 'overdue' : row.total_paid > 0 ? 'partial' : 'pending',
  };
}
module.exports = { balanceExpr, overdueExpr, statusExpr, decoratePayment };
