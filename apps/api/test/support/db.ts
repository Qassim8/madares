import type { Kysely } from 'kysely';
import { Client } from 'pg';
import { createKysely } from '../../src/database/create-pool.js';
import type { Database } from '../../src/database/database.types.js';
import { inspectConnectionRole, RoleSafetyGate } from '../../src/database/role-safety.js';
import { TenantDatabase } from '../../src/database/tenant-database.js';

/** روابط الأدوار الثلاثة على قاعدة الاختبار (يتحقق منها setup-env.ts). */
export function testDatabaseUrls(): { app: string; platform: string; owner: string } {
  const read = (name: string): string => {
    const value = process.env[name];
    if (!value) throw new Error(`${name} غير مضبوط`);
    return value;
  };
  return {
    app: read('TEST_DATABASE_URL'),
    platform: read('TEST_PLATFORM_DATABASE_URL'),
    owner: read('TEST_MIGRATION_DATABASE_URL'),
  };
}

/** يفتح اتصالاً واحداً بالرابط، وينفذ الدالة، ثم يغلقه دائماً. */
export async function withClient<T>(url: string, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** بدور school_owner: DDL الجداول التجريبية فقط. لا يُستعمل لأي تحقق من العزل. */
export function asOwner<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  return withClient(testDatabaseUrls().owner, fn);
}

export function asApp<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  return withClient(testDatabaseUrls().app, fn);
}

export function asPlatform<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  return withClient(testDatabaseUrls().platform, fn);
}

/** Kysely بدور school_app (مثل التطبيق). `max: 1` يضمن إعادة استعمال الاتصال نفسه. */
export function createAppKysely(max = 1): Kysely<Database> {
  return createKysely<Database>({
    connectionString: testDatabaseUrls().app,
    max,
    name: 'test-app',
  });
}

/** TenantDatabase حقيقية فوق Kysely معطاة، ببوابة التحقق من الدور نفسها التي يستعملها التطبيق. */
export function createTenantDatabase(db: Kysely<Database>): TenantDatabase {
  return new TenantDatabase(
    db,
    new RoleSafetyGate('TEST_DATABASE_URL', () => inspectConnectionRole(db)),
  );
}
