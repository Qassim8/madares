import { Logger } from '@nestjs/common';
import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import type { AppConfig } from '../config/app-config.js';
import type { Database, Db } from './database.types.js';

/** ينشئ Kysely واحدة فوق مجمّع اتصالات pg. الاتصال كسول: التطبيق يبدأ حتى لو كانت القاعدة متوقفة. */
export function createDb(config: AppConfig): Db {
  const logger = new Logger('Database');
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: config.dbPoolMax,
    // عند توقف القاعدة يفشل الطلب بسرعة بدل أن يعلّق.
    connectionTimeoutMillis: 3000,
  });

  // أخطاء الاتصالات الخاملة تُسجَّل ولا تُسقط العملية.
  pool.on('error', (error) => {
    logger.error(`خطأ في اتصال خامل بقاعدة البيانات: ${error.message}`);
  });

  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
