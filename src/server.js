#!/usr/bin/env node
'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const morgan = require('morgan');

const db = require('./db');
const { notFound, errorHandler } = require('./middleware/error');
const { authStatus, installAuth, requireAuth } = require('./middleware/auth');

const { startNotificationScheduler } = require('./services/notifications');
const {
  purgeExpiredAiQueries,
  purgeExpiredAssistantActions,
  purgeExpiredLoginAttempts,
} = require('./services/retention');
const { auditMutation, purgeExpiredAuditLog } = require('./services/audit-log');

const PORT = +(process.env.PORT || 8090);
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.use((_req, res, next) => {
  const styleNonce = crypto.randomBytes(18).toString('base64url');
  res.locals.cspStyleNonce = styleNonce;
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' https://challenges.cloudflare.com",
      `style-src 'self' 'nonce-${styleNonce}' https://fonts.googleapis.com`,
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data:",
      "connect-src 'self' https://challenges.cloudflare.com",
      'frame-src https://challenges.cloudflare.com',
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'self'",
      "form-action 'self'",
    ].join('; '),
  );
  next();
});
app.use(morgan('tiny'));
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));
installAuth(app);

// API
app.get('/health', (_req, res) => {
  // Nie ujawniamy ścieżki ani struktury lokalnej bazy na publicznym endpointcie.
  db.prepare('SELECT 1').get();
  res.json({ ok: true });
});

app.use('/api', requireAuth);
app.use('/api', (_req, _res, next) => {
  require('./utils/rental-lifecycle').syncRentalOccupancy(db);
  next();
});
app.use('/api', auditMutation);
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/properties', require('./routes/properties'));
app.use('/api/units', require('./routes/units'));
app.use('/api/tenants', require('./routes/tenants'));
app.use('/api/contracts', require('./routes/contracts'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/banking', require('./routes/banking'));
app.use('/api/expenses', require('./routes/expenses'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/documents', require('./routes/documents'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/onboarding', require('./routes/onboarding'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/assistant', require('./routes/assistant'));
app.use('/api/automations', require('./routes/automations'));
app.use('/api/import', require('./routes/import'));
app.use('/api/export', require('./routes/export'));

// Frontend (statyczne)
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
function immutableAsset(res) {
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
}

app.get('/manifest.webmanifest', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.type('application/manifest+json');
  res.sendFile(path.join(PUBLIC_DIR, 'manifest.webmanifest'));
});
app.get('/favicon.svg', (_req, res) => {
  immutableAsset(res);
  res.type('image/svg+xml');
  res.sendFile(path.join(PUBLIC_DIR, 'favicon.svg'));
});
app.get('/propertyapp-logo.svg', (_req, res) => {
  immutableAsset(res);
  res.type('image/svg+xml');
  res.sendFile(path.join(PUBLIC_DIR, 'propertyapp-logo.svg'));
});
app.get('/propertyapp-email-logo.png', (_req, res) => {
  immutableAsset(res);
  res.type('image/png');
  res.sendFile(path.join(PUBLIC_DIR, 'propertyapp-email-logo.png'));
});
app.get('/dashboard-preview.png', (_req, res) => {
  immutableAsset(res);
  res.type('image/png');
  res.sendFile(path.join(PUBLIC_DIR, 'dashboard-preview.png'));
});
app.get('/robots.txt', (_req, res) => {
  res
    .type('text/plain')
    .send('User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: https://propertyapp.familyos.pl/sitemap.xml\n');
});
app.get('/sitemap.xml', (_req, res) => {
  res
    .type('application/xml')
    .send(
      '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://propertyapp.familyos.pl/</loc></url></urlset>',
    );
});
app.get('/apple-touch-icon.png', (_req, res) => {
  immutableAsset(res);
  res.type('image/png');
  res.sendFile(path.join(PUBLIC_DIR, 'icons', 'apple-touch-icon.png'));
});
app.use(
  '/icons',
  express.static(path.join(PUBLIC_DIR, 'icons'), {
    index: false,
    setHeaders(res) {
      immutableAsset(res);
    },
  }),
);
app.use(
  '/vendor',
  express.static(path.join(__dirname, '..', 'node_modules', 'chart.js', 'dist'), {
    index: false,
    setHeaders(res) {
      immutableAsset(res);
    },
  }),
);

function requirePageAuth(req, res, next) {
  if (req.path === '/login.js' || req.path === '/landing.css' || req.path === '/') return next();
  const status = authStatus(req);
  if (!status.enabled || status.user) return next();
  const nextUrl = encodeURIComponent(req.originalUrl || '/');
  res.redirect(`/login?next=${nextUrl}`);
}

app.use(requirePageAuth);
app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    setHeaders(res, filePath) {
      if (/\.(js|css)$/.test(filePath)) {
        // wersja w URL (?v=mtime) zmienia się przy każdym deploy → bezpieczny długi cache
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (filePath.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-store, must-revalidate');
      }
    },
  }),
);

function serveIndex(_req, res) {
  let html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  // wstrzyknij ?v=<mtime> do app.js i styles.css aby ominąć cache CF/przeglądarki przy kolejnych deploy
  for (const f of ['app.js', 'styles.css']) {
    try {
      const v = Math.floor(fs.statSync(path.join(PUBLIC_DIR, f)).mtimeMs);
      const re = new RegExp(`(["'])\\/?${f.replace('.', '\\.')}(\\?[^"']*)?\\1`, 'g');
      html = html.replace(re, `$1/${f}?v=${v}$1`);
    } catch {}
  }
  html = html.replace(
    '</head>',
    `<meta name="csp-style-nonce" content="${res.locals.cspStyleNonce}"></head>`,
  );
  res.setHeader('Cache-Control', 'no-store, must-revalidate');
  res.setHeader('Content-Type', 'text/html; charset=UTF-8');
  res.send(html);
}
app.get('/', (req, res) => {
  const status = authStatus(req);
  if (!status.enabled || status.user) return serveIndex(req, res);
  return require('./middleware/auth').loginPage(req, res);
});

// SPA fallback (zostawia /api/* nieruszone)
app.get(/^\/(?!api\/|health$).*/, serveIndex);

// 404 dla API + handler błędów
app.use('/api', notFound);
app.use(errorHandler);

app.listen(PORT, HOST, () => {
  console.log(`▶ PropertyApp http://${HOST}:${PORT}`);
  console.log(`  DB: ${db.name}`);
  const purged = purgeExpiredAiQueries();
  if (purged) console.log(`  AI retention: removed ${purged} expired records`);
  const purgedActions = purgeExpiredAssistantActions();
  if (purgedActions) console.log(`  Assistant action retention: removed ${purgedActions} expired records`);
  const purgedLoginAttempts = purgeExpiredLoginAttempts();
  if (purgedLoginAttempts)
    console.log(`  Login rate-limit retention: removed ${purgedLoginAttempts} expired records`);
  const purgedAuditLog = purgeExpiredAuditLog();
  if (purgedAuditLog) console.log(`  Audit log retention: removed ${purgedAuditLog} expired records`);
  startNotificationScheduler();
});
