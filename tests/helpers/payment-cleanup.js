'use strict';
const path = require('path');
const Database = require('better-sqlite3');

// Test-only cleanup, never an application API. The Playwright launcher creates this isolated database.
function purgeTestPayment(id) {
  const file = path.resolve(__dirname, '../../test-results/playwright-runtime/property.db');
  const db = new Database(file, { fileMustExist: true });
  try {
    db.transaction(() => {
      for (const row of db.prepare('SELECT id, snapshot_json FROM report_versions').all()) {
        if (JSON.parse(row.snapshot_json).per_unit.some((p) => p.payment_id === id))
          db.prepare('DELETE FROM report_versions WHERE id = ?').run(row.id);
      }
      db.prepare('INSERT INTO payment_history_erasure_scope(payment_id) VALUES (?)').run(id);
      db.prepare('DELETE FROM bank_matches WHERE payment_id = ?').run(id);
      db.prepare('DELETE FROM payment_receipt_requests WHERE payment_id = ?').run(id);
      db.prepare('DELETE FROM payment_entries WHERE payment_id = ?').run(id);
      db.prepare('DELETE FROM payments WHERE id = ?').run(id);
      db.prepare('DELETE FROM payment_history_erasure_scope WHERE payment_id = ?').run(id);
    }).immediate();
  } finally {
    db.close();
  }
}
function purgeTestPropertyCosts(propertyId) {
  const file = path.resolve(__dirname, '../../test-results/playwright-runtime/property.db');
  const db = new Database(file, { fileMustExist: true });
  try {
    db.prepare('DELETE FROM recurring_costs WHERE property_id = ?').run(propertyId);
    db.prepare('DELETE FROM recurring_cost_month_status WHERE property_id = ?').run(propertyId);
  } finally {
    db.close();
  }
}
module.exports = { purgeTestPayment, purgeTestPropertyCosts };
