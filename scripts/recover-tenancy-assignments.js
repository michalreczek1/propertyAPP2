'use strict';
// Operate on the server. Never export production records or credentials.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { planRecovery, recoverAssignments } = require('../src/services/tenancy-assignment-recovery');
const args = process.argv.slice(2);
const value = (key) => args[args.indexOf(key) + 1];
async function main() {
  if (!args.includes('--database') || !args.includes('--baseline'))
    throw new Error(
      'Required: --database <existing live DB> --baseline <preincident backup>; default is preview only',
    );
  const apply = args.includes('--apply');
  const file = path.resolve(value('--database')),
    baselineFile = path.resolve(value('--baseline'));
  if (file === baselineFile) throw new Error('Database and baseline must differ');
  const db = new Database(file, { readonly: !apply, fileMustExist: true });
  const baseline = new Database(baselineFile, { readonly: true, fileMustExist: true });
  try {
    db.pragma('foreign_keys=ON');
    const plan = planRecovery(db, baseline);
    console.log(
      JSON.stringify({
        mode: apply ? 'apply' : 'preview',
        restorable: plan.candidates.length,
        conflicts: plan.conflicts.length,
      }),
    );
    if (apply) {
      if (!args.includes('--expected-count') || !/^\d+$/.test(value('--expected-count')))
        throw new Error('Apply requires --expected-count from the reviewed preview');
      const backupFile = path.join(
        path.dirname(file),
        'backups',
        'before-assignment-recovery-' + Date.now() + '.db',
      );
      fs.mkdirSync(path.dirname(backupFile), { recursive: true });
      await db.backup(backupFile);
      fs.chmodSync(backupFile, 0o600);
      console.log(JSON.stringify(recoverAssignments(db, baseline, Number(value('--expected-count')))));
    }
  } finally {
    baseline.close();
    db.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
