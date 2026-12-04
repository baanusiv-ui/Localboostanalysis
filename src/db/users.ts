import fs from 'fs';
import path from 'path';
import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';
import type { PbosRole } from '../lib/pbos-rbac.ts';

export function isSqlConfigured(): boolean {
  const sqlHost = process.env.SQL_HOST;
  if (
    !sqlHost ||
    !process.env.SQL_DB_NAME ||
    !process.env.SQL_USER ||
    !process.env.SQL_PASSWORD
  ) {
    return false;
  }
  if (sqlHost.startsWith('/')) {
    return fs.existsSync(path.join(sqlHost, '.s.PGSQL.5432'));
  }
  return true;
}

export async function getOrCreateSqlUser(params: {
  uid: string;
  email: string;
  name?: string;
  role?: PbosRole;
}) {
  const cleanEmail = params.email.trim();
  const cleanName = (params.name || cleanEmail.split('@')[0] || 'Restaurant Owner').trim();
  const role: PbosRole = params.role || 'viewer';

  try {
    const result = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: cleanEmail,
        name: cleanName,
        role,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail,
          name: cleanName,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}

export async function getSqlUserByUid(uid: string) {
  try {
    const result = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return result[0] || null;
  } catch (error) {
    console.error('Database user lookup failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
