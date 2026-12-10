'use strict';
// Local review only. Never opens the application's normal development or production DB.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const folder = path.join(root, 'data/contrast-review');
const env = { ...process.env };
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const match of fs.readFileSync(envFile, 'utf8').matchAll(/^([A-Z_][A-Z0-9_]*)=/gm)) env[match[1]] = '';
}
Object.assign(env, {
  NODE_ENV: 'test',
  AUTH_TEST_MODE: '1',
  APP_AUTH_ENABLED: '0',
  APP_REGISTRATION_ENABLED: '0',
  APP_AUTH_USER: 'contrast-local',
  APP_AUTH_PASSWORD_HASH: 'synthetic-only',
  APP_SESSION_SECRET: 'synthetic-contrast-local-review-without-production-credentials',
  GROQ_API_KEY: '',
  GROQ_BASE_URL: 'http://127.0.0.1:9',
  SMSPLANET_API_TOKEN: '',
  PORT: '8196',
  HOST: '127.0.0.1',
  TZ: 'Europe/Warsaw',
  DB_FILE: path.join(folder, 'runtime/property.db'),
  UPLOADS_DIR: path.join(folder, 'runtime/uploads'),
});
fs.mkdirSync(env.UPLOADS_DIR, { recursive: true });
const baseline = path.join(folder, 'baseline-assets');
fs.mkdirSync(baseline, { recursive: true });
for (const name of ['app.js', 'styles.css', 'landing.css']) {
  if (!fs.existsSync(path.join(baseline, name))) {
    const original = spawnSync('git', ['show', '6ed2789cf4b501984b3c72edf48b828ebf664edf:public/' + name], {
      cwd: root,
    });
    if (original.status !== 0) throw new Error('Cannot read original contrast baseline: ' + name);
    fs.writeFileSync(path.join(baseline, name), original.stdout);
  }
}
const migration = spawnSync(process.execPath, ['scripts/migrate.js'], { cwd: root, env, encoding: 'utf8' });
if (migration.status !== 0) throw new Error(migration.stdout + migration.stderr);
Object.assign(process.env, env);
// Original assets share the same synthetic backend, for a local before/after review.
const http = require('http');
http
  .createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1:8195').pathname;
    const name = pathname.slice(1);
    if (['app.js', 'styles.css', 'landing.css'].includes(name)) {
      res.setHeader('Content-Type', name.endsWith('.js') ? 'application/javascript' : 'text/css');
      res.setHeader('Cache-Control', 'no-store');
      return fs.createReadStream(path.join(baseline, name)).pipe(res);
    }
    const upstream = http.request(
      { hostname: '127.0.0.1', port: 8196, path: req.url, method: req.method, headers: req.headers },
      (response) => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      },
    );
    upstream.on('error', () => {
      res.statusCode = 502;
      res.end('Local preview unavailable');
    });
    req.pipe(upstream);
  })
  .listen(8195, '127.0.0.1');
require('../src/server');
