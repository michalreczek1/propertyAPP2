'use strict';
const { test, expect } = require('@playwright/test');
const { purgeTestPayment } = require('./helpers/payment-cleanup');
const path = require('path');
const Database = require('better-sqlite3');
for (const width of [1440, 390]) {
  test(`expired document keeps tenancy, partial receipts and closed month until manager ends it at ${width}px`, async ({
    request,
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    const now = new Date(),
      date = now.toISOString().slice(0, 10),
      period = date.slice(0, 7);
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 7);
    const name = 'Jan Kontynuowany ' + width;
    const property = await (
      await request.post('/api/properties', { data: { name: 'Kontrola ' + width + ' ' + Date.now() } })
    ).json();
    const unit = await (
      await request.post('/api/units', {
        data: {
          property_id: property.id,
          name: 'Pokój kontynuowanego najmu',
          code: 'CONT',
          status: 'vacant',
        },
      })
    ).json();
    const tenant = await (await request.post('/api/tenants', { data: { name } })).json();
    let contract, payment;
    try {
      const created = await request.post('/api/contracts', {
        data: {
          tenant_id: tenant.id,
          unit_id: unit.id,
          start_date: '2020-01-01',
          end_date: '2021-01-31',
          rent: 1000,
          media_advance: 200,
          status: 'active',
        },
      });
      expect(created.ok()).toBeTruthy();
      contract = await created.json();
      payment = await (
        await request.post('/api/payments', {
          data: {
            tenant_id: tenant.id,
            unit_id: unit.id,
            period,
            due_date: period + '-28',
            rent_amount: 1000,
            media_amount: 200,
            total_paid: 400,
            paid_date: period + '-01',
          },
        })
      ).json();
      const before = await (await request.get('/api/payments/' + payment.id)).json();
      const entries = await (await request.get('/api/payments/' + payment.id + '/entries')).json();
      const closed = await request.post('/api/payments/approve-month', { data: { period } });
      expect(closed.ok()).toBeTruthy();
      for (let repeat = 0; repeat < 3; repeat++)
        for (const endpoint of [
          '/api/dashboard?period=' + period,
          '/api/tenants',
          '/api/units',
          '/api/contracts',
          '/api/payments?period=' + period,
          '/api/reports?period=' + period,
        ])
          expect((await request.get(endpoint)).ok()).toBeTruthy();
      const current = await (await request.get('/api/contracts/' + contract.id)).json();
      expect(current.lifecycle_status).toBe('active');
      expect(current.continued_indefinitely).toBe(true);
      expect(current.end_date).toBe('2021-01-31');
      expect(current.tenancy_end_date).toBeNull();
      let tenantNow = await (await request.get('/api/tenants/' + tenant.id)).json();
      expect(tenantNow.current_unit_id).toBe(unit.id);
      const preview = await (
        await request.post('/api/payments/preview-month', { data: { period: next } })
      ).json();
      expect(preview.items.find((i) => i.contract_id === contract.id).rent_amount).toBe(1000);
      expect(preview.items.find((i) => i.contract_id === contract.id).media_amount).toBe(200);
      const after = await (await request.get('/api/payments/' + payment.id)).json();
      for (const field of ['total_paid', 'paid_date', 'rent_amount', 'media_amount', 'tenant_id', 'unit_id'])
        expect(after[field]).toEqual(before[field]);
      expect(await (await request.get('/api/payments/' + payment.id + '/entries')).json()).toEqual(entries);
      await page.goto('/#dashboard');
      await expect(page.locator('#dashboard-revenue')).toContainText('należności');
      await expect(page.getByText('Wpłaty na media', { exact: true })).toHaveCount(1);
      await page.goto('/#najemcy');
      await page.locator('#ten-q').fill(name);
      await expect(page.locator('.tenant-row:not(.tenant-row-head)').filter({ hasText: name })).toContainText(
        'Na czas nieokreślony',
      );
      await page.screenshot({
        path: testInfo.outputPath('continued-tenant-' + width + '.png'),
        fullPage: true,
      });
      await page.goto('/#umowy');
      await expect(page.locator('tbody tr').filter({ hasText: name })).toContainText('Na czas nieokreślony');
      await page.screenshot({
        path: testInfo.outputPath('continued-contract-' + width + '.png'),
        fullPage: true,
      });
      // Reproduce the production regression in the isolated test DB, then verify safe reconciliation.
      const db = new Database(path.resolve(__dirname, '../test-results/playwright-runtime/property.db'));
      db.prepare('UPDATE tenants SET current_unit_id=NULL WHERE id=?').run(tenant.id);
      db.prepare("UPDATE units SET status='vacant' WHERE id=?").run(unit.id);
      db.close();
      tenantNow = await (await request.get('/api/tenants/' + tenant.id)).json();
      expect(tenantNow.current_unit_id).toBe(unit.id);
      expect((await (await request.get('/api/payments/' + payment.id)).json()).total_paid).toBe(400);
      const ended = await request.post('/api/contracts/' + contract.id + '/end', {
        data: { end_date: date, set_tenant_inactive: true },
      });
      expect(ended.ok()).toBeTruthy();
      const history = await (await request.get('/api/contracts/' + contract.id)).json();
      expect(history.end_date).toBe('2021-01-31');
      expect(history.current_terms.end_date).toBe('2021-01-31');
      expect(history.tenancy_end_date).toBe(date);
      for (let repeat = 0; repeat < 3; repeat++) {
        tenantNow = await (await request.get('/api/tenants/' + tenant.id)).json();
        expect(tenantNow.current_unit_id).toBeNull();
        expect(tenantNow.status).toBe('inactive');
        expect((await (await request.get('/api/units/' + unit.id)).json()).status).toBe('vacant');
      }
      const afterEnd = await (
        await request.post('/api/payments/preview-month', { data: { period: next } })
      ).json();
      expect(afterEnd.items.some((i) => i.contract_id === contract.id)).toBeFalsy();
      expect(await (await request.get('/api/payments/' + payment.id + '/entries')).json()).toEqual(entries);
    } finally {
      if (payment?.id) purgeTestPayment(payment.id);
      if (contract?.id) await request.delete('/api/contracts/' + contract.id);
      await request.delete('/api/tenants/' + tenant.id);
      await request.delete('/api/units/' + unit.id);
      await request.delete('/api/properties/' + property.id);
    }
  });
}
