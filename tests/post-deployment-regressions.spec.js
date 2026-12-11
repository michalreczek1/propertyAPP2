'use strict';
const { test, expect } = require('@playwright/test');
const { randomUUID } = require('crypto');
const { purgeTestPayment } = require('./helpers/payment-cleanup');
async function fixture(request) {
  const name = 'Kontrola wpłat ' + Date.now();
  const property = await (await request.post('/api/properties', { data: { name } })).json();
  const unit = await (
    await request.post('/api/units', {
      data: { property_id: property.id, name: 'Pokój kontroli', code: 'REV' },
    })
  ).json();
  const tenant = await (await request.post('/api/tenants', { data: { name } })).json();
  const payment = await (
    await request.post('/api/payments', {
      data: {
        period: '2025-11',
        tenant_id: tenant.id,
        unit_id: unit.id,
        rent_amount: 1000,
        due_date: '2025-11-10',
      },
    })
  ).json();
  return {
    name,
    payment,
    unit,
    tenant,
    property,
    async read() {
      return (await request.get('/api/payments/' + payment.id)).json();
    },
    async receipt(amount, date) {
      const response = await request.post('/api/payments/' + payment.id + '/receipts', {
        data: { amount, received_on: date, request_key: randomUUID() },
      });
      expect(response.ok()).toBeTruthy();
      return response.json();
    },
    async cleanup() {
      purgeTestPayment(payment.id);
      await request.delete('/api/tenants/' + tenant.id);
      await request.delete('/api/units/' + unit.id);
      await request.delete('/api/properties/' + property.id);
    },
  };
}
test('editing a note retains an automatic late fee after booking a receipt', async ({ request }) => {
  const f = await fixture(request);
  try {
    expect((await f.receipt(1000, '2025-11-20')).late_fee_amount).toBe(50);
    const updated = await request.put('/api/payments/' + f.payment.id, {
      data: { notes: 'Notatka kontrolna' },
    });
    expect(updated.ok()).toBeTruthy();
    expect((await updated.json()).late_fee_amount).toBe(50);
    expect(await f.read()).toMatchObject({ total_paid: 1000, rent_amount: 1000, notes: 'Notatka kontrolna' });
    const url = '/api/tenants/' + f.tenant.id;
    expect((await request.put(url, { data: { status: 'inactive' } })).ok()).toBeTruthy();
    expect((await request.put(url, { data: { notes: 'Historia' } })).ok()).toBeTruthy();
    expect(await (await request.get(url)).json()).toMatchObject({ status: 'inactive', notes: 'Historia' });
  } finally {
    await f.cleanup();
  }
});
test('a backdated receipt preserves its actual cash date and the last receipt shown on the charge', async ({
  request,
}) => {
  const f = await fixture(request);
  try {
    await f.receipt(400, '2025-12-02');
    await f.receipt(100, '2025-11-05');
    expect((await f.read()).paid_date).toBe('2025-12-02');
    const entries = await (await request.get('/api/payments/' + f.payment.id + '/entries')).json();
    expect(entries.map((e) => [e.amount, e.received_on])).toEqual([
      [400, '2025-12-02'],
      [100, '2025-11-05'],
    ]);
    expect((await f.read()).late_fee_amount).toBe(50);
  } finally {
    await f.cleanup();
  }
});
test('undoing a bank allocation reverses its original cash month and keeps a later manual receipt', async ({
  request,
}) => {
  const f = await fixture(request);
  try {
    const imported = await (
      await request.post('/api/banking/import', {
        multipart: {
          bank_name: 'Kontrola',
          file: {
            name: 'review.csv',
            mimeType: 'text/csv',
            buffer: Buffer.from('Data;Kwota;Tytuł;Kontrahent\n2025-11-20;400,00;Czynsz REV;' + f.name),
          },
        },
      })
    ).json();
    expect(imported.imported).toBe(1);
    const bank = await (await request.get('/api/banking')).json();
    const transaction = bank.transactions.find((t) => t.counterparty === f.name);
    expect(transaction).toBeTruthy();
    expect(
      (
        await request.post('/api/banking/' + transaction.id + '/match', {
          data: { payment_id: f.payment.id },
        })
      ).ok(),
    ).toBeTruthy();
    await f.receipt(100, '2025-12-02');
    expect((await request.post('/api/banking/' + transaction.id + '/undo')).ok()).toBeTruthy();
    const payment = await f.read();
    expect(payment.total_paid).toBe(100);
    expect(payment.paid_date).toBe('2025-12-02');
    const entries = await (await request.get('/api/payments/' + f.payment.id + '/entries')).json();
    expect(entries.filter((e) => e.received_on.startsWith('2025-11')).reduce((n, e) => n + e.amount, 0)).toBe(
      0,
    );
    expect(entries.filter((e) => e.received_on.startsWith('2025-12')).reduce((n, e) => n + e.amount, 0)).toBe(
      100,
    );
  } finally {
    await f.cleanup();
  }
});

test('overpayments cannot cover another tenant’s outstanding charge, and cash uses receipt dates', async ({
  request,
}) => {
  const a = await fixture(request),
    b = await fixture(request);
  try {
    const period = '2025-11';
    const get = async (path) => (await request.get('/api/' + path)).json();
    await a.receipt(1020, '2025-11-10');
    await b.receipt(980, '2025-12-01');
    const dashboard = await get('dashboard?period=' + period);
    const report = await get('reports?period=' + period);
    expect(dashboard.settlement).toEqual({ outstanding: 20, surplus: 20, collected: 1980 });
    expect(report.settlement).toEqual(dashboard.settlement);
    expect(dashboard.revenue.gross).toBe(2000);
    expect(report.cash_flow.received).toBe(1020);
    const owner = await get('reports/owner-statement?from=' + period + '&to=' + period);
    expect(owner.totals).toMatchObject({
      collection_rate: 99,
      collected: 1980,
      outstanding: 20,
      surplus: 20,
    });
    expect(owner.properties.find((p) => p.property_id === b.property.id).collection_rate).toBe(98);
    expect(owner.properties.find((p) => p.property_id === a.property.id).collection_rate).toBe(100);
    expect((await request.post('/api/payments/approve-month', { data: { period } })).ok()).toBeTruthy();
    await b.receipt(20, '2025-11-29');
    const closed = await get('reports?period=' + period);
    expect(closed.closure.has_changes).toBeTruthy();
    expect(closed.settlement).toEqual(report.settlement);
    const csv = await request.get('/api/export/receipts.csv?period=' + period + '&version=1');
    expect(csv.ok()).toBeTruthy();
    expect(await csv.text()).not.toContain('2025-11-29');
    const next = await get('dashboard?period=2025-12');
    expect(next.chart_12m.find((row) => row.period === period).revenue).toBe(2000);
  } finally {
    await a.cleanup();
    await b.cleanup();
  }
});
