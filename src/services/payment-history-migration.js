'use strict';

module.exports = function migratePaymentHistory(db) {
  db.exec(`
    ALTER TABLE payments ADD COLUMN contract_id INTEGER;
    ALTER TABLE payments ADD COLUMN tenant_name_snapshot TEXT;
    ALTER TABLE payments ADD COLUMN closed_at TEXT;
    CREATE TABLE payment_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
      amount REAL NOT NULL,
      received_on TEXT,
      source TEXT NOT NULL,
      request_key TEXT UNIQUE,
      note TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX idx_payment_entries_date ON payment_entries(received_on);
    UPDATE payments SET tenant_name_snapshot = (SELECT name FROM tenants WHERE id = payments.tenant_id);
    UPDATE payments SET contract_id = (
      SELECT c.id FROM contracts c WHERE c.tenant_id = payments.tenant_id AND c.unit_id = payments.unit_id
        AND (c.start_date IS NULL OR c.start_date <= payments.period || '-31')
        AND (c.end_date IS NULL OR c.end_date >= payments.period || '-01')
        AND (SELECT COUNT(*) FROM contracts x WHERE x.tenant_id = payments.tenant_id AND x.unit_id = payments.unit_id
          AND (x.start_date IS NULL OR x.start_date <= payments.period || '-31')
          AND (x.end_date IS NULL OR x.end_date >= payments.period || '-01')) = 1
    );
    INSERT INTO payment_entries(payment_id, amount, received_on, source, note)
      SELECT id, total_paid, paid_date, 'legacy', 'Saldo zastane; brak daty pozostaje nieznany'
      FROM payments WHERE COALESCE(total_paid, 0) != 0;
    CREATE TRIGGER payment_snapshot AFTER INSERT ON payments BEGIN
      UPDATE payments SET tenant_name_snapshot = (SELECT name FROM tenants WHERE id = NEW.tenant_id)
        WHERE id = NEW.id;
    END;
    CREATE TRIGGER payment_initial_entry AFTER INSERT ON payments WHEN COALESCE(NEW.total_paid, 0) != 0 BEGIN
      INSERT INTO payment_entries(payment_id, amount, received_on, source)
        VALUES(NEW.id, NEW.total_paid, NEW.paid_date, 'initial');
    END;
    CREATE TRIGGER payment_change_entry AFTER UPDATE OF total_paid ON payments
      WHEN ROUND(COALESCE(NEW.total_paid, 0) - COALESCE(OLD.total_paid, 0), 2) != 0 BEGIN
      INSERT INTO payment_entries(payment_id, amount, received_on, source)
        VALUES(NEW.id, ROUND(NEW.total_paid - OLD.total_paid, 2), NEW.paid_date, 'adjustment');
    END;
    CREATE TRIGGER payment_entries_no_update BEFORE UPDATE ON payment_entries BEGIN
      SELECT RAISE(ABORT, 'payment_history_is_immutable');
    END;
    -- Only explicit whole-account erasure may remove financial history.
    CREATE TABLE payment_history_erasure_scope (payment_id INTEGER PRIMARY KEY);
    CREATE TRIGGER payment_entries_no_delete BEFORE DELETE ON payment_entries
      WHEN NOT EXISTS (SELECT 1 FROM payment_history_erasure_scope WHERE payment_id = OLD.payment_id) BEGIN
      SELECT RAISE(ABORT, 'payment_history_is_immutable');
    END;
    CREATE TABLE payment_receipt_requests (
      request_key TEXT PRIMARY KEY,
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
      amount REAL NOT NULL,
      received_on TEXT NOT NULL
    );
    DROP INDEX uniq_payments_period_unit_tenant;
    CREATE UNIQUE INDEX uniq_payments_period_contract ON payments(period, contract_id) WHERE contract_id IS NOT NULL;
    CREATE UNIQUE INDEX uniq_payments_period_unit_tenant ON payments(period, unit_id, tenant_id)
      WHERE unit_id IS NOT NULL AND tenant_id IS NOT NULL AND contract_id IS NULL;
  `);
};
