'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const Database = require('better-sqlite3');
const { backupLimit, rotate } = require('../src/services/backup-rotation');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'property-rotation-'));
try {
  const source = path.join(dir, 'source.db');
  const db = new Database(source);
  db.exec('CREATE TABLE data(id INTEGER PRIMARY KEY);INSERT INTO data VALUES(1)');
  db.close();
  const manual = path.join(dir, 'property-manual.db');
  fs.copyFileSync(source, manual);
  for (const value of ['0', '-1', '1.2', 'abc', '']) assert.throws(() => backupLimit(value));
  assert.equal(backupLimit(), 3);
  const archives = () => fs.readdirSync(dir).filter((name) => /^property-20.*\.db$/.test(name));
  for (let d = 1; d <= 4; d++)
    fs.copyFileSync(source, path.join(dir, 'property-2020-01-0' + d + 'T00-00-00.db'));
  const broken = path.join(dir, archives().sort().at(-1));
  fs.writeFileSync(broken, 'corrupt');
  assert.throws(() => rotate(dir, 3, false));
  assert.equal(archives().length, 4);
  fs.copyFileSync(source, broken);
  assert.throws(() => rotate(dir, 3, true));
  assert.equal(archives().length, 4);
  const old = path.join(dir, archives().sort()[0]);
  fs.writeFileSync(old + '-shm', '');
  fs.writeFileSync(old + '-wal', '');
  fs.writeFileSync(old.replace('.db', '-recovery-files.tar.gz'), 'old');
  rotate(dir, 3, false);
  assert.equal(archives().length, 3);
  assert.ok(!fs.readdirSync(dir).some((f) => f.startsWith('property-2020-01-01')));
  assert.ok(fs.existsSync(manual));
  const run = (include) =>
    spawnSync(process.execPath, [path.join(__dirname, 'backup.js'), dir], {
      env: {
        ...process.env,
        DB_FILE: source,
        BACKUP_KEEP: '3',
        BACKUP_INCLUDE_FILES: include,
        BACKUP_CONFIG_FILE: path.join(dir, 'missing'),
        UPLOADS_DIR: path.join(dir, 'missing'),
      },
      encoding: 'utf8',
    });
  const before = archives();
  assert.notEqual(run('1').status, 0);
  assert.deepEqual(archives(), before);
  const result = run('0');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(archives().length, 3);
  assert.ok(fs.existsSync(manual));
  assert.ok(!fs.readdirSync(dir).some((f) => f.startsWith('.creating-')));
  console.log('Backup rotation OK');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
