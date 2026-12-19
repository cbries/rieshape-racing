import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

const dbName = 'races.sqlite';
const keyName = 'session.key';
const data = resolve(process.env.RACE_DATA ?? 'data');
const [action, path] = process.argv.slice(2);
if ((action !== 'backup' && action !== 'restore') || !path)
  throw new Error('Aufruf: node server/maintenance.ts backup NEUER_ORDNER | restore BACKUP_ORDNER');
const location = resolve(path);
function check(file: string) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const version = db.prepare('PRAGMA user_version').get()?.user_version;
    if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
        db.prepare('PRAGMA foreign_key_check').all().length ||
        (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5))
      throw new Error('SQLite-Backup beschädigt oder Versionskonflikt.');
  } finally { db.close(); }
}
async function copyKey(from: string, to: string) {
  if ((await readFile(resolve(from, keyName))).length !== 32) throw new Error('Ungültiger Sitzungsschlüssel.');
  await copyFile(resolve(from, keyName), resolve(to, keyName), constants.COPYFILE_EXCL);
}
process.umask(0o077);
if (action === 'backup') {
  await mkdir(location, { mode: 0o700 });
  try {
    const source = new DatabaseSync(resolve(data, dbName), { readOnly: true });
    const target = resolve(location, dbName);
    try { await backup(source, target); }
    finally { source.close(); }
    check(target);
    await copyKey(data, location);
  } catch (error) {
    await rm(resolve(location, dbName), { force: true });
    await rm(resolve(location, keyName), { force: true });
    throw error;
  }
} else {
  await mkdir(data, { mode: 0o700, recursive: true });
  if ((await readdir(data)).length) throw new Error('Restore ist nur in ein leeres Datenverzeichnis möglich.');
  const source = resolve(location, dbName);
  check(source);
  await copyKey(location, data);
  try { await copyFile(source, resolve(data, dbName), constants.COPYFILE_EXCL); }
  catch (error) { await rm(resolve(data, keyName)); throw error; }
}
console.log(action === 'backup' ? 'Backup erfolgreich geprüft.' : 'Backup in leeres Datenverzeichnis übernommen.');
