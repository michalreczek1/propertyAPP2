const { test, expect } = require('@playwright/test');
const { randomUUID } = require('crypto');
const { purgeTestPayment, purgeTestPropertyCosts } = require('./helpers/payment-cleanup');

function currentPeriodISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function createPaymentFixture(request, prefix, options = {}) {
  const suffix = `${prefix}_${Date.now()}`;
  const property = await request.post('/api/properties', {
    data: { name: suffix, district: 'Test', type: 'mieszkanie' },
  });
  expect(property.ok()).toBeTruthy();
  const propertyData = await property.json();

  const unit = await request.post('/api/units', {
    data: {
      property_id: propertyData.id,
      name: 'Mobile room',
      code: 'M1',
      base_rent: 1234,
      base_media: 321,
      status: 'vacant',
    },
  });
  expect(unit.ok()).toBeTruthy();
  const unitData = await unit.json();

  const tenant = await request.post('/api/tenants', {
    data: {
      name: suffix,
      status: 'active',
      phone: options.phone || null,
      sms_consent: options.smsConsent ? 1 : 0,
      sms_disabled: options.smsDisabled ? 1 : 0,
    },
  });
  expect(tenant.ok()).toBeTruthy();
  const tenantData = await tenant.json();

  const period = options.period || currentPeriodISO();
  const payment = await request.post('/api/payments', {
    data: {
      period,
      tenant_id: tenantData.id,
      unit_id: unitData.id,
      due_day: 10,
      rent_amount: 1234,
      media_amount: 321,
      late_fee_amount: options.lateFeeAmount || 0,
      late_fee_paid: options.lateFeePaid || 0,
      late_fee_manual: options.lateFeeAmount ? 1 : 0,
      total_paid: options.totalPaid ?? (options.status === 'paid' ? 1555 : 0),
      status: options.status || 'pending',
    },
  });
  expect(payment.ok()).toBeTruthy();
  const paymentData = await payment.json();

  return {
    name: suffix,
    propertyId: propertyData.id,
    unitId: unitData.id,
    tenantId: tenantData.id,
    paymentId: paymentData.id,
  };
}

async function cleanupPaymentFixture(request, fixture) {
  if (!fixture) return;
  await request.delete(`/api/payments/${fixture.paymentId}`).catch(() => {});
  purgeTestPayment(fixture.paymentId);
  await request.delete(`/api/tenants/${fixture.tenantId}`).catch(() => {});
  if (fixture.unitId) await request.delete(`/api/units/${fixture.unitId}`).catch(() => {});
  await request.delete(`/api/properties/${fixture.propertyId}`).catch(() => {});
}

for (const width of [1440, 390]) {
  test(`monthly revenue popup shows current totals at ${width}px`, async ({ page, request }, testInfo) => {
    const fixture = await createPaymentFixture(request, '__revenue_popup', {
      status: 'partial',
      totalPaid: 700.25,
    });
    const currency = (value) =>
      `${Number(value).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`;
    try {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/#dashboard');
      const card = page.getByRole('button', { name: 'Pokaż podsumowanie przychodu miesiąca' });
      await card.click();
      const popup = page.getByRole('dialog', { name: 'Przychód miesiąca', exact: true });
      await expect(popup).toBeVisible();
      const data = await (await request.get(`/api/dashboard?period=${currentPeriodISO()}`)).json();
      await expect(popup.getByRole('row', { name: /^Wpłacono / })).toContainText(
        currency(data.revenue.gross),
      );
      await expect(popup.getByRole('row', { name: /^Pozostało do zapłaty / })).toContainText(
        currency(data.revenue.expected - data.revenue.gross),
      );
      await expect(popup.getByRole('row', { name: /^Oczekiwano / })).toContainText(
        currency(data.revenue.expected),
      );
      await expect(popup).toContainText(data.period_label);
      await expect(popup.getByRole('table')).toHaveCount(1);
      await popup.screenshot({ path: testInfo.outputPath(`revenue-popup-${width}.png`) });
      const box = await popup.boundingBox();
      expect(box.width).toBeLessThanOrEqual(Math.min(width, 420));
      await page.keyboard.press('Escape');
      await expect(popup).toHaveCount(0);
      await expect(card).toBeFocused();

      const update = await request.post(`/api/payments/${fixture.paymentId}/receipts`, {
        data: { amount: 899.75, received_on: `${currentPeriodISO()}-15`, request_key: randomUUID() },
      });
      expect(update.ok()).toBeTruthy();
      await page.reload();
      await card.focus();
      await page.keyboard.press('Enter');
      await expect(popup.getByRole('row', { name: /^Pozostało do zapłaty / })).toContainText('0,00 zł');
      await expect(popup.getByRole('row', { name: /^Nadwyżka wpłat / })).toContainText('45,00 zł');
      await popup.getByRole('button', { name: 'Zamknij podsumowanie' }).click();
      await expect(popup).toHaveCount(0);

      const next = new Date();
      next.setMonth(next.getMonth() + 1);
      const nextPeriod = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
      await page.locator(width === 390 ? '[data-mobile-period="+1"]' : '[data-period="+1"]').click();
      await expect(page.getByText('Przychód miesiąca')).toBeVisible();
      await card.click();
      const nextData = await (await request.get(`/api/dashboard?period=${nextPeriod}`)).json();
      await expect(popup).toContainText(nextData.period_label);
      await expect(popup.getByRole('row', { name: /^Oczekiwano / })).toContainText(
        currency(nextData.revenue.expected),
      );
      await expect(popup.getByRole('row', { name: /^Wpłacono / })).toContainText(
        currency(nextData.revenue.gross),
      );
    } finally {
      await cleanupPaymentFixture(request, fixture);
    }
  });
}

for (const width of [1440, 390]) {
  test(`dashboard keeps original layout and edits existing data at ${width}px`, async ({
    page,
    request,
  }, testInfo) => {
    const fixture = await createPaymentFixture(request, '__dashboard_edit');
    let expenseId;
    const period = currentPeriodISO();
    const { execFileSync } = require('child_process');
    const originalApp = execFileSync('git', ['show', 'c96ce1f:public/app.js']);
    const originalStyles = execFileSync('git', ['show', 'c96ce1f:public/styles.css']);
    const layout = () =>
      page.evaluate(() => ({
        headers: [...document.querySelectorAll('table.t thead th')].map((el) => el.textContent),
        units: document.querySelectorAll('.occ-unit').length,
        boxes: [
          ...document.querySelectorAll('.kpi-strip > *, .dash-grid, .dash-bottom, .settle-grid, table.t'),
        ].map((el) => {
          const box = el.getBoundingClientRect();
          return [box.x, box.y, box.width, box.height];
        }),
      }));
    try {
      await request.put(`/api/properties/${fixture.propertyId}`, { data: { name: 'Mieszkanie testowe' } });
      await request.put(`/api/tenants/${fixture.tenantId}`, { data: { name: 'Jan Testowy' } });
      const expense = await request.post('/api/expenses', {
        data: { property_id: fixture.propertyId, category: 'prad', amount: 42.35, date: `${period}-01` },
      });
      expect(expense.ok()).toBeTruthy();
      expenseId = (await expense.json()).id;
      await page.setViewportSize({ width, height: 900 });
      await page.route('**/app.js*', (route) =>
        route.fulfill({ contentType: 'application/javascript', body: originalApp }),
      );
      await page.route('**/styles.css*', (route) =>
        route.fulfill({ contentType: 'text/css', body: originalStyles }),
      );
      await page.goto('/#dashboard');
      await expect(page.getByText('Przychód miesiąca')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const original = await layout();
      await page.screenshot({ path: testInfo.outputPath(`dashboard-before-${width}.png`) });
      await page.unroute('**/app.js*');
      await page.unroute('**/styles.css*');
      await page.reload();
      await expect(page.getByRole('button', { name: 'Pokaż podsumowanie przychodu miesiąca' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const restored = await layout();
      expect(restored.headers.slice(1)).toEqual(original.headers.slice(1));
      expect(restored.units).toBe(original.units);
      expect(restored.boxes.length).toBe(original.boxes.length);
      for (let i = 0; i < original.boxes.length; i++) {
        for (let j = 0; j < 4; j++)
          expect(Math.abs(restored.boxes[i][j] - original.boxes[i][j])).toBeLessThanOrEqual(60);
      }
      await expect(
        page.locator('#dashboard-costs, .dashboard-edit-hint, .dashboard-unit-actions'),
      ).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath(`dashboard-after-${width}.png`) });
      const row = page
        .locator('tbody tr')
        .filter({ has: page.locator(`[data-pay-id="${fixture.paymentId}"]`) });
      await row.getByRole('button', { name: 'Edytuj najemcę', exact: true }).click();
      await expect(page.locator('#m-form [name="name"]')).toHaveValue('Jan Testowy');
      await page.locator('#m-cancel').click();
      await row.getByRole('button', { name: 'Edytuj lokal', exact: true }).click();
      await expect(page.locator('#m-form [name="base_rent"]')).toHaveValue('1234');
      await page.locator('#m-cancel').click();
      await page.getByRole('button', { name: 'Edytuj koszty mediów i czynszu' }).click();
      await page.locator('[data-cost-index]').filter({ hasText: 'Mieszkanie testowe' }).click();
      await page.locator('#m-form [name="amount"]').fill('52.35');
      await page.locator('#m-submit').click();
      await expect(page.locator('#modal-root .modal')).toHaveCount(0);
      expect((await (await request.get(`/api/expenses/${expenseId}`)).json()).amount).toBe(52.35);
      await row.getByRole('button', { name: 'Edytuj płatność', exact: true }).click();
      await expect(page.locator('#m-form [name="total_paid"]')).toHaveCount(0);
      await expect(page.locator('#m-form [name="status"]')).toHaveCount(0);
      await page.locator('#m-cancel').click();
      await row.getByRole('button', { name: 'Zaksięguj wpłatę', exact: true }).click();
      await page.locator('#m-form [name="amount"]').fill('700.25');
      await page.locator('#m-form [name="received_on"]').fill(`${period}-15`);
      await page.locator('#m-submit').click();
      await expect(page.locator('#modal-root .modal')).toHaveCount(0);
      await expect(row.locator('[data-field="status"], [data-field="paid_date"]')).toHaveCount(0);
      await expect(row).toContainText('15.');
      await page.screenshot({ path: testInfo.outputPath(`dashboard-receipt-${width}.png`) });
      const dashboard = await (await request.get(`/api/dashboard?period=${period}`)).json();
      const report = await (await request.get(`/api/reports?period=${period}`)).json();
      expect(dashboard.revenue.gross).toBe(700.25);
      expect(report.totals.revenue).toBe(700.25);
      await page.goto('/#platnosci');
      await page
        .locator(`tbody tr`)
        .filter({ has: page.locator(`[data-pay-id="${fixture.paymentId}"]`) })
        .getByRole('button', { name: 'Edytuj', exact: true })
        .click();
      await expect(page.locator('#m-form [name="total_paid"], #m-form [name="paid_date"]')).toHaveCount(0);
      await page.locator('#m-cancel').click();
    } finally {
      if (expenseId) await request.delete(`/api/expenses/${expenseId}`);
      await cleanupPaymentFixture(request, fixture);
    }
  });
}

test('dashboard and expenses render without clipping the app shell', async ({ page, request }) => {
  let fixture = null;
  await page.goto('/#dashboard');
  const logo = page.locator('.rail-logo-mark');
  await expect(logo).toHaveAttribute('src', '/propertyapp-logo.svg');
  expect(await logo.evaluate((img) => img.complete && img.naturalWidth > 0)).toBeTruthy();
  await expect(page.getByText('Przychód miesiąca')).toBeVisible();
  await expect(page.locator('[onclick]')).toHaveCount(0);
  await expect(page.getByText('Netto właściciel').first()).toBeVisible();
  await expect(page.getByText('AI audyt danych')).toBeVisible();

  const shell = page.locator('.shell');
  const box = await shell.boundingBox();
  expect(box).not.toBeNull();
  expect(box.width).toBeLessThanOrEqual(1440);

  try {
    const property = await request.post('/api/properties', {
      data: { name: `__ui_cost_label_${Date.now()}`, district: 'Test', type: 'mieszkanie' },
    });
    expect(property.ok()).toBeTruthy();
    const propertyData = await property.json();
    const expense = await request.post('/api/expenses', {
      data: {
        property_id: propertyData.id,
        category: 'prad',
        amount: 12,
        date: `${currentPeriodISO()}-01`,
        description: 'Staly koszt Test: prad',
      },
    });
    expect(expense.ok()).toBeTruthy();
    fixture = { propertyId: propertyData.id, expenseId: (await expense.json()).id };

    await page.goto('/#koszty');
    await expect(page.getByText('Obciążenia miesiąca')).toBeVisible();
    await expect(page.getByText('Razem obciążenia')).toBeVisible();
    await expect(page.getByText('Prąd').first()).toBeVisible();
    await expect(page.getByText('Koszt właściciela:')).toHaveCount(0);
    await expect(page.getByText('Staly koszt')).toHaveCount(0);
  } finally {
    if (fixture) {
      await request.delete(`/api/expenses/${fixture.expenseId}`).catch(() => {});
      await request.delete(`/api/properties/${fixture.propertyId}`).catch(() => {});
    }
  }
});

test('reports page exposes consistent finance cards', async ({ page }) => {
  await page.goto('/#raporty');
  await expect(page.locator('.basis-totals').getByText('Wpłaty na należności')).toBeVisible();
  await expect(page.getByText('Łączne koszty')).toBeVisible();
  await expect(page.getByText('Podatek (ryczałt)')).toBeVisible();
  await expect(page.getByText('Raport podatkowy')).toBeVisible();
  await expect(page.getByText(/Raport właścicielski/)).toBeVisible();
  await expect(page.locator('.sc-lbl').filter({ hasText: /^Ściągalność$/ })).toBeVisible();
});

test('bank statement import proposes and confirms a safe payment match', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__bank_match');
  try {
    const period = currentPeriodISO();
    const csv = [
      'Data operacji;Kwota;Waluta;Tytuł;Kontrahent;Rachunek',
      `${period}-12;1555,00;PLN;Czynsz ${period} M1;${fixture.name};PL001234`,
    ].join('\n');
    const imported = await request.post('/api/banking/import', {
      multipart: {
        bank_name: 'Bank Playwright',
        file: { name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) },
      },
    });
    expect(imported.ok()).toBeTruthy();
    expect((await imported.json()).imported).toBe(1);

    await page.goto('/#banking');
    const row = page.locator('.bank-row').filter({ hasText: fixture.name }).first();
    await expect(row).toBeVisible();
    await expect(row).toContainText('100%');
    await row.getByRole('button', { name: 'Zatwierdź' }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Zatwierdź uzgodnienie', exact: true })
      .click();
    await expect(page.getByText('Wpłata uzgodniona')).toBeVisible();
    const payment = await request.get(`/api/payments/${fixture.paymentId}`);
    const settled = await payment.json();
    expect(settled.status).toBe('paid');
    expect(settled.total_paid).toBe(1555);
    expect(
      (await (await request.get(`/api/payments/${fixture.paymentId}/entries`)).json()).map((e) => e.amount),
    ).toEqual([1555]);
    const banking = await request.get('/api/banking?status=matched');
    const transaction = (await banking.json()).transactions.find((item) => item.title.includes('Czynsz'));
    await request.post(`/api/banking/${transaction.id}/undo`, { data: {} });
  } finally {
    await cleanupPaymentFixture(request, fixture);
  }
});

test('contract workflow moves a draft through controlled stages', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__contract_flow');
  let contractId = null;
  let documentId = null;
  try {
    const created = await request.post('/api/contracts', {
      data: {
        tenant_id: fixture.tenantId,
        unit_id: fixture.unitId,
        start_date: `${currentPeriodISO()}-01`,
        end_date: null,
        rent: 1234,
        media_advance: 321,
        deposit: 1500,
        pay_by_day: 10,
        status: 'planned',
      },
    });
    expect(created.ok()).toBeTruthy();
    contractId = (await created.json()).id;
    await page.goto('/#umowy');
    const row = page.locator('tbody tr').filter({ hasText: fixture.name }).first();
    await expect(row).toContainText('Szkic');
    await row.getByRole('button', { name: 'Obieg' }).click();
    await expect(page.getByText('Obieg umowy · Szkic')).toBeVisible();
    await page.getByRole('button', { name: 'Kompletowanie dokumentów' }).click();
    await expect(page.getByText('Etap umowy: Kompletowanie dokumentów')).toBeVisible();
    const workflow = await request.get(`/api/contracts/${contractId}/workflow`);
    expect((await workflow.json()).stage).toBe('awaiting_documents');

    const uploaded = await request.post(`/api/contracts/${contractId}/documents`, {
      multipart: {
        name: 'Podpisana umowa workflow',
        file: { name: 'signed.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') },
      },
    });
    expect(uploaded.ok()).toBeTruthy();
    documentId = (await uploaded.json()).id;
    const toSignature = await request.post(`/api/contracts/${contractId}/workflow`, {
      data: { stage: 'awaiting_signature' },
    });
    expect(toSignature.ok()).toBeTruthy();
    const activated = await request.post(`/api/contracts/${contractId}/workflow`, {
      data: { stage: 'active' },
    });
    expect(activated.ok()).toBeTruthy();
    expect((await activated.json()).stage).toBe('active');
  } finally {
    if (documentId) await request.delete(`/api/documents/${documentId}`).catch(() => {});
    if (contractId) await request.delete(`/api/contracts/${contractId}`).catch(() => {});
    await cleanupPaymentFixture(request, fixture);
  }
});

test('tenant documents group a base contract and amendments on desktop and mobile', async ({
  page,
  request,
}) => {
  const fixture = await createPaymentFixture(request, '__contract_amendments_ui');
  const year = new Date().getFullYear();
  const today = new Date().toISOString().slice(0, 10);
  let contractId = null;
  const documentIds = [];
  try {
    const created = await request.post('/api/contracts', {
      data: {
        tenant_id: fixture.tenantId,
        unit_id: fixture.unitId,
        start_date: `${year - 1}-01-01`,
        end_date: `${year - 1}-12-31`,
        rent: 1234,
        media_advance: 321,
        deposit: 1500,
        pay_by_day: 10,
        status: 'active',
      },
    });
    expect(created.ok()).toBeTruthy();
    contractId = (await created.json()).id;

    const base = await request.post(`/api/contracts/${contractId}/documents`, {
      multipart: {
        name: 'Umowa bazowa Playwright',
        file: { name: 'base.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') },
      },
    });
    expect(base.ok()).toBeTruthy();
    documentIds.push((await base.json()).id);

    const signed = await request.post(`/api/contracts/${contractId}/amendments`, {
      multipart: {
        amendment_number: `1/A/${year}`,
        signed_date: today,
        effective_date: `${year + 1}-01-01`,
        new_end_date: `${year + 2}-12-31`,
        rent: '1300',
        status: 'signed',
        file: {
          name: 'signed-annex.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-1.4\n%%EOF'),
        },
      },
    });
    expect(signed.ok()).toBeTruthy();
    documentIds.push((await signed.json()).document_id);

    await page.goto('/#najemcy');
    await page.locator('#ten-q').fill(fixture.name);
    const row = page.locator('.tenant-row:not(.tenant-row-head)').filter({ hasText: fixture.name }).first();
    await expect(row).toBeVisible();
    await expect(row).not.toContainText('Wygasła');
    await expect(row).toContainText(`31.12.${year + 2}`);
    await row.click();
    await expect(page.getByRole('button', { name: 'Dokumenty najmu' })).toBeVisible();
    await expect(page.getByText('Umowa i aneksy')).toBeVisible();
    await expect(page.getByText('Umowa najmu').first()).toBeVisible();
    await expect(page.getByText(`Aneks nr 1/A/${year}`, { exact: true })).toBeVisible();
    const signedAmendmentCard = page
      .locator('.rental-timeline-card')
      .filter({ hasText: `Aneks nr 1/A/${year}` })
      .first();
    await expect(signedAmendmentCard.getByText('Podpisany', { exact: true })).toBeVisible();
    await signedAmendmentCard.getByRole('button', { name: 'Edytuj dane' }).click();
    await expect(page.getByText('Edytuj podpisany aneks')).toBeVisible();
    await page.locator('#amendment-edit-name').fill('Pełna korekta aneksu Playwright');
    await page.locator('#amendment-edit-signed-date').fill(`${year}-08-28`);
    await page.locator('#amendment-edit-effective-date').fill(`${year}-09-01`);
    await page.locator('#amendment-edit-end-date').fill(`${year + 3}-11-30`);
    await page.locator('#amendment-edit-rent').fill('1400');
    await page.locator('#amendment-edit-media').fill('350');
    await page.locator('#amendment-edit-change-payment-day').check();
    await page.locator('#amendment-edit-pay-day').fill('12');
    await page.locator('#amendment-edit-notes').fill('Pełna korekta danych podpisanego aneksu');
    await page.locator('#amendment-edit-file').setInputFiles({
      name: 'corrected-signed-annex.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%EOF'),
    });
    await page.getByRole('button', { name: 'Zapisz zmiany' }).click();
    await expect(page.getByText('Zaktualizowano podpisany aneks')).toBeVisible();
    await expect(page.getByText(`Podpisany 28.08.${year}`)).toBeVisible();
    await expect(page.getByText(`termin do 30.11.${year + 3}`)).toBeVisible();
    const corrected = await request.get(`/api/contracts/${contractId}/amendments`);
    const correctedAmendment = (await corrected.json()).amendments.find(
      (item) => item.amendment_number === `1/A/${year}`,
    );
    expect(correctedAmendment).toMatchObject({
      name: 'Pełna korekta aneksu Playwright',
      signed_date: `${year}-08-28`,
      effective_date: `${year}-09-01`,
      new_end_date: `${year + 3}-11-30`,
      rent: 1400,
      media_advance: 350,
      pay_by_day: 12,
      notes: 'Pełna korekta danych podpisanego aneksu',
      status: 'signed',
    });
    documentIds.push(correctedAmendment.document_id);
    await expect(page.getByRole('button', { name: 'Dodawanie aneksu' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Dodaj aneks' })).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Pobierz' }).first()).toHaveClass(/rental-document-action/);
    await expect(page.getByRole('button', { name: 'Obieg' }).first()).toHaveClass(/rental-document-action/);
    await page.getByRole('button', { name: 'Dodaj aneks' }).click();
    await expect(page.getByText('Nowy aneks do umowy')).toBeVisible();
    await expect(page.locator('#amendment-contract')).toBeVisible();
    await expect(page.locator('#amendment-contract')).not.toHaveJSProperty('tagName', 'SELECT');
    await expect(page.getByRole('button', { name: 'Zapisz szkic' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Dodaj podpisany aneks' })).toBeVisible();

    await expect(page.locator('#amendment-end-date')).toBeHidden();
    await page.locator('#amendment-change-end').check();
    await expect(page.locator('#amendment-end-date')).toBeVisible();
    await page.locator('#amendment-end-date').fill(`${year + 2}-12-31`);
    await page.locator('#amendment-change-finance').check();
    await page.locator('#amendment-file').setInputFiles({
      name: 'validation-annex.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%EOF'),
    });
    await page.getByRole('button', { name: 'Dodaj podpisany aneks' }).click();
    await expect(page.getByText('Podaj nowy czynsz lub nową zaliczkę na media.')).toBeVisible();
    await page.locator('#amendment-change-finance').uncheck();
    await page.locator('#amendment-file').setInputFiles([]);
    await page.locator('#amendment-number').fill(`2/A/${year}`);
    await page.locator('#amendment-notes').fill('Szkic aneksu dodany przez Playwright');
    await page.getByRole('button', { name: 'Dodaj podpisany aneks' }).click();
    await expect(page.getByText('Podpisany aneks wymaga pliku PDF, JPG albo PNG.')).toBeVisible();
    await page.getByRole('button', { name: 'Zapisz szkic' }).click();
    await expect(page.getByText('Zapisano szkic aneksu')).toBeVisible();
    await expect(page.getByText(`Aneks nr 2/A/${year}`, { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Edytuj', exact: true }).click();
    await expect(page.getByText('Edytuj szkic aneksu')).toBeVisible();
    await expect(page.locator('#amendment-edit-end-date')).toBeVisible();
    await page.locator('#amendment-edit-end-date').fill(`${year + 3}-12-31`);
    await page.locator('#amendment-edit-notes').fill('Zmieniony szkic aneksu przez Playwright');
    await page.getByRole('button', { name: 'Zapisz zmiany' }).click();
    await expect(page.getByText('Zaktualizowano szkic aneksu')).toBeVisible();
    await expect(page.getByText(`termin do 31.12.${year + 3}`)).toBeVisible();

    await page.getByRole('button', { name: 'Dołącz i podpisz' }).click();
    await expect(page.getByText('Podpisz szkic aneksu')).toBeVisible();
    await page.locator('#amendment-sign-file').setInputFiles({
      name: 'draft-to-signed.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%EOF'),
    });
    await page.getByRole('button', { name: 'Podpisz aneks' }).click();
    await expect(page.getByText('Aneks został podpisany')).toBeVisible();
    await expect(page.getByText(`Aneks nr 2/A/${year}`, { exact: true })).toBeVisible();
    const newlySignedCard = page
      .locator('.rental-timeline-card')
      .filter({ hasText: `Aneks nr 2/A/${year}` })
      .first();
    await expect(newlySignedCard.getByText('Podpisany', { exact: true })).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    const metrics = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      contentWidth: document.querySelector('.content')?.scrollWidth || 0,
      contentClient: document.querySelector('.content')?.clientWidth || 0,
    }));
    expect(metrics.documentWidth).toBeLessThanOrEqual(metrics.viewportWidth + 1);
    expect(metrics.contentWidth).toBeLessThanOrEqual(metrics.contentClient + 1);
  } finally {
    if (contractId) {
      const documents = await request.get(`/api/contracts/${contractId}/documents`).catch(() => null);
      if (documents?.ok()) {
        for (const document of await documents.json()) documentIds.push(document.id);
      }
    }
    for (const documentId of [...new Set(documentIds)].filter(Boolean)) {
      await request.delete(`/api/documents/${documentId}`).catch(() => {});
    }
    if (contractId) await request.delete(`/api/contracts/${contractId}`).catch(() => {});
    await cleanupPaymentFixture(request, fixture);
  }
});

test('expired date uses one contract status across tenants, contracts and term panel', async ({
  page,
  request,
}) => {
  const fixture = await createPaymentFixture(request, '__contract_past_end_status');
  const year = new Date().getFullYear();
  let contractId = null;
  try {
    const created = await request.post('/api/contracts', {
      data: {
        tenant_id: fixture.tenantId,
        unit_id: fixture.unitId,
        start_date: `${year - 2}-01-01`,
        end_date: `${year - 1}-12-31`,
        rent: 1234,
        media_advance: 321,
        deposit: 1500,
        pay_by_day: 10,
        status: 'active',
      },
    });
    expect(created.ok()).toBeTruthy();
    contractId = (await created.json()).id;

    await page.goto('/#najemcy');
    await page.locator('#ten-q').fill(fixture.name);
    const tenantRow = page.locator('.tenant-row:not(.tenant-row-head)').filter({ hasText: fixture.name });
    await expect(tenantRow).toContainText('Na czas nieokreślony');
    await expect(tenantRow).not.toContainText('Wygasła');
    await expect(page.getByText('Terminy umów')).toBeVisible();
    const termPanelRow = page.locator('.cl-item').filter({ hasText: fixture.name });
    await expect(termPanelRow).toContainText('Na czas nieokreślony');
    await expect(termPanelRow).toContainText('Termin dokumentu:');
    const termRowBox = await termPanelRow.boundingBox();
    const termChipBox = await termPanelRow.locator('.chip').boundingBox();
    expect(termRowBox).not.toBeNull();
    expect(termChipBox).not.toBeNull();
    expect(termChipBox.x + termChipBox.width).toBeLessThanOrEqual(termRowBox.x + termRowBox.width + 1);

    await page.goto('/#umowy');
    const contractRow = page.locator('tbody tr').filter({ hasText: fixture.name }).first();
    await expect(contractRow).toContainText('Na czas nieokreślony');
    await expect(contractRow).not.toContainText('Aktywna');
    await expect(page.locator('[data-cs="past"]')).toHaveText('Na czas nieokreślony');
  } finally {
    if (contractId) await request.delete(`/api/contracts/${contractId}`).catch(() => {});
    await cleanupPaymentFixture(request, fixture);
  }
});

test('mortgage owner cost can be edited from expenses', async ({ page, request }) => {
  const period = currentPeriodISO();
  const propertyName = `__ui_mortgage_${Date.now()}`;
  let propertyId = null;
  try {
    const property = await request.post('/api/properties', {
      data: { name: propertyName, district: 'Test', type: 'mieszkanie' },
    });
    expect(property.ok()).toBeTruthy();
    propertyId = (await property.json()).id;

    const seed = await request.put('/api/settings/owner-costs/mortgage', {
      data: { property_id: propertyId, valid_from_period: period, amount: 111.11 },
    });
    expect(seed.ok()).toBeTruthy();

    await page.goto('/#koszty');
    const row = page
      .locator('tbody tr')
      .filter({ hasText: propertyName })
      .filter({ hasText: 'Rata kredytu hipotecznego' })
      .first();
    await expect(row).toBeVisible();
    await row.getByTitle('Edytuj ratę kredytu').click();
    await expect(page.getByText('Edytuj ratę kredytu')).toBeVisible();
    await page.locator('#modal-root input[name="amount"]').fill('222.22');
    await page.locator('#m-submit').click();
    await expect(row).toContainText('222,22 zł');

    const ownerCosts = await request.get(`/api/settings/owner-costs?period=${period}`);
    expect(ownerCosts.ok()).toBeTruthy();
    const mortgage = (await ownerCosts.json()).mortgages.find((item) => item.property_id === propertyId);
    expect(Number(mortgage.amount)).toBe(222.22);
  } finally {
    if (propertyId) {
      purgeTestPropertyCosts(propertyId);
      await request.delete(`/api/properties/${propertyId}`).catch(() => {});
    }
  }
});

test('system management cost can be edited and excluded for one month', async ({ page, request }) => {
  const period = currentPeriodISO();
  const propertyName = `__ui_management_${Date.now()}`;
  let propertyId = null;
  try {
    const property = await request.post('/api/properties', {
      data: { name: propertyName, district: 'Test', type: 'mieszkanie' },
    });
    expect(property.ok()).toBeTruthy();
    propertyId = (await property.json()).id;

    const seed = await request.put('/api/settings/owner-costs/management', {
      data: { valid_from_period: period, amount: 101.01 },
    });
    expect(seed.ok()).toBeTruthy();

    await page.goto('/#koszty');
    const row = page
      .locator('tbody tr')
      .filter({ hasText: propertyName })
      .filter({ hasText: 'Zarządzanie nieruchomościami' })
      .first();
    await expect(row).toBeVisible();
    await expect(row.getByText('Systemowy')).toBeVisible();
    await expect(row.getByTitle('Edytuj koszt zarządzania')).toHaveClass(/icon-btn/);
    await expect(row.getByTitle('Usuń koszt z tego miesiąca')).toHaveClass(/icon-btn/);
    await row.getByTitle('Edytuj koszt zarządzania').click();
    await expect(page.getByText('Edytuj koszt zarządzania')).toBeVisible();
    await page.locator('#modal-root input[name="amount"]').fill('202.02');
    await page.locator('#m-submit').click();

    const ownerCosts = await request.get(`/api/settings/owner-costs?period=${period}`);
    expect(ownerCosts.ok()).toBeTruthy();
    expect(Number((await ownerCosts.json()).management_monthly)).toBe(202.02);
    await expect(row).toContainText('67,34 zł');

    const checkbox = row.locator('input[type="checkbox"]');
    await expect(checkbox).toBeChecked();
    const rowHandle = await row.elementHandle();
    await checkbox.uncheck();
    await expect(checkbox).toBeEnabled();
    expect(await rowHandle.evaluate((node) => node.isConnected)).toBeTruthy();
    await expect(row).toHaveClass(/system-cost-inactive/);
    const excluded = await request.get(
      `/api/expenses?period=${period}&include_owner=1&property_id=${propertyId}`,
    );
    const management = (await excluded.json()).find((item) => item.category === 'zarzadzanie');
    expect(management.present).toBeFalsy();
    await checkbox.check();
    await expect(checkbox).toBeEnabled();
    await expect(row).not.toHaveClass(/system-cost-inactive/);

    await row.getByTitle('Usuń koszt z tego miesiąca').click();
    await expect(page.getByText('Usuń koszt z tego miesiąca')).toBeVisible();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Usuń tylko w tym miesiącu', exact: true })
      .click();
    await expect(checkbox).not.toBeChecked();
    await expect(row).toHaveClass(/system-cost-inactive/);
  } finally {
    if (propertyId) {
      purgeTestPropertyCosts(propertyId);
      await request.delete(`/api/properties/${propertyId}`).catch(() => {});
    }
  }
});

test('regular expense has aligned actions and can be excluded for one month', async ({ page, request }) => {
  const period = currentPeriodISO();
  const propertyName = `__ui_regular_expense_${Date.now()}`;
  let propertyId = null;
  let expenseId = null;
  try {
    const property = await request.post('/api/properties', {
      data: { name: propertyName, district: 'Test', type: 'mieszkanie' },
    });
    expect(property.ok()).toBeTruthy();
    propertyId = (await property.json()).id;

    const expense = await request.post('/api/expenses', {
      data: {
        property_id: propertyId,
        category: 'prad',
        amount: 77.77,
        date: `${period}-01`,
        description: 'Prąd testowy',
      },
    });
    expect(expense.ok()).toBeTruthy();
    expenseId = (await expense.json()).id;

    await page.goto('/#koszty');
    const row = page
      .locator('tbody tr')
      .filter({ hasText: propertyName })
      .filter({ hasText: 'Prąd testowy' });
    await expect(row).toBeVisible();
    await expect(row.getByTitle('Edytuj')).toHaveClass(/icon-btn/);
    await expect(row.getByTitle('Usuń koszt na stałe')).toHaveClass(/icon-btn/);
    const actionColumnLefts = await page
      .locator('tbody tr .expense-actions-cell')
      .evaluateAll((cells) => cells.map((cell) => Math.round(cell.getBoundingClientRect().left)));
    expect(Math.max(...actionColumnLefts) - Math.min(...actionColumnLefts)).toBeLessThanOrEqual(1);
    const checkboxColumnLefts = await page
      .locator('tbody tr .expense-status-cell input[type="checkbox"]')
      .evaluateAll((inputs) => inputs.map((input) => Math.round(input.getBoundingClientRect().left)));
    expect(Math.max(...checkboxColumnLefts) - Math.min(...checkboxColumnLefts)).toBeLessThanOrEqual(1);
    const checkbox = row.getByRole('checkbox', { name: 'Uwzględnij koszt w tym miesiącu' });
    await expect(checkbox).toBeChecked();

    await checkbox.uncheck();
    await expect(checkbox).toBeEnabled();
    await expect(row).toHaveClass(/expense-inactive/);
    const excluded = await request.get(`/api/expenses/${expenseId}`);
    expect(excluded.ok()).toBeTruthy();
    expect((await excluded.json()).exists_in_month).toBe(0);

    await checkbox.check();
    await expect(checkbox).toBeEnabled();
    await expect(row).not.toHaveClass(/expense-inactive/);
  } finally {
    if (expenseId) await request.delete(`/api/expenses/${expenseId}`).catch(() => {});
    if (propertyId) {
      purgeTestPropertyCosts(propertyId);
      await request.delete(`/api/properties/${propertyId}`).catch(() => {});
    }
  }
});

test('AI assistant explains tax from the topbar', async ({ page }) => {
  await page.goto('/#dashboard');
  await expect(page.getByRole('button', { name: 'AI', exact: true })).toHaveCount(0);
  await page.locator('#global-search').fill('Ile wynosi podatek za ten miesiąc?');
  await page.locator('#global-search').press('Enter');
  await expect(page.getByText(/Podatek za/)).toBeVisible();
  await expect(page.getByText('Podstawa')).toBeVisible();
  await expect(page.getByText('Razem', { exact: true })).toBeVisible();
});

test('AI assistant confirms and marks a payment as paid', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__ai_paid', { totalPaid: 400, status: 'partial' });
  try {
    await page.goto('/#platnosci');
    await page.locator('#global-search').fill(`${fixture.name} zapłacił`);
    await page.locator('#global-search').press('Enter');
    await expect(page.getByText('Oznaczyć płatność jako opłaconą?')).toBeVisible();
    await page.locator('#assistant-execute').click();
    await expect(page.getByText('Oznaczono płatność jako opłaconą')).toBeVisible();
    const payment = await request.get(`/api/payments/${fixture.paymentId}`);
    expect(payment.ok()).toBeTruthy();
    const settled = await payment.json();
    expect(settled.status).toBe('paid');
    expect(settled.total_paid).toBe(1555);
    expect(
      (await (await request.get(`/api/payments/${fixture.paymentId}/entries`)).json()).map((e) => e.amount),
    ).toEqual([400, 1155]);
    const repeat = await (
      await request.post('/api/assistant/parse', {
        data: { period: currentPeriodISO(), message: fixture.name + ' zapłacił' },
      })
    ).json();
    expect(repeat.action).toBeFalsy();
    expect(await (await request.get(`/api/payments/${fixture.paymentId}/entries`)).json()).toHaveLength(2);
  } finally {
    await cleanupPaymentFixture(request, fixture);
  }
});

test('AI assistant shows SMS preview in test mode', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__ai_sms', {
    phone: '+48 600 000 000',
    smsConsent: true,
  });
  try {
    const settings = await request.put('/api/notifications/settings', {
      data: {
        enabled: false,
        sender: 'TEST',
        send_time: '09:30',
        overdue_days: 1,
        reminder_enabled: true,
        reminder_days_before_due: 3,
        test_mode: true,
        test_phone: '+48600000000',
        clear_polish: true,
        transactional: false,
      },
    });
    expect(settings.ok()).toBeTruthy();
    await page.goto('/#dashboard');
    await page.locator('#global-search').fill(`${fixture.name} wyślij SMS z przypomnieniem`);
    await page.locator('#global-search').press('Enter');
    await expect(page.getByText('Wysłać SMS z przypomnieniem?')).toBeVisible();
    await expect(page.getByText('Tryb testowy')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Wyślij SMS' })).toBeVisible();
  } finally {
    await cleanupPaymentFixture(request, fixture);
  }
});

test('tenant detail exposes manual SMS reminder button', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__tenant_sms', {
    phone: '+48 600 000 000',
    smsConsent: true,
  });
  try {
    const settings = await request.put('/api/notifications/settings', {
      data: {
        enabled: false,
        sender: 'TEST',
        send_time: '09:30',
        overdue_days: 1,
        reminder_enabled: true,
        reminder_days_before_due: 3,
        test_mode: true,
        test_phone: '+48600000000',
        clear_polish: true,
        transactional: false,
      },
    });
    expect(settings.ok()).toBeTruthy();

    await page.goto('/#najemcy');
    await page.locator('#ten-q').fill(fixture.name);
    const row = page.locator('.tenant-row:not(.tenant-row-head)').filter({ hasText: fixture.name }).first();
    await expect(row).toBeVisible();
    await row.click();
    await expect(page.getByRole('button', { name: 'Wyślij SMS z przypomnieniem' })).toBeVisible();
    await page.getByRole('button', { name: 'Wyślij SMS z przypomnieniem' }).click();
    await expect(page.getByText('Wysłać SMS z przypomnieniem?')).toBeVisible();
    await expect(page.getByText('Tryb testowy jest włączony')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Wyślij SMS' })).toBeVisible();
  } finally {
    await cleanupPaymentFixture(request, fixture);
  }
});

test('topbar command bar shows tenant late fee report', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__ai_late_fees', {
    lateFeeAmount: 50,
    lateFeePaid: 10,
  });
  try {
    await page.goto('/#dashboard');
    await page.locator('#global-search').fill('zrób zestawienie kar najemców');
    await page.locator('#global-search').press('Enter');
    const result = page.locator('.assistant-result.answer');
    await expect(result).toBeVisible();
    await expect(result).toContainText('Zestawienie kar najemców');
    await expect(result).toContainText(fixture.name);
    await expect(result).toContainText('pozostało');
  } finally {
    await cleanupPaymentFixture(request, fixture);
  }
});

test('topbar command bar answers flexible overdue payment question', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__ai_overdue_question', {
    period: '2025-09',
    status: 'overdue',
  });
  try {
    await page.goto('/#dashboard');
    await page.locator('#global-search').fill('kto zalega z płatnościami?');
    await page.locator('#global-search').press('Enter');
    const result = page.locator('.assistant-result.answer');
    await expect(result).toBeVisible();
    await expect(result).toContainText('Zaległości');
    await expect(result).toContainText(fixture.name);
    await page.locator('.assistant-item').filter({ hasText: fixture.name }).click();
    await expect(page).toHaveURL(/#platnosci$/);
    await expect(page.locator('#pay-q')).toHaveValue(fixture.name);
    await expect(page.locator('[data-pf="overdue"]')).toHaveClass(/on/);
    await expect(page.locator('#period-btn')).toContainText(/wrzesień 2025/i);
    await expect(page.getByText(fixture.name).first()).toBeVisible();
  } finally {
    await cleanupPaymentFixture(request, fixture);
  }
});

test('topbar command bar answers paid status question without action', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__ai_paid_question', {
    period: '2026-04',
    status: 'paid',
    totalPaid: 1555,
  });
  try {
    await page.goto('/#dashboard');
    await page.locator('#global-search').fill(`czy ${fixture.name} zapłacił za kwiecień?`);
    await page.locator('#global-search').press('Enter');
    const result = page.locator('.assistant-result.answer');
    await expect(result).toBeVisible();
    await expect(result).toContainText('Tak');
    await expect(result).toContainText('Opłacona');
    await expect(page.locator('#assistant-execute')).toHaveCount(0);
  } finally {
    await cleanupPaymentFixture(request, fixture);
  }
});

test('topbar command bar summarizes tenant payments for a year', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__ai_year_summary', {
    period: '2026-04',
    status: 'paid',
    totalPaid: 1555,
  });
  try {
    await page.goto('/#dashboard');
    await page.locator('#global-search').fill(`ile w tym roku zapłacił ${fixture.name}`);
    await page.locator('#global-search').press('Enter');
    const result = page.locator('.assistant-result.answer');
    await expect(result).toBeVisible();
    await expect(result).toContainText('Wpłaty:');
    await expect(result).toContainText('zapłacił');
  } finally {
    await cleanupPaymentFixture(request, fixture);
  }
});

test('topbar command bar answers previous-year tenant count by property', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__ai_Chrobrego', {
    period: '2025-06',
    status: 'paid',
    totalPaid: 1555,
  });
  try {
    await page.goto('/#dashboard');
    await page.locator('#global-search').fill('ilu miałem najemców na Chrobrego w zeszłym roku?');
    await page.locator('#global-search').press('Enter');
    const result = page.locator('.assistant-result.answer');
    await expect(result).toBeVisible();
    await expect(result).toContainText(/Najemcy:/);
    await expect(result).toContainText(/było [1-9]/);
  } finally {
    await cleanupPaymentFixture(request, fixture);
  }
});

test('topbar command bar matches inflected property names', async ({ page }) => {
  await page.goto('/#dashboard');
  await page.locator('#global-search').fill('ilu miałem najemców na Kościelnej w zeszłym roku?');
  await page.locator('#global-search').press('Enter');
  const result = page.locator('.assistant-result.answer');
  await expect(result).toBeVisible();
  await expect(result).toContainText(/Kościelna|Koscielna/);
  await expect(result).not.toContainText('Nie znalazłem nieruchomości');
});

test('topbar command bar summarizes property income by year', async ({ page }) => {
  await page.goto('/#dashboard');
  await page.locator('#global-search').fill('podaj sumę dochodów z chrobrego za 2025 r.');
  await page.locator('#global-search').press('Enter');
  const result = page.locator('.assistant-result.answer');
  await expect(result).toBeVisible();
  await expect(result).toContainText(/Chrobrego/i);
  await expect(result).toContainText(/2025/);
  await expect(result).toContainText(/Wpłaty|przychód|dochód/i);
  await expect(result).not.toContainText('Wynik netto maj 2026');
});

test('topbar command bar explains finance result drivers', async ({ page }) => {
  await page.goto('/#dashboard');
  await page.locator('#global-search').fill('dlaczego wynik w maju 2026?');
  await page.locator('#global-search').press('Enter');
  const result = page.locator('.assistant-result.answer');
  await expect(result).toBeVisible();
  await expect(result).toContainText('Wyjaśnienie wyniku');
  await expect(result).toContainText('Główne czynniki');
  await expect(result).toContainText('Marża');
});

test('topbar command bar answers portfolio calculation commands', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__ai_portfolio_calculation', { status: 'pending' });
  try {
    await page.goto('/#dashboard');
    await page.locator('#global-search').fill('podaj brakujące wpłaty w tym miesiącu');
    await page.locator('#global-search').press('Enter');
    const result = page.locator('.assistant-result.answer');
    await expect(result).toContainText('Brakujące wpłaty');
    await expect(result).toContainText('oczekiwano');
    await page.locator('#m-close').click();

    await page.locator('#global-search').fill('ile zapłaciłem czynszu i mediów od początku roku');
    await page.locator('#global-search').press('Enter');
    await expect(result).toContainText('Zapłacony czynsz i media');
    await expect(result).toContainText('Czynsz:');
    await expect(result).toContainText('media:');
  } finally {
    await cleanupPaymentFixture(request, fixture);
  }
});

test('topbar command bar explains margin in plain language', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__ai_margin_plain', {
    period: '2026-05',
    status: 'paid',
    totalPaid: 1555,
  });
  try {
    await page.goto('/#dashboard');
    await page.locator('#global-search').fill(`jak liczysz marżę dla ${fixture.name} za maj 2026?`);
    await page.locator('#global-search').press('Enter');
    const result = page.locator('.assistant-result.answer');
    await expect(result).toBeVisible();
    await expect(result).toContainText('Marża netto');
    await expect(result).toContainText('z każdej 1 zł');
    await expect(result).toContainText('Rachunek:');
  } finally {
    await cleanupPaymentFixture(request, fixture);
  }
});

test('topbar command bar shows range data quality audit', async ({ page }) => {
  await page.goto('/#dashboard');
  await page.locator('#global-search').fill('sprawdź czy dane są kompletne za 2026 r.');
  await page.locator('#global-search').press('Enter');
  const result = page.locator('.assistant-result');
  await expect(result).toBeVisible();
  await expect(result).toContainText('Kontrola jakości danych');
  await expect(result).toContainText('Nieruchomości z brakującymi miesiącami wpływów');
});

test('topbar command bar renders annual AI summary', async ({ page }) => {
  await page.goto('/#dashboard');
  await page.locator('#global-search').fill('zrób podsumowanie 2026');
  await page.locator('#global-search').press('Enter');
  const result = page.locator('.assistant-result.answer');
  await expect(result).toBeVisible();
  await expect(result).toContainText('Podsumowanie');
  await expect(result).toContainText('marża');
});

test('topbar command bar previews audit task creation', async ({ page }) => {
  await page.goto('/#dashboard');
  await page.locator('#global-search').fill('utwórz zadania z audytu 2026');
  await page.locator('#global-search').press('Enter');
  const result = page.locator('.assistant-result.ready');
  await expect(result).toBeVisible();
  await expect(result).toContainText('Utworzyć zadania z audytu?');
  await expect(page.getByRole('button', { name: 'Dodaj zadania' })).toBeVisible();
});

test('mobile topbar keeps AI command bar visible and usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#dashboard');
  await expect(page.getByText('Przychód miesiąca')).toBeVisible();
  const topbar = page.locator('#topbar');
  await expect(topbar).toBeVisible();
  const box = await topbar.boundingBox();
  expect(box).not.toBeNull();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.height).toBeGreaterThan(100);
  expect(box.height).toBeLessThanOrEqual(130);
  const searchWrap = page.locator('.topbar-search');
  const searchBox = await searchWrap.boundingBox();
  expect(searchBox).not.toBeNull();
  expect(searchBox.width).toBeGreaterThan(300);
  expect(searchBox.height).toBeGreaterThan(30);
  const titleBox = await page.locator('.topbar-left').boundingBox();
  const rightBox = await page.locator('#topbar-actions').boundingBox();
  expect(titleBox).toBeNull();
  expect(rightBox).not.toBeNull();
  expect(Math.abs(rightBox.y - searchBox.y)).toBeLessThanOrEqual(8);
  const actionBoxes = await page.locator('#topbar-actions .tb-btn:visible').evaluateAll((buttons) =>
    buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    }),
  );
  for (const actionBox of actionBoxes) {
    expect(actionBox.left).toBeGreaterThanOrEqual(0);
    expect(actionBox.right).toBeLessThanOrEqual(390);
  }
  const mobilePeriodControls = page.locator('#mobile-period-controls');
  await expect(mobilePeriodControls).toBeVisible();
  const mobilePeriodButton = mobilePeriodControls.getByRole('button', { name: 'Wybierz miesiąc' });
  const currentPeriod = await mobilePeriodButton.textContent();
  await mobilePeriodControls.getByRole('button', { name: 'Poprzedni miesiąc' }).click();
  await expect(mobilePeriodButton).not.toHaveText(currentPeriod || '');
  await mobilePeriodControls.getByRole('button', { name: 'Następny miesiąc' }).click();
  await expect(mobilePeriodButton).toHaveText(currentPeriod || '');
  const search = page.locator('#global-search');
  await expect(search).toBeVisible();
  await expect(search).toHaveJSProperty('tagName', 'TEXTAREA');
  await expect(page.locator('#voice-command')).toBeVisible();
  await search.fill('ile wynosi podatek za ten miesiąc?');
  await search.press('Enter');
  await expect(page.locator('.assistant-result.answer')).toContainText(/Podatek za/);
});

test('command bar expands long commands and Ctrl+K focuses it', async ({ page }) => {
  await page.goto('/#dashboard');
  const search = page.locator('#global-search');
  await page.locator('body').press('Control+K');
  await expect(search).toBeFocused();

  const longCommand =
    'podsumuj wpłaty z tego miesiąca, podaj brakującą kwotę, czynsz, media i krótko wyjaśnij najważniejsze różnice ';
  await search.fill(longCommand.repeat(4));
  const dimensions = await search.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    topbarHeight: element.closest('#topbar').getBoundingClientRect().height,
  }));
  expect(dimensions.clientHeight).toBeGreaterThan(18);
  expect(dimensions.scrollHeight).toBeLessThanOrEqual(dimensions.clientHeight + 1);
  expect(dimensions.topbarHeight).toBeGreaterThan(60);

  await search.press('Shift+Enter');
  await expect(search).toHaveValue(new RegExp(`\\n$`));
});

test('AI voice dictation fills command bar on desktop and mobile', async ({ page }) => {
  await page.addInitScript(() => {
    class FakeSpeechRecognition {
      constructor() {
        this.lang = '';
        this.continuous = false;
        this.interimResults = false;
        this.maxAlternatives = 1;
      }
      start() {
        this.onstart && this.onstart();
        setTimeout(() => {
          const result = [{ transcript: 'kto zalega z płatnościami' }];
          result.isFinal = true;
          this.onresult && this.onresult({ resultIndex: 0, results: [result] });
          this.onend && this.onend();
        }, 10);
      }
      stop() {
        this.onend && this.onend();
      }
    }
    window.SpeechRecognition = FakeSpeechRecognition;
    window.webkitSpeechRecognition = FakeSpeechRecognition;
  });

  await page.goto('/#dashboard');
  await page.locator('#voice-command').click();
  await expect(page.locator('#global-search')).toHaveValue('kto zalega z płatnościami');
  await expect(page.locator('#voice-command')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.assistant-result')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#dashboard');
  await expect(page.locator('#voice-command')).toBeVisible();
  await page.locator('#voice-command').click();
  await expect(page.locator('#global-search')).toHaveValue('kto zalega z płatnościami');
  await expect(page.locator('.assistant-result')).toHaveCount(0);
});

test('topbar command bar navigates to filtered payments', async ({ page }) => {
  await page.goto('/#dashboard');
  await page.locator('#global-search').fill('pokaż tylko zaległości');
  await page.locator('#global-search').press('Enter');
  await expect(page).toHaveURL(/#platnosci$/);
  await expect(page.locator('[data-pf="overdue"]')).toHaveClass(/on/);
});

test('topbar command bar opens report answer popup', async ({ page }) => {
  await page.goto('/#dashboard');
  await page.locator('#global-search').fill('ile zarobiłem netto w tym miesiącu?');
  await page.locator('#global-search').press('Enter');
  const result = page.locator('.assistant-result.answer');
  await expect(result).toBeVisible();
  await expect(result).toContainText(/Wynik netto|Netto właściciel|Dochód netto właściciela/);
});

test('AI result popup view and close buttons work', async ({ page }) => {
  await page.goto('/#dashboard');
  await page.locator('#global-search').fill('ile zarobiłem netto w tym miesiącu?');
  await page.locator('#global-search').press('Enter');
  await expect(page.locator('.assistant-result.answer')).toBeVisible();
  await expect(page.locator('#assistant-navigate')).toBeVisible();
  await page.locator('#assistant-navigate').click();
  await expect(page).toHaveURL(/#raporty$/);
  await expect(page.locator('#modal-root .modal')).toHaveCount(0);

  await page.locator('#global-search').fill('zrób podsumowanie 2026');
  await page.locator('#global-search').press('Enter');
  await expect(page.locator('.assistant-result.answer')).toBeVisible();
  await page.locator('#m-close').click();
  await expect(page.locator('#modal-root .modal')).toHaveCount(0);
});

test('topbar command bar answers unit ranking', async ({ page }) => {
  await page.goto('/#dashboard');
  await page.locator('#global-search').fill('który pokój przynosi najwięcej w tym roku?');
  await page.locator('#global-search').press('Enter');
  const result = page.locator('.assistant-result.answer');
  await expect(result).toBeVisible();
  await expect(result).toContainText(/Ranking lokali|Najwyżej/);
});

test('topbar command bar answers overdue payments question', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__ui_ai_zalega', { status: 'overdue' });
  try {
    await page.goto('/#dashboard');
    await page.locator('#global-search').fill('kto zalega z płatnościami?');
    await page.locator('#global-search').press('Enter');
    const result = page.locator('.assistant-result.answer');
    await expect(result).toBeVisible();
    await expect(result).toContainText(/Zaległości|zaległ/);
    await expect(page.getByText(fixture.name).first()).toBeVisible();
  } finally {
    await request.delete(`/api/payments/${fixture.paymentId}`).catch(() => {});
    await request.delete(`/api/tenants/${fixture.tenantId}`).catch(() => {});
    await request.delete(`/api/units/${fixture.unitId}`).catch(() => {});
    await request.delete(`/api/properties/${fixture.propertyId}`).catch(() => {});
  }
});

test('topbar command bar creates a task after confirmation', async ({ page, request }) => {
  await page.goto('/#dashboard');
  await page.locator('#global-search').fill('dodaj zadanie sprawdzić test command bar');
  await page.locator('#global-search').press('Enter');
  await expect(page.getByText('Dodać zadanie?')).toBeVisible();
  await page.locator('#assistant-execute').click();
  await expect(page.getByText(/Dodano zadanie/)).toBeVisible();
  const tasks = await request.get('/api/tasks?status=open');
  expect(tasks.ok()).toBeTruthy();
  const task = (await tasks.json()).find((t) => String(t.title || '').includes('sprawdzić test command bar'));
  expect(task).toBeTruthy();
  await request.delete(`/api/tasks/${task.id}`).catch(() => {});
});

test('settings exposes guarded excel import controls', async ({ page }) => {
  await page.goto('/#ustawienia');
  await expect(page.getByText('Import danych z Excela')).toBeVisible();
  await expect(page.getByText('AI aliasy')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dodaj alias' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sprawdź import' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Importuj zapis' })).toBeDisabled();
});

test('payments table becomes readable cards on phone width', async ({ page, request }) => {
  const fixture = await createPaymentFixture(request, '__mobile_payment');
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#platnosci');
    await expect(page.locator('#mobile-nav')).toBeVisible();
    await expect(page.locator('#mobile-nav .mobile-nav-item.act')).toContainText('Płatności');

    await expect(page.locator('#mobile-nav .mobile-nav-item')).toHaveCount(5);
    await page.locator('#mobile-nav [data-more]').click();
    await page.getByRole('button', { name: /Raport właścicielski/ }).click();
    await expect(page).toHaveURL(/#raporty$/);
    await expect(page.locator('#mobile-nav [data-more]')).toHaveClass(/act/);

    await page.locator('#mobile-nav .mobile-nav-item[data-view="platnosci"]').click();
    await expect(page.getByText(fixture.name).first()).toBeVisible();

    const table = page.locator('table.t-responsive').first();
    await expect(table).toBeVisible();
    await expect(page.locator('td[data-label="Najemca"]').first()).toBeVisible();
    await expect(page.locator('td[data-label="Razem bez kar"]').first()).toBeVisible();
    const metrics = await page.evaluate(() => {
      const content = document.querySelector('.content');
      return {
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        contentWidth: content ? content.scrollWidth : 0,
        contentClient: content ? content.clientWidth : 0,
        bodyFont: Number.parseFloat(getComputedStyle(document.body).fontSize),
      };
    });
    expect(metrics.documentWidth).toBeLessThanOrEqual(metrics.viewportWidth + 1);
    expect(metrics.contentWidth).toBeLessThanOrEqual(metrics.contentClient + 1);
    expect(metrics.bodyFont).toBeGreaterThanOrEqual(15);
  } finally {
    await cleanupPaymentFixture(request, fixture);
  }
});

test('mobile navigation and automation center prioritize frequent actions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#dashboard');
  const items = page.locator('#mobile-nav .mobile-nav-item');
  await expect(items).toHaveCount(5);
  await expect(items.nth(0)).toContainText('Dashboard');
  await expect(items.nth(1)).toContainText('Płatności');
  await expect(items.nth(2)).toContainText('Bank');
  await expect(items.nth(4)).toContainText('Więcej');

  await items.nth(4).click();
  await expect(page.locator('.mobile-more-modal')).toBeVisible();
  await page.getByRole('button', { name: /Ustawienia i AI/ }).click();
  await expect(page).toHaveURL(/#ustawienia$/);
  await expect(page.getByText('Bezpieczne automatyzacje AI')).toBeVisible();
  await expect(page.getByText('biała lista akcji')).toBeVisible();

  const metrics = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    topbarHeight: document.querySelector('#topbar')?.getBoundingClientRect().height || 0,
  }));
  expect(metrics.documentWidth).toBeLessThanOrEqual(metrics.viewportWidth + 1);
  expect(metrics.topbarHeight).toBeLessThanOrEqual(130);
});

test('booking a receipt keeps the current scroll position', async ({ page, request }) => {
  const fixtures = [];
  try {
    for (let i = 0; i < 14; i += 1) {
      fixtures.push(await createPaymentFixture(request, `__scroll_payment_${i}`));
    }

    await page.setViewportSize({ width: 900, height: 600 });
    await page.goto('/#platnosci');

    const checkbox = page.locator(`button.pay-chk[data-pay-id="${fixtures[fixtures.length - 1].paymentId}"]`);
    await checkbox.scrollIntoViewIfNeeded();

    const before = await page.evaluate(() => document.querySelector('.content')?.scrollTop || 0);
    expect(before).toBeGreaterThan(0);

    await checkbox.click();
    await page.locator('#m-form [name="amount"]').fill('100');
    await page.locator('#m-submit').click();
    await expect(page.getByText('Zaksięgowano wpłatę')).toBeVisible();

    const after = await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              resolve(document.querySelector('.content')?.scrollTop || 0);
            }),
          );
        }),
    );
    expect(after).toBeGreaterThan(before - 40);
  } finally {
    for (const fixture of fixtures.reverse()) {
      await cleanupPaymentFixture(request, fixture);
    }
  }
});

test('tablet views keep large tables inside the app shell', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/#raporty');
  await expect(page.locator('#unit-breakdown .ch-title')).toContainText('Rozliczenie lokali');
  await expect(page.locator('#unit-breakdown table')).toBeVisible();

  const overflow = await page.evaluate(() => {
    const content = document.querySelector('.content');
    return {
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      contentWidth: content ? content.scrollWidth : 0,
      contentClient: content ? content.clientWidth : 0,
    };
  });
  expect(overflow.documentWidth).toBeLessThanOrEqual(overflow.viewportWidth + 1);
  expect(overflow.contentWidth).toBeLessThanOrEqual(overflow.contentClient + 1);
});

test('property deletion is safe for a name containing quotes and HTML', async ({ page, request }) => {
  const name = `__xss_property_${Date.now()} \" onmouseover=\"window.__xssTriggered=true\" <img>`;
  const created = await request.post('/api/properties', {
    data: { name, district: 'Security', type: 'mieszkanie' },
  });
  expect(created.ok()).toBeTruthy();
  const property = await created.json();
  try {
    await page.addInitScript(() => {
      window.__xssTriggered = false;
    });
    await page.goto('/#nieruchomosci');
    const card = page.locator('.gc').filter({ hasText: name }).first();
    await expect(card).toBeVisible();
    expect(
      await card.locator('button.icon-btn.danger').evaluate((button) => button.hasAttribute('onclick')),
    ).toBe(false);
    const injectedHandlers = await page.locator('[onmouseover]').count();
    expect(injectedHandlers).toBe(0);
    expect(await page.evaluate(() => window.__xssTriggered)).toBe(false);

    await card.locator('button.icon-btn.danger').click();
    await expect(page.getByRole('dialog', { name: 'Usuń nieruchomość' })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Usuń nieruchomość', exact: true }).click();
    await expect.poll(async () => (await request.get(`/api/properties/${property.id}`)).status()).toBe(404);
  } finally {
    await request.delete(`/api/properties/${property.id}`).catch(() => {});
  }
});

for (const width of [1440, 390]) {
  test(`audit: receipt history, closing, arrears and cash dates at ${width}px`, async ({
    page,
    request,
  }, testInfo) => {
    const fixtures = [];
    try {
      for (let i = 0; i < 3; i++)
        fixtures.push(await createPaymentFixture(request, '__audit_' + i, { period: '2025-11' }));
      const [first, second, third] = fixtures;
      for (const [fixture, amount] of [
        [first, 1275],
        [second, 230],
        [third, 120],
      ]) {
        expect(
          (
            await request.put('/api/payments/' + fixture.paymentId, {
              data: { rent_amount: amount - 25, media_amount: 0, other_amount: 25 },
            })
          ).ok(),
        ).toBeTruthy();
      }
      const data = { amount: 400, received_on: '2025-12-02', request_key: randomUUID() };
      expect(
        (await request.post('/api/payments/' + first.paymentId + '/receipts', { data })).ok(),
      ).toBeTruthy();
      expect(
        (await request.post('/api/payments/' + first.paymentId + '/receipts', { data })).ok(),
      ).toBeTruthy();
      expect(
        (
          await request.post('/api/payments/' + first.paymentId + '/receipts', {
            data: { ...data, amount: 401 },
          })
        ).status(),
      ).toBe(409);
      for (const received_on of ['2025-02-30', 'nonsense']) {
        expect(
          (
            await request.post('/api/payments/' + first.paymentId + '/receipts', {
              data: { ...data, request_key: randomUUID(), received_on },
            })
          ).status(),
        ).toBe(400);
      }
      for (const action of ['toggle-paid', 'mark-paid']) {
        expect((await request.put('/api/payments/' + first.paymentId + '/' + action)).status()).toBe(409);
      }
      expect(
        (await request.put('/api/payments/' + first.paymentId, { data: { total_paid: 1275 } })).status(),
      ).toBe(409);
      await request.put('/api/payments/' + first.paymentId, { data: { status: 'paid' } });
      await request.post('/api/payments/approve-month', { data: { period: '2025-11' } });
      const payment = await (await request.get('/api/payments/' + first.paymentId)).json();
      expect(payment.total_paid).toBe(400);
      expect(payment.balance).toBe(875);
      expect(payment.status).toBe('overdue');
      expect(payment.closed_at).toBeTruthy();
      expect(
        (await (await request.get('/api/payments/' + first.paymentId + '/entries')).json()).map(
          (e) => e.amount,
        ),
      ).toEqual([400]);
      const dash = await (await request.get('/api/dashboard?period=2025-11')).json();
      expect(dash.alerts.overdue_amount).toBe(1225);
      expect(dash.alerts.overdue_count).toBe(3);
      const november = await (await request.get('/api/reports?period=2025-11')).json();
      const december = await (await request.get('/api/reports?period=2025-12')).json();
      expect(november.totals.revenue).toBe(400);
      expect(november.cash_flow.received).toBe(0);
      expect(december.totals.revenue).toBe(0);
      expect(december.cash_flow.received).toBe(400);
      await request.put('/api/tenants/' + first.tenantId, { data: { name: 'Nowe nazwisko' } });
      const report = await (await request.get('/api/reports?period=2025-11')).json();
      expect(report.per_unit.find((row) => row.payment_id === first.paymentId).tenant_name).toBe(first.name);
      const csv = await (await request.get('/api/export/payments.csv?period=2025-11')).text();
      expect(csv).toContain(first.name);
      expect(csv).toContain('overdue');
      expect(csv).toContain('875');
      const cashCsv = await (await request.get('/api/export/receipts.csv?period=2025-12')).text();
      expect(cashCsv).toContain('2025-12-02,2025-11');
      expect((await request.delete('/api/payments/' + first.paymentId)).status()).toBe(409);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/#platnosci');
      await page.evaluate(async () => {
        State.period = '2025-11';
        State.paymentsFilter = 'all';
        State.paymentsQ = '';
        await render();
      });
      const button = page.locator('[data-pay-id="' + first.paymentId + '"]');
      await button.click();
      await expect(page.locator('#m-form [name="history"]')).toHaveValue(/400/);
      await page.locator('#m-form [name="amount"]').fill('100');
      await page.locator('#m-form [name="received_on"]').fill('2025-12-03');
      await page.screenshot({ path: testInfo.outputPath('receipt-audit-' + width + '.png') });
      await page.locator('#m-submit').click();
      await expect(page.locator('#m-form')).toHaveCount(0);
      expect((await (await request.get('/api/payments/' + first.paymentId)).json()).total_paid).toBe(500);
      await page.goto('/#raporty');
      await expect(page.getByText('Wpływy według daty otrzymania', { exact: false })).toBeVisible();
      const basis = page.locator('.report-basis');
      expect(await basis.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
      await basis.screenshot({ path: testInfo.outputPath('basis-' + width + '.png') });
      await page.screenshot({
        path: testInfo.outputPath('cash-report-audit-' + width + '.png'),
        fullPage: true,
      });
    } finally {
      for (const fixture of fixtures) await cleanupPaymentFixture(request, fixture);
    }
  });
}

test('turnover preview retains both contracts and allocates one set of unit costs', async ({ request }) => {
  const fixture = await createPaymentFixture(request, '__turnover_preview', { period: '2025-01' });
  const tenant = await (
    await request.post('/api/tenants', { data: { name: '__turnover_second', status: 'active' } })
  ).json();
  const contracts = [];
  const createdPayments = [];
  try {
    for (const [tenant_id, start_date, end_date] of [
      [fixture.tenantId, '2025-11-01', '2025-11-15'],
      [tenant.id, '2025-11-16', '2025-11-30'],
    ]) {
      const response = await request.post('/api/contracts', {
        data: {
          tenant_id,
          unit_id: fixture.unitId,
          start_date,
          end_date,
          rent: 1200,
          media_advance: 300,
          pay_by_day: 10,
          status: 'ended',
        },
      });
      expect(response.ok()).toBeTruthy();
      contracts.push((await response.json()).id);
    }
    const preview = await (
      await request.post('/api/payments/preview-month', { data: { period: '2025-11' } })
    ).json();
    const items = preview.items.filter((item) => item.unit_id === fixture.unitId);
    expect(items).toHaveLength(2);
    expect(items.map((item) => item.rent_amount + item.media_amount)).toEqual([750, 750]);
    expect(items.every((item) => item.prorated && contracts.includes(item.contract_id))).toBeTruthy();
    expect(
      await (await request.get('/api/payments?period=2025-11&unit_id=' + fixture.unitId)).json(),
    ).toHaveLength(0);
    await request.post('/api/payments/generate-month', { data: { period: '2025-11' } });
    const rows = await (await request.get('/api/payments?period=2025-11&unit_id=' + fixture.unitId)).json();
    createdPayments.push(...rows.map((row) => row.id));
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.contract_id).sort()).toEqual(contracts.sort());
    const repeat = await (
      await request.post('/api/payments/generate-month', { data: { period: '2025-11' } })
    ).json();
    expect(repeat.created).toBe(0);
    const expense = await (
      await request.post('/api/expenses', {
        data: {
          unit_id: fixture.unitId,
          property_id: fixture.propertyId,
          amount: 25.55,
          category: 'inne',
          date: '2025-11-03',
        },
      })
    ).json();
    try {
      const report = await (await request.get('/api/reports?period=2025-11')).json();
      const unitRows = report.per_unit.filter((row) => row.unit_id === fixture.unitId);
      expect(Math.round(unitRows.reduce((sum, row) => sum + row.expenses, 0) * 100)).toBe(
        Math.round(report.properties.find((row) => row.id === fixture.propertyId).expenses * 100),
      );
    } finally {
      await request.delete('/api/expenses/' + expense.id);
    }
  } finally {
    for (const id of createdPayments) purgeTestPayment(id);
    for (const id of contracts) await request.delete('/api/contracts/' + id);
    await request.delete('/api/tenants/' + tenant.id);
    await cleanupPaymentFixture(request, fixture);
  }
});

test('property selector filters the unit table and footer without replacing portfolio totals', async ({
  page,
  request,
}) => {
  const f = await createPaymentFixture(request, 'filter', { totalPaid: 500 });
  try {
    await page.goto('/#raporty');
    const table = page.locator('#unit-breakdown');
    await expect(table.locator('tbody tr')).not.toHaveCount(1);
    const card = page.locator('[data-rp="' + f.propertyId + '"]');
    await card.press('Enter');
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await expect(table.locator('tbody')).toContainText(f.name);
    await expect(table.locator('tfoot')).toContainText('500 zł');
    await expect(table.locator('tfoot td:last-child')).toHaveText(
      await table.locator('tbody td:last-child').innerText(),
    );
    await page.locator('[data-rp="all"]').click();
    expect(await table.locator('tbody tr').count()).toBeGreaterThan(1);
  } finally {
    await cleanupPaymentFixture(request, f);
  }
});

for (const width of [390, 1280]) {
  test(
    'receipt form validates and prevents duplicate submission at ' + width + 'px',
    async ({ page, request }, testInfo) => {
      const f = await createPaymentFixture(request, '__receipt', { totalPaid: 500 });
      let release;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      try {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/#dashboard');
        const trigger = page.locator('button.pay-chk[data-pay-id="' + f.paymentId + '"]');
        await trigger.focus();
        await trigger.click();
        const dialog = page.getByRole('dialog', { name: 'Zaksięguj wpłatę' });
        await expect(dialog).toContainText(f.name);
        await expect(dialog).toContainText(/1\s?055,00 zł/);
        await expect(dialog.getByLabel('Historia wpłat')).not.toBeEditable();
        await dialog.getByRole('button', { name: 'Zamknij okno' }).focus();
        await page.keyboard.press('Shift+Tab');
        const submit = dialog.getByRole('button', { name: 'Zaksięguj wpłatę' });
        await expect(submit).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
        await trigger.click();
        let calls = 0;
        await page.route('**/api/payments/' + f.paymentId + '/receipts', async (route) => {
          calls++;
          if (calls === 1)
            return route.fulfill({
              status: 400,
              json: { error: 'validation_error', issues: [{ path: ['amount'] }] },
            });
          await gate;
          await route.continue();
        });
        const amount = dialog.getByLabel(/Kwota wpłaty/);
        await amount.fill('0');
        await submit.click();
        await expect(amount).toHaveAttribute('aria-invalid', 'true');
        await expect(amount).toBeFocused();
        expect(calls).toBe(0);
        expect(
          await dialog.locator('.modal-body').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        ).toBeTruthy();
        await page.screenshot({ path: testInfo.outputPath('receipt-form-' + width + '.png') });
        await amount.fill('22');
        await amount.press('Enter');
        await expect(dialog.getByRole('alert')).toContainText('Sprawdź');
        await expect(amount).toHaveValue('22');
        await amount.fill('22.50');
        await submit.click();
        await expect(dialog.locator('#m-submit')).toBeDisabled();
        await page.keyboard.press('Escape');
        await dialog.locator('form').evaluate((el) => el.requestSubmit());
        await expect(dialog).toBeVisible();
        release();
        await expect(dialog).toHaveCount(0);
        expect(calls).toBe(2);
        expect((await (await request.get('/api/payments/' + f.paymentId)).json()).total_paid).toBe(522.5);
      } finally {
        release();
        await cleanupPaymentFixture(request, f);
      }
    },
  );
}
