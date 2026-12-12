'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');

// Classic script order preserves window handlers and the shared lexical scope.
// Read once at startup. A missing section must fail before the server starts.
const sections = [
  'core',
  'forms',
  'topbar',
  'assistant',
  'onboarding',
  'account',
  'navigation',
  'dashboard',
  'payments',
  'banking',
  'properties',
  'tenants',
  'reminders',
  'rental-documents',
  'contracts',
  'reports',
  'expenses',
  'tasks',
  'documents',
  'settings',
  'init',
];
function buildBrowserScript() {
  const source = sections
    .map((name) => fs.readFileSync(path.join(__dirname, 'browser', name + '.js'), 'utf8'))
    .join('\n;\n');
  const version = createHash('sha256').update(source).digest('hex').slice(0, 20);
  const raw = Buffer.from(source);
  const compressed = gzipSync(raw);
  function serve(req, res) {
    res.vary('Accept-Encoding');
    res.type('application/javascript');
    res.set('Cache-Control', req.query.v === version ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (req.acceptsEncodings('gzip', 'identity') === 'gzip') {
      res.set('Content-Encoding', 'gzip');
      return res.send(compressed);
    }
    return res.send(raw);
  }
  return { version, serve };
}
module.exports = { buildBrowserScript };
