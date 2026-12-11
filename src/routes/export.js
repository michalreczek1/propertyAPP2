'use strict';
const fs = require('fs');
const path = require('path');
const router = require('express').Router();
const PDFDocument = require('pdfkit');
const db = require('../db');
const { statusExpr, balanceExpr } = require('../utils/payment-balance');
const { currentPeriod, periodLabel } = require('../utils/period');
const { fmtPLN } = require('../utils/money');
const { monthlyFinanceSummary, cashFlowForPeriod } = require('../services/finance-summary');
const { canSeeAll, ownerId } = require('../utils/scope');

function csvEscape(v) {
  if (v == null) return '';
  let s = String(v);
  // Excel/LibreOffice interpretują te prefiksy jako formuły. Apostrof jest
  // niewidoczny w komórce i wymusza traktowanie wartości jako tekstu.
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function firstExisting(paths) {
  return paths.find((p) => p && fs.existsSync(p));
}

function pdfFontPaths() {
  const root = path.resolve(__dirname, '..', '..');
  return {
    regular: firstExisting([
      process.env.PDF_FONT_REGULAR,
      path.join(root, 'assets', 'fonts', 'DejaVuSans.ttf'),
      '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
      '/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf',
      '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
      'C:\\Windows\\Fonts\\arial.ttf',
      'C:\\Windows\\Fonts\\segoeui.ttf',
      'C:\\Windows\\Fonts\\calibri.ttf',
    ]),
    bold: firstExisting([
      process.env.PDF_FONT_BOLD,
      path.join(root, 'assets', 'fonts', 'DejaVuSans-Bold.ttf'),
      '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
      '/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf',
      '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
      'C:\\Windows\\Fonts\\arialbd.ttf',
      'C:\\Windows\\Fonts\\segoeuib.ttf',
      'C:\\Windows\\Fonts\\calibrib.ttf',
    ]),
  };
}

function setupPdfFonts(doc) {
  const fonts = pdfFontPaths();
  if (!fonts.regular) {
    return { regular: 'Helvetica', bold: 'Helvetica-Bold' };
  }
  doc.registerFont('AppRegular', fonts.regular);
  doc.registerFont('AppBold', fonts.bold || fonts.regular);
  return { regular: 'AppRegular', bold: 'AppBold' };
}

router.get('/payments.csv', (req, res) => {
  const period = req.query.period || currentPeriod();
  const scoped = !canSeeAll(req);
  const rows = db
    .prepare(
      `
    SELECT pm.period, COALESCE(pm.tenant_name_snapshot, t.name) AS tenant, pr.name AS property, u.name AS unit, u.code,
           pm.due_date, pm.paid_date, pm.rent_amount, pm.media_amount, pm.other_amount,
           COALESCE(pm.late_fee_amount, 0) AS late_fee_amount,
           COALESCE(pm.late_fee_paid, 0) AS late_fee_paid,
           pm.total_paid, ${statusExpr('pm')} AS status, ${balanceExpr('pm')} AS balance, pm.notes
    FROM payments pm
    LEFT JOIN tenants t ON t.id = pm.tenant_id
    LEFT JOIN units u ON u.id = pm.unit_id
    LEFT JOIN properties pr ON pr.id = u.property_id
    LEFT JOIN tenants t2 ON t2.id = pm.tenant_id
    WHERE pm.period = ?
      ${scoped ? 'AND pm.owner_user_id = ?' : ''}
    ORDER BY pr.name, u.code
  `,
    )
    .all(period, ...(scoped ? [ownerId(req)] : []));

  const header = [
    'period',
    'tenant',
    'property',
    'unit',
    'code',
    'due_date',
    'paid_date',
    'rent',
    'media',
    'other',
    'late_fee',
    'late_fee_paid',
    'paid',
    'status',
    'notes',
    'balance',
  ];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.period,
        r.tenant,
        r.property,
        r.unit,
        r.code,
        r.due_date || '',
        r.paid_date || '',
        r.rent_amount,
        r.media_amount,
        r.other_amount,
        r.late_fee_amount,
        r.late_fee_paid,
        r.total_paid,
        r.status,
        r.notes || '',
        r.balance,
      ]
        .map(csvEscape)
        .join(','),
    );
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="payments-${period}.csv"`);
  // BOM dla Excela
  res.send('﻿' + lines.join('\n'));
});

router.get('/receipts.csv', (req, res) => {
  const period = req.query.period || currentPeriod();
  if (req.query.version && !/^[1-9]\d*$/.test(req.query.version))
    return res.status(400).json({ error: 'invalid_report_version' });
  const cash = req.query.version
    ? monthlyFinanceSummary(db, period, req, { version: Number(req.query.version), includeChart: false })
        .cash_flow
    : cashFlowForPeriod(db, period, req);
  const lines = [['received_on', 'charge_period', 'tenant', 'contract_id', 'amount'].join(',')];
  for (const entry of cash.entries) {
    lines.push(
      [entry.received_on, entry.period, entry.tenant_name, entry.contract_id, entry.amount]
        .map(csvEscape)
        .join(','),
    );
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="wplywy-${period}.csv"`);
  res.send('\uFEFF' + lines.join('\n'));
});

router.get('/report.pdf', (req, res) => {
  const period = req.query.period || currentPeriod();
  if (req.query.version && !/^[1-9]\d*$/.test(req.query.version))
    return res.status(400).json({ error: 'invalid_report_version' });
  const summary = monthlyFinanceSummary(db, period, req, {
    version: req.query.version ? Number(req.query.version) : null,
  });
  const ownerCosts = summary.owner_costs;

  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="raport-${period}.pdf"`);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  doc.pipe(res);
  const fonts = setupPdfFonts(doc);

  doc.font(fonts.bold).fontSize(20).text('PropertyApp - Raport miesięczny', { align: 'left' });
  doc.font(fonts.regular).fontSize(12).fillColor('#6b7280').text(periodLabel(period), { align: 'left' });
  doc.moveDown();
  doc.fillColor('#1a1d23');

  doc.font(fonts.bold).fontSize(14).text('Wpływy według daty otrzymania');
  doc
    .font(fonts.regular)
    .fontSize(11)
    .text(`Otrzymano w miesiącu: ${fmtPLN(summary.cash_flow.received)} PLN`);
  doc.text(`Wpłaty bez znanej daty (wszystkie okresy): ${fmtPLN(summary.cash_flow.unknown_date.amount)} PLN`);
  doc.moveDown();
  doc.font(fonts.bold).fontSize(14).text('Rozliczenie według okresu należności');
  doc
    .font(fonts.regular)
    .fontSize(11)
    .text(`Wpłaty na należności tego okresu: ${fmtPLN(summary.revenue.gross)} PLN`);
  doc.text(`  - Wpłaty na czynsz: ${fmtPLN(summary.revenue.rent_paid)} PLN`);
  doc.text(`  - Wpłaty na media: ${fmtPLN(summary.revenue.media)} PLN`);
  doc.text(`  - Wpłaty na inne opłaty: ${fmtPLN(summary.revenue.other_paid || 0)} PLN`);
  doc.text(`Należności bez kar: ${fmtPLN(summary.revenue.expected)} PLN`);
  doc.text(`Pozostało do zapłaty bez kar: ${fmtPLN(summary.settlement.outstanding)} PLN`);
  doc.text(`Nadpłaty: ${fmtPLN(summary.settlement.surplus)} PLN`);
  doc.text(`Koszty: ${fmtPLN(summary.expenses.total)} PLN`);
  if (ownerCosts.management) doc.text(`  - Zarządzanie: ${fmtPLN(ownerCosts.management)} PLN`);
  if (ownerCosts.mortgage_total) doc.text(`  - Kredyty: ${fmtPLN(ownerCosts.mortgage_total)} PLN`);
  doc.text(`Podatek (ryczałt): ${fmtPLN(summary.tax.podatek || 0)} PLN`);
  if (summary.tax.podatek_koscielna)
    doc.text(`Podatek dodatkowy: ${fmtPLN(summary.tax.podatek_koscielna)} PLN`);
  doc.text(`Podatek razem: ${fmtPLN(summary.tax.podatek_suma || 0)} PLN`);
  doc.text(`Netto dla właściciela: ${fmtPLN(summary.net_for_owner)} PLN`, { underline: true });
  doc.moveDown();

  doc.font(fonts.bold).fontSize(14).text('Per nieruchomość');
  doc.font(fonts.regular).fontSize(11);
  for (const p of summary.properties) {
    doc.text(
      `- ${p.name} (${p.district || '-'}): przychód ${fmtPLN(p.revenue)} PLN, koszty ${fmtPLN(p.expenses)} PLN, podatek ${fmtPLN(p.tax)} PLN, netto ${fmtPLN(p.net)} PLN`,
    );
  }

  doc.end();
});

module.exports = router;
