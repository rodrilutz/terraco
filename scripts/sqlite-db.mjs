import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';

const migrationsDir = new URL('../drizzle/', import.meta.url);

export function wrapSqliteAsD1(sqlite) {
  return {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return {
        bind(...args) {
          return {
            all: () => ({results: statement.all(...args)}),
            run: () => statement.run(...args)
          };
        }
      };
    },
    async batch(statements) {
      sqlite.exec('SAVEPOINT d1_batch');
      try {
        const out = [];
        for (const stmt of statements) out.push(await stmt.all());
        sqlite.exec('RELEASE SAVEPOINT d1_batch');
        return out;
      } catch (error) {
        sqlite.exec('ROLLBACK TO SAVEPOINT d1_batch');
        sqlite.exec('RELEASE SAVEPOINT d1_batch');
        throw error;
      }
    }
  };
}

export function openMigratedDb(filename = ':memory:') {
  const sqlite = new DatabaseSync(filename);
  sqlite.exec('CREATE TABLE IF NOT EXISTS local_migrations (file TEXT PRIMARY KEY)');
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    const files = readdirSync(migrationsDir).filter(name => name.endsWith('.sql')).sort();
    for (const file of files) {
      if (sqlite.prepare('SELECT 1 FROM local_migrations WHERE file=?').get(file)) continue;
      sqlite.exec(readFileSync(new URL(file, migrationsDir), 'utf8'));
      sqlite.prepare('INSERT INTO local_migrations VALUES (?)').run(file);
    }
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    sqlite.close();
    throw error;
  }
  return {sqlite, db: wrapSqliteAsD1(sqlite)};
}
