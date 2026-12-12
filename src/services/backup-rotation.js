'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const Database = require('better-sqlite3');

const automatic = /^property-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.db$/;
function backupLimit(value = '3') {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error('Nieprawidłowy BACKUP_KEEP');
  return Number(value);
}
function verifyBackup(file, withFiles) {
  const copy = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const integrity = copy.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') throw new Error('integrity_check=' + integrity);
    const violations = copy.pragma('foreign_key_check');
    if (violations.length) throw new Error('foreign_key_check=' + violations.length);
  } finally {
    copy.close();
  }
  if (withFiles) {
    const archive = file.replace(/\.db$/, '-recovery-files.tar.gz');
    if (!fs.lstatSync(archive).isFile()) throw new Error('Brak archiwum plików');
    execFileSync('tar', ['-tzf', archive], { stdio: 'ignore' });
  }
}
function rotate(outDir, keep, withFiles) {
  const files = fs
    .readdirSync(outDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && automatic.test(entry.name))
    .map((entry) => path.join(outDir, entry.name))
    .sort()
    .reverse();
  const limit = backupLimit(keep);
  for (const file of files.slice(0, limit)) verifyBackup(file, withFiles);
  for (const file of files.slice(limit)) {
    for (const entry of [
      file,
      file + '-wal',
      file + '-shm',
      file.replace(/\.db$/, '-recovery-files.tar.gz'),
    ]) {
      if (fs.existsSync(entry) && fs.lstatSync(entry).isFile()) fs.unlinkSync(entry);
    }
    console.log('[backup] usunięto stary zestaw ' + path.basename(file));
  }
}
module.exports = { backupLimit, rotate, verifyBackup };
