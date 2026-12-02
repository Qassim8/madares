import type { Kysely } from 'kysely';
import { createKysely } from '../database/create-pool.js';
import type { Database } from '../database/database.types.js';

/** مجمّع صغير: عمليات المنصة نادرة، ولا يجوز أن تزاحم اتصالات التطبيق. */
export const PLATFORM_POOL_MAX = 2;

/** دور school_platform لا يصل إلا إلى tenants، فالنوع يقتصر عليه أيضاً. */
export type PlatformDatabase = Pick<Database, 'tenants'>;
export type PlatformDb = Kysely<PlatformDatabase>;

/** مفتاح حقن Kysely المنصة. لا يُصدَّر من PlatformModule. */
export const PLATFORM_KYSELY = Symbol('PLATFORM_KYSELY');

/** بوابة التحقق من دور اتصال PLATFORM_DATABASE_URL. لا تُصدَّر من PlatformModule. */
export const PLATFORM_ROLE_GATE = Symbol('PLATFORM_ROLE_GATE');

export function createPlatformDb(connectionString: string): PlatformDb {
  return createKysely<PlatformDatabase>({
    connectionString,
    max: PLATFORM_POOL_MAX,
    name: 'platform',
  });
}
