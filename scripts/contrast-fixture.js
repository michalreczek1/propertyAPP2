'use strict';
const fs = require('fs');
const path = require('path');
async function seed(base, output) {
  const file = path.join(output, 'fixture.json');
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!/^http:\/\/127\.0\.0\.1:8196$/.test(base))
    throw new Error('Synthetic fixture restricted to isolated local review server');
  async function api(route, body, method = 'POST') {
    const response = await fetch(base + '/api' + route, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(route + ': ' + response.status + ' ' + (await response.text()));
    return response.json();
  }
  const now = new Date();
  const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const properties = [],
    units = [],
    tenants = [],
    contracts = [],
    payments = [];
  for (const [name, address] of [
    ['Kamienica testowa', 'ul. Jasna 12, Poznań'],
    ['Apartamenty testowe', 'ul. Parkowa 8, Wrocław'],
  ]) {
    properties.push(
      await api('/properties', {
        name,
        address,
        district: name.includes('Kamienica') ? 'Centrum' : 'Śródmieście',
        type: 'pokoje',
      }),
    );
  }
  const names = [
    'Anna Testowa',
    'Jan Przykładowy',
    'Ewa Testowa',
    'Piotr Przykładowy',
    'Maria Testowa',
    'Adam Przykładowy',
  ];
  for (let i = 0; i < 8; i++) {
    const property = properties[i < 4 ? 0 : 1];
    const unit = await api('/units', {
      property_id: property.id,
      name: `Lokal ${i + 1}`,
      code: `${i < 4 ? 'A' : 'B'}${(i % 4) + 1}`,
      base_rent: 1200 + i * 100,
      base_media: 250,
      area_m2: 18 + i,
      status: 'vacant',
    });
    units.push(unit);
    if (i >= 6) continue;
    const tenant = await api('/tenants', {
      name: names[i],
      email: `test${i}@example.invalid`,
      notes: 'Wyłącznie dane testowe do oceny czytelności.',
      avatar_color: String(i),
    });
    tenants.push(tenant);
    const contract = await api('/contracts', {
      tenant_id: tenant.id,
      unit_id: unit.id,
      start_date: `${now.getFullYear()}-01-01`,
      end_date: `${now.getFullYear() + 1}-12-31`,
      rent: 1200 + i * 100,
      media_advance: 250,
      deposit: 1500,
      pay_by_day: 10,
      status: 'active',
    });
    contracts.push(contract);
    for (let offset = 8; offset >= 0; offset--) {
      const month = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const p = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
      const expected = 1450 + i * 100;
      const total = offset > 0 || i < 2 ? expected : i === 2 ? 400 : 0;
      const payment = await api('/payments', {
        period: p,
        tenant_id: tenant.id,
        unit_id: unit.id,
        due_date: `${p}-${i >= 4 ? String(new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()).padStart(2, '0') : '01'}`,
        rent_amount: 1200 + i * 100,
        media_amount: 250,
        total_paid: total,
        paid_date: total ? `${p}-01` : null,
        status: total >= expected ? 'paid' : total ? 'partial' : 'pending',
        late_fee_amount: i === 3 && offset === 0 ? 50 : 0,
        late_fee_manual: 1,
      });
      if (offset === 0) payments.push(payment);
    }
  }
  for (let offset = 8; offset >= 0; offset--) {
    const month = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const p = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
    await api('/expenses', {
      property_id: properties[0].id,
      category: 'prad',
      amount: 320,
      date: `${p}-05`,
      description: 'Energia elektryczna — lokal testowy',
    });
    await api('/expenses', {
      property_id: properties[1].id,
      category: 'internet',
      amount: 120,
      date: `${p}-05`,
      description: 'Internet — dane testowe',
    });
  }
  for (const [title, priority] of [
    ['Sprawdzić licznik wody', 'high'],
    ['Przygotować protokół', 'med'],
    ['Przegląd instalacji', 'low'],
  ])
    await api('/tasks', {
      title,
      priority,
      due_date: `${period}-15`,
      property_id: properties[0].id,
      status: 'open',
      description: 'Zadanie testowe do porównania widoków.',
    });
  await api('/settings', { 'tax.rate': 8.5, 'tax.koscielna': 0 }, 'PUT');
  const document = new FormData();
  document.append('file', new Blob(['%PDF-1.4\n%%EOF'], { type: 'application/pdf' }), 'umowa-testowa.pdf');
  document.append('name', 'Umowa testowa');
  await fetch(base + `/api/contracts/${contracts[0].id}/documents`, { method: 'POST', body: document });
  const manifest = { period, properties, units, tenants, contracts, payments };
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2));
  return manifest;
}
module.exports = { seed };
