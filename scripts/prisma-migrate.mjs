#!/usr/bin/env node
/**
 * LocalBoost PostgreSQL Migration Runner & Verifier
 *
 * Applies or verifies Prisma-compatible SQL migrations located in:
 *   prisma/migrations/<timestamp>_<name>/migration.sql
 *
 * Usage:
 *   node scripts/prisma-migrate.mjs --verify   (no DB required; checks lockfile, order, SQL integrity, checksums)
 *   node scripts/prisma-migrate.mjs --status   (requires DB; shows applied vs pending and detects drift)
 *   node scripts/prisma-migrate.mjs --apply    (requires DB; applies pending migrations transactionally)
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '..', 'prisma', 'migrations');
const MIGRATION_TABLE = '_localboost_schema_migrations';
const MIGRATION_ADVISORY_LOCK_KEY = 842901337;

export function computeSqlChecksum(sql) {
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

export function discoverMigrations(migrationsDir = DEFAULT_MIGRATIONS_DIR) {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  const entries = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const migrations = [];
  for (const dirName of entries) {
    const sqlPath = path.join(migrationsDir, dirName, 'migration.sql');
    if (!fs.existsSync(sqlPath)) {
      throw new Error(`Migration folder "${dirName}" is missing migration.sql`);
    }
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const checksum = computeSqlChecksum(sql);
    migrations.push({
      name: dirName,
      sqlPath,
      sql,
      checksum,
      bytes: Buffer.byteLength(sql, 'utf8'),
    });
  }

  return migrations;
}

export function validateMigrationsDirectory(migrationsDir = DEFAULT_MIGRATIONS_DIR) {
  const errors = [];
  const lockPath = path.join(migrationsDir, 'migration_lock.toml');

  if (!fs.existsSync(lockPath)) {
    errors.push(`Missing migration_lock.toml in ${migrationsDir}`);
  } else {
    const lockContent = fs.readFileSync(lockPath, 'utf8');
    if (!/provider\s*=\s*"postgresql"/.test(lockContent)) {
      errors.push('migration_lock.toml must declare provider = "postgresql".');
    }
  }

  let migrations = [];
  try {
    migrations = discoverMigrations(migrationsDir);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
    return { valid: false, errors, migrations: [] };
  }

  if (migrations.length === 0) {
    errors.push('No SQL migrations found under prisma/migrations/.');
  }

  const folderPattern = /^\d{14}_[a-z0-9_]+$/;
  for (const m of migrations) {
    if (!folderPattern.test(m.name)) {
      errors.push(
        `Migration folder "${m.name}" does not follow <YYYYMMDDHHMMSS>_<snake_case> naming.`
      );
    }
    if (!m.sql.trim()) {
      errors.push(`Migration "${m.name}" has an empty migration.sql.`);
    }
    const dollarQuoteCount = (m.sql.match(/\$\$/g) || []).length;
    if (dollarQuoteCount % 2 !== 0) {
      errors.push(`Migration "${m.name}" has unbalanced $$ dollar-quote delimiters.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    migrations: migrations.map(({ name, checksum, bytes }) => ({ name, checksum, bytes })),
  };
}

function buildPgPool() {
  if (process.env.DATABASE_URL) {
    return new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 4,
      idleTimeoutMillis: 15_000,
    });
  }

  const host = process.env.SQL_HOST;
  const database = process.env.SQL_DB_NAME;
  const user = process.env.SQL_ADMIN_USER || process.env.SQL_USER;
  const password = process.env.SQL_ADMIN_PASSWORD || process.env.SQL_PASSWORD;
  const port = Number(process.env.SQL_PORT || 5432);

  if (!host || !database || !user) {
    throw new Error(
      'Database connection is not configured. Set DATABASE_URL or SQL_HOST/SQL_DB_NAME/SQL_USER/SQL_PASSWORD.'
    );
  }

  return new Pool({
    host,
    database,
    user,
    password,
    port,
    max: 4,
    idleTimeoutMillis: 15_000,
  });
}

async function ensureMigrationsTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS "${MIGRATION_TABLE}" (
      "name" VARCHAR(255) PRIMARY KEY,
      "checksum" VARCHAR(64) NOT NULL,
      "applied_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function runStatus(migrationsDir) {
  const validation = validateMigrationsDirectory(migrationsDir);
  if (!validation.valid) {
    throw new Error(`Migration validation failed:\n- ${validation.errors.join('\n- ')}`);
  }

  const migrations = discoverMigrations(migrationsDir);
  const pool = buildPgPool();
  const client = await pool.connect();

  try {
    const existsRes = await client.query(
      `SELECT to_regclass($1) IS NOT NULL AS exists`,
      [MIGRATION_TABLE]
    );
    const appliedMap = new Map();
    if (existsRes.rows[0]?.exists) {
      const appliedRes = await client.query(
        `SELECT name, checksum, applied_at FROM "${MIGRATION_TABLE}" ORDER BY name ASC`
      );
      for (const row of appliedRes.rows) {
        appliedMap.set(row.name, row);
      }
    }

    const report = migrations.map((m) => {
      const applied = appliedMap.get(m.name);
      if (!applied) {
        return { name: m.name, status: 'pending', checksum: m.checksum };
      }
      const drifted = applied.checksum !== m.checksum;
      return {
        name: m.name,
        status: drifted ? 'checksum_mismatch' : 'applied',
        appliedAt: applied.applied_at,
        checksum: m.checksum,
      };
    });

    const hasDrift = report.some((r) => r.status === 'checksum_mismatch');
    console.log(JSON.stringify({ migrations: report, hasDrift }, null, 2));
    if (hasDrift) {
      process.exitCode = 1;
    }
  } finally {
    client.release();
    await pool.end();
  }
}

async function runApply(migrationsDir) {
  const validation = validateMigrationsDirectory(migrationsDir);
  if (!validation.valid) {
    throw new Error(`Migration validation failed:\n- ${validation.errors.join('\n- ')}`);
  }

  const migrations = discoverMigrations(migrationsDir);
  const pool = buildPgPool();
  const client = await pool.connect();

  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_ADVISORY_LOCK_KEY]);
    await ensureMigrationsTable(client);

    const appliedRes = await client.query(
      `SELECT name, checksum FROM "${MIGRATION_TABLE}" ORDER BY name ASC`
    );
    const appliedMap = new Map(appliedRes.rows.map((row) => [row.name, row.checksum]));

    // Verify no applied migration was mutated after deployment
    for (const m of migrations) {
      const recordedChecksum = appliedMap.get(m.name);
      if (recordedChecksum && recordedChecksum !== m.checksum) {
        throw new Error(
          `Checksum mismatch for already-applied migration "${m.name}". Expected ${recordedChecksum}, got ${m.checksum}. Create a new additive migration instead of editing applied SQL.`
        );
      }
    }

    const appliedNow = [];
    for (const m of migrations) {
      if (appliedMap.has(m.name)) {
        continue;
      }

      await client.query('BEGIN');
      try {
        await client.query(m.sql);
        await client.query(
          `INSERT INTO "${MIGRATION_TABLE}" (name, checksum) VALUES ($1, $2)`,
          [m.name, m.checksum]
        );
        await client.query('COMMIT');
        appliedNow.push({ name: m.name, checksum: m.checksum });
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(
          `Failed applying migration "${m.name}": ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    console.log(
      JSON.stringify(
        {
          status: 'ok',
          totalMigrations: migrations.length,
          appliedCount: appliedNow.length,
          applied: appliedNow,
        },
        null,
        2
      )
    );
  } finally {
    await client
      .query('SELECT pg_advisory_unlock($1)', [MIGRATION_ADVISORY_LOCK_KEY])
      .catch(() => {});
    client.release();
    await pool.end();
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const migrationsDir = process.env.PRISMA_MIGRATIONS_DIR || DEFAULT_MIGRATIONS_DIR;

  if (args.has('--apply')) {
    await runApply(migrationsDir);
    return;
  }

  if (args.has('--status')) {
    await runStatus(migrationsDir);
    return;
  }

  // Default / --verify / --dry-run
  const result = validateMigrationsDirectory(migrationsDir);
  console.log(JSON.stringify(result, null, 2));
  if (!result.valid) {
    process.exitCode = 1;
  }
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
