'use strict';
const { test, expect } = require('@playwright/test');
const { purgeTestPayment } = require('./helpers/payment-cleanup');

async function fixture(request, suffix) {
  const name = `__audit2_${suffix}_${Date.now()}`;
  const property = await (await request.post('/api/properties', { data: { name } })).json();
  const unit = await (
    await request.post('/api/units', {
      data: { property_id: property.id, name: 'Lokal audytu', code: 'A2', base_rent: 9999, status: 'vacant' },
    })
  ).json();
  const tenant = await (await request.post('/api/tenants', { data: { name } })).json();
  const contracts = [],
    documents = [];
  return {
    name,
    property,
    unit,
    tenant,
    contracts,
    documents,
    async contract(values = {}) {
      const response = await request.post('/api/contracts', {
        data: {
          tenant_id: tenant.id,
          unit_id: unit.id,
          start_date: '2026-01-01',
          rent: 1000,
          status: 'active',
          ...values,
        },
      });
      expect(response.ok()).toBeTruthy();
      const row = await response.json();
      contracts.push(row.id);
      return row;
    },
    async payment(values = {}) {
      const response = await request.post('/api/payments', {
        data: {
          tenant_id: tenant.id,
          unit_id: unit.id,
          period: '2026-10',
          rent_amount: 1000,
          total_paid: 1000,
          paid_date: '2026-10-10',
          ...values,
        },
      });
      expect(response.ok()).toBeTruthy();
      return response.json();
    },
    async cleanup() {
      const payments = await (await request.get('/api/payments?unit_id=' + unit.id)).json();
      for (const payment of payments) purgeTestPayment(payment.id);
      for (const id of documents) await request.delete('/api/documents/' + id);
      for (const id of contracts) await request.delete('/api/contracts/' + id);
      await request.delete('/api/tenants/' + tenant.id);
      await request.delete('/api/units/' + unit.id);
      await request.delete('/api/properties/' + property.id);
    },
  };
}

test('dates govern occupancy and all charge generation; uncontracted rows require a decision', async ({
  request,
  page,
}) => {
  const future = await fixture(request, 'future');
  const ended = await fixture(request, 'ended');
  const manual = await fixture(request, 'manual');
  try {
    const contract = await future.contract({ start_date: '2097-01-15', end_date: '2097-01-31', rent: 3100 });
    await ended.contract({ start_date: '2026-11-01', end_date: '2026-11-30', status: 'ended' });
    await request.put('/api/tenants/' + manual.tenant.id, { data: { current_unit_id: manual.unit.id } });
    const units = await (await request.get('/api/units')).json();
    expect(units.find((u) => u.id === future.unit.id).status).toBe('vacant');
    expect(units.find((u) => u.id === ended.unit.id).status).toBe('vacant');
    expect((await (await request.get('/api/contracts/' + contract.id)).json()).lifecycle_status).toBe(
      'planned',
    );
    const december = await (
      await request.post('/api/payments/generate-month', { data: { period: '2026-12' } })
    ).json();
    expect(december.created).toBe(0);
    expect(december.manual_decisions.some((row) => row.tenant_id === manual.tenant.id)).toBeTruthy();
    const january = await (
      await request.post('/api/payments/generate-month', { data: { period: '2097-01' } })
    ).json();
    expect(january.items.filter((p) => p.unit_id === future.unit.id)).toHaveLength(1);
    expect(january.items.find((p) => p.unit_id === future.unit.id).rent_amount).toBe(1700);
    const february = await (
      await request.post('/api/payments/generate-month', { data: { period: '2097-02' } })
    ).json();
    expect(february.items.find((p) => p.unit_id === future.unit.id).rent_amount).toBe(3100);
    expect(february.items.some((p) => p.unit_id === ended.unit.id)).toBeFalsy();
    for (const dates of [
      { start_date: '2097-01-15', end_date: '2097-01-14' },
      { start_date: '2097-02-30' },
    ]) {
      expect(
        (
          await request.post('/api/contracts', {
            data: { tenant_id: manual.tenant.id, unit_id: manual.unit.id, status: 'active', ...dates },
          })
        ).status(),
      ).toBe(400);
    }
    expect(
      (await request.put('/api/contracts/' + contract.id, { data: { end_date: '2097-01-14' } })).status(),
    ).toBe(400);
    expect(
      (
        await request.post('/api/contracts/' + contract.id + '/end', { data: { end_date: '2097-01-14' } })
      ).status(),
    ).toBe(400);
    const tenantCount = (await (await request.get('/api/tenants')).json()).length;
    expect(
      (
        await request.post('/api/contracts/turnover', {
          data: {
            unit_id: manual.unit.id,
            tenant_name: '__invalid_turnover',
            start_date: '2097-01-15',
            end_date: '2097-01-14',
          },
        })
      ).status(),
    ).toBe(400);
    expect((await (await request.get('/api/tenants')).json()).length).toBe(tenantCount);
    await page.goto('/#umowy');
    await expect(page.locator('tbody tr').filter({ hasText: future.name })).toContainText('Zaplanowana');
    await expect(page.locator('tbody tr').filter({ hasText: ended.name })).toContainText('Zakończona');
    await page.goto('/#platnosci');
    await page.getByRole('button', { name: 'Generuj należności', exact: true }).click();
    await expect(page.getByText(/do ręcznej decyzji \(nie zostaną naliczone\)/)).toBeVisible();
  } finally {
    await future.cleanup();
    await ended.cleanup();
    await manual.cleanup();
  }
});

for (const width of [1440, 390]) {
  test(`archive preserves the full portfolio, contracts and documents at ${width}px`, async ({
    request,
    page,
  }, testInfo) => {
    const first = await fixture(request, 'archive');
    const second = await fixture(request, 'portfolio');
    try {
      const contract = await first.contract();
      const payment = await first.payment({ rent_amount: 1200, total_paid: 1200 });
      await second.payment({ rent_amount: 1250, total_paid: 1250 });
      const document = await (
        await request.post('/api/contracts/' + contract.id + '/documents', {
          multipart: {
            name: 'Umowa historyczna',
            file: { name: 'umowa.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') },
          },
        })
      ).json();
      first.documents.push(document.id);
      expect((await request.delete('/api/properties/' + first.property.id)).status()).toBe(409);
      expect((await request.delete('/api/units/' + first.unit.id)).status()).toBe(409);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/#nieruchomosci');
      const card = page.locator('.gc').filter({ hasText: first.name }).first();
      await card.getByTitle('Archiwizuj', { exact: true }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Archiwizuj nieruchomość', exact: true })
        .click();
      await expect(card).toContainText('Archiwum');
      await expect(card.getByRole('button', { name: 'Dodaj najemcę', exact: true })).toHaveCount(0);
      await expect(card).toContainText('2026-10');
      await card.getByRole('button', { name: 'Dokumenty umowy', exact: true }).click();
      await expect(page.getByText('Umowa historyczna', { exact: true })).toBeVisible();
      await page.locator('#contract-doc-close').click();
      await expect(page.locator('#contract-doc-close')).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath('archived-property-' + width + '.png') });
      const report = await (await request.get('/api/reports?period=2026-10')).json();
      expect(report.totals.revenue).toBe(2450);
      expect(report.per_unit.reduce((sum, p) => sum + Number(p.total_paid || 0), 0)).toBe(2450);
      expect(report.per_unit.find((p) => p.payment_id === payment.id).unit_id).toBe(first.unit.id);
      expect((await request.get('/api/contracts/' + contract.id)).ok()).toBeTruthy();
      expect((await request.get('/api/documents/' + document.id + '/download')).ok()).toBeTruthy();
      const generated = await (
        await request.post('/api/payments/generate-month', { data: { period: '2097-01' } })
      ).json();
      expect(generated.items.some((row) => row.unit_id === first.unit.id)).toBeFalsy();
      expect(
        (
          await request.post('/api/contracts', {
            data: { unit_id: first.unit.id, tenant_id: first.tenant.id, status: 'active' },
          })
        ).status(),
      ).toBe(409);
      const dashboard = await (await request.get('/api/dashboard')).json();
      expect(dashboard.units.some((u) => u.id === first.unit.id)).toBeFalsy();
    } finally {
      await first.cleanup();
      await second.cleanup();
    }
  });

  test(`closed reports retain parameters and expose explicit versioned corrections at ${width}px`, async ({
    request,
    page,
  }, testInfo) => {
    const rental = await fixture(request, 'closed_report');
    const settings = await (await request.get('/api/settings')).json();
    try {
      await request.put('/api/settings', { data: { 'tax.rate': 8.5, 'tax.koscielna': 0 } });
      await rental.payment();
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/#raporty');
      await page.evaluate(async () => {
        State.period = '2026-10';
        await render();
      });
      await page.locator('[data-close-report]').click();
      await expect(page.getByText('Zamknięte rozliczenie · wersja 1')).toBeVisible();
      const before = await (await request.get('/api/reports?period=2026-10')).json();
      expect(before.totals.tax_total).toBe(85);
      await request.put('/api/settings', { data: { 'tax.rate': 20 } });
      const frozen = await (await request.get('/api/reports?period=2026-10')).json();
      expect(frozen.totals).toEqual(before.totals);
      expect(frozen.per_unit).toEqual(before.per_unit);
      expect(frozen.closure.has_changes).toBeTruthy();
      expect(frozen.correction_preview.totals.tax_total).toBe(200);
      expect((await (await request.get('/api/dashboard?period=2026-10')).json()).tax.podatek_suma).toBe(85);
      expect((await (await request.get('/api/reports/tax-yearly?year=2026')).json()).tax_paid.values[9]).toBe(
        85,
      );
      expect(
        (await request.post('/api/reports/2026-10/corrections', { data: { reason: '' } })).status(),
      ).toBe(400);
      await page.evaluate(async () => {
        await render();
      });
      await expect(page.getByText(/Zmiany oczekują na jawną korektę/)).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('pending-correction-' + width + '.png') });
      await page.locator('[data-report-correction]').click();
      await page.locator('#m-form [name="reason"]').fill('Świadoma korekta parametrów rozliczenia');
      await page.locator('#m-submit').click();
      await expect(page.getByText('Zamknięte rozliczenie · wersja 2')).toBeVisible();
      const corrected = await (await request.get('/api/reports?period=2026-10')).json();
      expect(corrected.totals.tax_total).toBe(200);
      expect(corrected.versions).toHaveLength(2);
      expect(corrected.closure.has_changes).toBeFalsy();
      const original = await (await request.get('/api/reports?period=2026-10&version=1')).json();
      expect(original.totals).toEqual(before.totals);
      expect((await request.get('/api/export/report.pdf?period=2026-10&version=1')).ok()).toBeTruthy();
      await page.getByText('Historia wersji rozliczenia', { exact: true }).click();
      await page.screenshot({ path: testInfo.outputPath('report-versions-' + width + '.png') });
    } finally {
      await rental.cleanup();
      await request.put('/api/settings', {
        data: { 'tax.rate': settings['tax.rate'] || 8.5, 'tax.koscielna': settings['tax.koscielna'] || 0 },
      });
    }
  });
}

test('contract edits, historical occupancy and future turnover keep separate document and tenancy dates', async ({
  request,
  page,
}, testInfo) => {
  const f = await fixture(request, 'dates');
  let successor;
  try {
    const c = await f.contract({ start_date: '2021-01-01', end_date: '2021-12-31', rent: 1200 });
    const getUnit = async (period) =>
      (await (await request.get('/api/dashboard' + (period ? '?period=' + period : ''))).json()).units.find(
        (u) => u.id === f.unit.id,
      );
    expect((await getUnit('2020-12')).tenant_id).toBeNull();
    expect((await getUnit()).monthly).toBe(1200);
    const url = '/api/contracts/' + c.id;
    expect(
      (await request.put(url, { data: { start_date: '2098-01-01', end_date: null } })).ok(),
    ).toBeTruthy();
    expect((await getUnit()).tenant_id).toBeNull();
    expect(
      (await request.put(url, { data: { start_date: '2021-01-01', end_date: '2021-12-31' } })).ok(),
    ).toBeTruthy();
    const data = {
      unit_id: f.unit.id,
      previous_contract_id: c.id,
      end_previous: true,
      tenant_name: 'Nowy najemca',
      start_date: '2098-01-01',
      rent: 1500,
      create_payment: true,
    };
    expect(
      (
        await request.post('/api/contracts/turnover', {
          data: { ...data, previous_end_date: data.start_date },
        })
      ).status(),
    ).toBe(409);
    const response = await request.post('/api/contracts/turnover', { data });
    expect(response.status()).toBe(201);
    const result = await response.json();
    successor = result.tenant.id;
    f.contracts.push(result.contract.id);
    expect(result.payment).toBeNull();
    expect((await getUnit()).tenant_id).toBe(f.tenant.id);
    expect((await getUnit('2098-01')).tenant_id).toBe(successor);
    expect(await (await request.get(url)).json()).toMatchObject({
      status: 'active',
      end_date: '2021-12-31',
      tenancy_end_date: '2097-12-31',
    });
    await page.goto('/#umowy');
    const row = page.locator('tbody tr').filter({ has: page.getByText(f.name, { exact: true }) });
    await expect(row).toContainText('31.12.2097');
    await expect(row).toContainText('31.12.2021');
    await row.getByTitle('Zakończ najem').click();
    await expect(page.locator('#m-form [name=tenancy_end_date]')).toHaveValue('2097-12-31');
    await page.screenshot({ path: testInfo.outputPath('scheduled-end.png') });
    await page.locator('#m-form [name=tenancy_end_date]').fill('2097-12-30');
    await page.locator('#m-submit').click();
    await expect(row).toContainText('30.12.2097');
    await expect(row).toContainText('31.12.2021');
  } finally {
    await f.cleanup();
    if (successor) await request.delete('/api/tenants/' + successor);
  }
});

test('turnover preserves the scheduled departure and vacancy before the successor', async ({
  page,
  request,
}, testInfo) => {
  const f = await fixture(request, 'vacancy');
  let successor;
  try {
    const c = await f.contract({ start_date: '2021-01-01', end_date: '2021-12-31' });
    const url = '/api/contracts/' + c.id;
    expect(
      (
        await request.post(url + '/end', {
          data: { tenancy_end_date: '2096-02-29', set_tenant_inactive: false },
        })
      ).ok(),
    ).toBeTruthy();
    const data = {
      unit_id: f.unit.id,
      previous_contract_id: c.id,
      end_previous: true,
      tenant_name: 'Następca',
      start_date: '2096-04-01',
      rent: 1500,
      create_payment: true,
    };
    const overlap = await request.post('/api/contracts/turnover', {
      data: { ...data, start_date: '2096-02-29', previous_end_date: null },
    });
    expect(overlap.status()).toBe(409);
    expect(await overlap.json()).toMatchObject({ error: 'tenancy_dates_overlap' });
    const response = await request.post('/api/contracts/turnover', { data });
    expect(response.status()).toBe(201);
    const result = await response.json();
    successor = result.tenant.id;
    f.contracts.push(result.contract.id);
    expect(result.payment).toBeNull();
    expect(await (await request.get(url)).json()).toMatchObject({
      end_date: '2021-12-31',
      tenancy_end_date: '2096-02-29',
      deactivate_on_end: 0,
    });
    const march = await (await request.get('/api/dashboard?period=2096-03')).json();
    expect(march.units.find((u) => u.id === f.unit.id).tenant_id).toBeNull();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#nieruchomosci');
    await page
      .locator('.gc')
      .filter({ hasText: f.name })
      .first()
      .getByRole('button', { name: 'Zmień najemcę' })
      .click();
    const form = page.locator('#m-form');
    await expect(form.locator('[name=previous_end_date]')).toHaveValue('2096-02-29');
    await expect(form.locator('[name=start_date]')).toHaveValue('2096-03-01');
    await expect(form.locator('[name=previous_tenant_inactive]')).not.toBeChecked();
    await page.screenshot({ path: testInfo.outputPath('turnover-gap.png') });
  } finally {
    await f.cleanup();
    if (successor) await request.delete('/api/tenants/' + successor);
  }
});

test('first charge matches the generator and shows the actual saved amount after edits', async ({
  request,
}) => {
  const f = await fixture(request, 'charge');
  let successor, payment;
  try {
    const c = await f.contract({ start_date: '2024-01-01', end_date: '2024-12-31' });
    const data = {
      unit_id: f.unit.id,
      previous_contract_id: c.id,
      end_previous: true,
      tenant_name: 'Nowy najemca',
      start_date: '2025-01-16',
      rent: 3100,
      media_advance: 310,
      create_payment: true,
    };
    const result = await (await request.post('/api/contracts/turnover', { data })).json();
    successor = result.tenant.id;
    f.contracts.push(result.contract.id);
    payment = result.payment;
    expect(payment).toMatchObject({ contract_id: result.contract.id, rent_amount: 1600, media_amount: 160 });
    const preview = async () =>
      (
        await (await request.post('/api/payments/preview-month', { data: { period: '2025-01' } })).json()
      ).items.filter((i) => i.unit_id === f.unit.id);
    const rows = await preview();
    expect(rows).toHaveLength(2);
    expect(rows.find((i) => i.contract_id === c.id).end_date).toBe('2025-01-15');
    expect(rows.find((i) => i.exists)).toMatchObject({ amount_mismatch: false, rent_amount: 1600 });
    expect(
      (await request.put('/api/contracts/' + result.contract.id, { data: { rent: 6200 } })).ok(),
    ).toBeTruthy();
    expect((await preview()).find((i) => i.exists)).toMatchObject({
      amount_mismatch: true,
      rent_amount: 1600,
      calculated_rent: 3200,
    });
  } finally {
    if (payment) purgeTestPayment(payment.id);
    await f.cleanup();
    if (successor) await request.delete('/api/tenants/' + successor);
  }
});
