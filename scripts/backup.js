#!/usr/bin/env node
'use strict';
/**
 * Backup bazy SQLite metodą online (better-sqlite3.backup()).
 * Cron-friendly: wypisuje 1 linię, exit code != 0 przy błędzie.
 *
 * Użycie:
 *   node scripts/backup.js                              # do data/backups/
 *   node scripts/backup.js /opt/propertyapp/data/backups
 *
 * Cron (codziennie o 03:00):
 *   0 3 * * *  cd /opt/propertyapp/app && /usr/bin/node scripts/backup.js >> /var/log/propertyapp-backup.log 2>&1
 *
 * Rotacja: trzymaj 3 najnowsze zweryfikowane zestawy.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { backupLimit, rotate, verifyBackup } = require('../src/services/backup-rotation');
const db = require('../src/db');

const KEEP_LAST = backupLimit(process.env.BACKUP_KEEP);
function archiveRecoveryFiles(outDir, stamp) {
  if (process.env.BACKUP_INCLUDE_FILES !== '1') return null;
  const sources = [
    process.env.UPLOADS_DIR || path.join(__dirname, '..', 'data', 'uploads'),
    process.env.BACKUP_CONFIG_FILE || '/etc/propertyapp/auth.env',
  ];
  const archive = path.join(outDir, `property-${stamp}-recovery-files.tar.gz`);
  execFileSync('tar', ['-czf', archive, '--absolute-names', ...sources], { stdio: 'pipe' });
  fs.chmodSync(archive, 0o600);
  return archive;
}

async function main() {
  const outDir = process.argv[2] || path.join(__dirname, '..', 'data', 'backups');
  fs.mkdirSync(outDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(outDir, `property-${stamp}.db`);

  const stage = fs.mkdtempSync(path.join(outDir, '.creating-'));
  const tempFile = path.join(stage, path.basename(file));
  let recoveryArchive;
  try {
    await db.backup(tempFile);
    fs.chmodSync(tempFile, 0o600);
    const archive = archiveRecoveryFiles(stage, stamp);
    verifyBackup(tempFile, !!archive);
    // Exclusive links prevent replacing another backup started in the same second.
    if (archive) {
      recoveryArchive = path.join(outDir, path.basename(archive));
      fs.linkSync(archive, recoveryArchive);
    }
    fs.linkSync(tempFile, file);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
  rotate(outDir, KEEP_LAST, !!recoveryArchive);
  const stat = fs.statSync(file);
  console.log(
    `[backup] ok ${file} (${(stat.size / 1024).toFixed(1)} kB; restore verified)${recoveryArchive ? `; files=${recoveryArchive}` : ''}`,
  );
}

main().catch((e) => {
  console.error('[backup] BŁĄD:', e.message);
  process.exit(1);
});
