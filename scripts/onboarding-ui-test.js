'use strict';

const fs = require('fs');
const path = require('path');
const { chromium, expect } = require('@playwright/test');

// Called by the auth smoke suite against its isolated, authenticated server.
module.exports = async function checkOnboarding(base, adminCookie) {
  const adminHeaders = { Cookie: adminCookie, 'Content-Type': 'application/json' };
  const browser = await chromium.launch();
  const screenshots = path.join(__dirname, '..', 'playwright-report', 'onboarding');
  fs.mkdirSync(screenshots, { recursive: true });
  const createdIds = [];
  try {
    for (const width of [1440, 390]) {
      const username = `wizard_${width}_${Date.now()}`;
      const created = await fetch(`${base}/api/admin/users`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ username, password: 'wizard-secret-pass', role: 'user' }),
      });
      expect(created.status).toBe(201);
      const user = await created.json();
      createdIds.push(user.id);
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      try {
        const login = await context.request.post(`${base}/api/auth/login`, {
          data: { username, password: 'wizard-secret-pass' },
        });
        expect(login.ok()).toBeTruthy();
        const status = () =>
          context.request.get(`${base}/api/onboarding`).then((response) => response.json());
        expect((await status()).auto_open).toBe(true);
        const page = await context.newPage();
        await page.goto(`${base}/#dashboard`);
        const wizard = page.locator('.onboarding-modal');
        const openAccount = async () => {
          if (width < 720) {
            await page.locator('#mobile-nav [data-more]').click();
            await page.locator('#mobile-account').click();
          } else await page.locator('#account-btn').click();
        };
        await expect(wizard).toBeVisible();
        await expect(wizard.locator('h2')).toContainText('Nieruchomość');
        await wizard.screenshot({
          path: path.join(screenshots, `onboarding-start-${width}.png`),
        });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(
          true,
        );
        await page.locator('#onboarding-next').click();
        await expect(wizard.locator('h2')).toContainText('Krok 1');
        expect((await status()).counts.properties).toBe(0);
        await page.getByLabel('Nazwa nieruchomości', { exact: true }).fill(`Kreator test ${username}`);
        await page.getByLabel('Adres', { exact: true }).fill('Testowa 1');
        await page.locator('#onboarding-next').click();
        await expect(wizard.locator('h2')).toContainText('Krok 2');
        await page.getByLabel('Czynsz bazowy [PLN]', { exact: true }).fill('1500');
        await page.getByLabel('Media bazowo [PLN]', { exact: true }).fill('300');
        let rejectProgress = true;
        await page.route('**/api/onboarding', async (route) => {
          if (
            route.request().method() === 'PUT' &&
            route.request().postDataJSON().step === 3 &&
            rejectProgress
          ) {
            rejectProgress = false;
            await route.fulfill({ status: 500, json: { error: 'Test zapisu postępu' } });
          } else await route.continue();
        });
        await page.locator('#onboarding-next').click();
        await expect(page.locator('#onboarding-error')).toContainText('Test zapisu postępu');
        expect((await status()).counts.units).toBe(1);
        await page.locator('#onboarding-next').click();
        await expect(wizard.locator('h2')).toContainText('Krok 3');
        await page.unroute('**/api/onboarding');
        await page.locator('#onboarding-pause').click();
        await expect(wizard).toHaveCount(0);
        expect((await status()).state.status).toBe('paused');
        await page.reload();
        await expect(page.getByText('Przychód miesiąca')).toBeVisible();
        await expect(wizard).toHaveCount(0);
        await openAccount();
        await page.getByRole('button', { name: 'Kreator konfiguracji', exact: true }).click();
        await expect(wizard.locator('h2')).toContainText('Krok 3');
        await page.locator('#onboarding-back').click();
        await expect(page.getByLabel('Czynsz bazowy [PLN]', { exact: true })).toHaveValue('1500');
        await page.locator('#onboarding-next').click();
        await expect(wizard.locator('h2')).toContainText('Krok 3');
        expect((await status()).counts.units).toBe(1);
        await page.getByLabel('Imię i nazwisko najemcy', { exact: true }).fill('Jan Początkowy');
        await page.getByLabel('Email (opcjonalnie)', { exact: true }).fill('jan@example.test');
        await page.locator('#onboarding-next').click();
        await expect(wizard.locator('h2')).toContainText('Krok 4');
        await page.getByLabel('Data rozpoczęcia', { exact: true }).fill('2026-01-01');
        await page.getByLabel('Status umowy', { exact: true }).selectOption('active');
        await page.locator('#onboarding-next').click();
        await expect(wizard.locator('h2')).toContainText('Krok 5');
        await page.reload();
        await expect(wizard.locator('h2')).toContainText('Krok 5');
        await page.getByLabel('Pierwszy miesiąc rozliczenia', { exact: true }).fill('2099-12');
        await page.locator('#onboarding-next').click();
        await expect(wizard.locator('h2')).toContainText('Konfiguracja zapisana');
        const saved = await status();
        expect(saved.counts).toMatchObject({
          properties: 1,
          units: 1,
          tenants: 1,
          contracts: 1,
          payments: 1,
        });
        const payments = await (await context.request.get(`${base}/api/payments?period=2099-12`)).json();
        expect(payments[0]).toMatchObject({
          status: 'pending',
          rent_amount: 1500,
          media_amount: 300,
          total_paid: 0,
        });
        const anotherState = await fetch(`${base}/api/onboarding`, { headers: { Cookie: adminCookie } });
        expect(anotherState.status).toBe(403);
        // Another account cannot select this user's saved property in its wizard.
        if (createdIds.length > 1) {
          const otherProperty = await fetch(`${base}/api/properties`, {
            headers: { Cookie: adminCookie },
          }).then((response) => response.json());
          const foreign = otherProperty.find((property) => property.owner_user_id === createdIds[0]);
          const rejected = await context.request.put(`${base}/api/onboarding`, {
            data: { ...saved.state, property_id: foreign.id },
          });
          expect(rejected.status()).toBe(404);
          expect((await status()).state.property_id).toBe(saved.state.property_id);
        }
        await wizard.screenshot({
          path: path.join(screenshots, `onboarding-finish-${width}.png`),
        });
        await page.locator('#onboarding-next').click();
        await expect(wizard).toHaveCount(0);
        await page.reload();
        await expect(page.getByText('Przychód miesiąca')).toBeVisible();
        await expect(wizard).toHaveCount(0);
        expect((await status()).state.status).toBe('completed');
        // Reopening, going back and generating the same month is safe.
        await openAccount();
        await page.getByRole('button', { name: 'Kreator konfiguracji', exact: true }).click();
        await expect(wizard.locator('h2')).toContainText('Konfiguracja zapisana');
        await page.locator('#onboarding-back').click();
        await page.getByLabel('Pierwszy miesiąc rozliczenia', { exact: true }).fill('2099-12');
        await page.locator('#onboarding-next').click();
        await expect(wizard.locator('h2')).toContainText('Konfiguracja zapisana');
        expect((await status()).counts.payments).toBe(1);
        await page.locator('#onboarding-next').click();
      } finally {
        await context.close();
      }
    }
    // Vacant property: optional tenant, contract and payments can be skipped.
    const username = `wizard_skip_${Date.now()}`;
    const created = await fetch(`${base}/api/admin/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ username, password: 'wizard-secret-pass' }),
    });
    const user = await created.json();
    createdIds.push(user.id);
    const context = await browser.newContext();
    try {
      await context.request.post(`${base}/api/auth/login`, {
        data: { username, password: 'wizard-secret-pass' },
      });
      await context.request.post(`${base}/api/properties`, {
        data: { name: `Istniejąca nieruchomość ${username}` },
      });
      expect((await (await context.request.get(`${base}/api/onboarding`)).json()).auto_open).toBe(false);
      const page = await context.newPage();
      await page.goto(base);
      const wizard = page.locator('.onboarding-modal');
      await expect(page.getByText('Przychód miesiąca')).toBeVisible();
      await expect(wizard).toHaveCount(0);
      await page.locator('#account-btn').click();
      await page.getByRole('button', { name: 'Kreator konfiguracji', exact: true }).click();
      await expect(wizard).toBeVisible();
      await page.getByLabel('Nazwa nieruchomości', { exact: true }).fill(`Wolny lokal ${username}`);
      await page.locator('#onboarding-next').click();
      await expect(wizard.locator('h2')).toContainText('Krok 2');
      await page.locator('#onboarding-next').click();
      await expect(wizard.locator('h2')).toContainText('Krok 3');
      await page.locator('#onboarding-skip').click();
      await expect(wizard.locator('h2')).toContainText('Krok 5');
      await page.locator('#onboarding-skip').click();
      await expect(wizard.locator('h2')).toContainText('Konfiguracja zapisana');
      await page.locator('#onboarding-next').click();
      const data = await (await context.request.get(`${base}/api/onboarding`)).json();
      expect(data.counts).toMatchObject({ properties: 1, units: 1, tenants: 0, contracts: 0, payments: 0 });
      const units = await (await context.request.get(`${base}/api/units`)).json();
      expect(units[0].status).toBe('vacant');
    } finally {
      await context.close();
    }
    console.log('Onboarding Playwright: desktop, mobile, resume, skips and account isolation OK');
  } finally {
    await browser.close();
    for (const id of createdIds)
      await fetch(`${base}/api/admin/users/${id}`, { method: 'DELETE', headers: adminHeaders });
  }
};
