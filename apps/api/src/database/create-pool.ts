import { Logger } from '@nestjs/common';
import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';

export interface PoolOptions {
  connectionString: string;
  max: number;
  /** اسم يظهر في السجلات وفي application_name على الخادم. */
  name: string;
}

/**
 * ينشئ Kysely فوق مجمّع اتصالات pg. الاتصال كسول: التطبيق يبدأ حتى لو كانت القاعدة متوقفة.
 * داخلي لطبقتي database وplatform فقط؛ وحدات الأعمال لا تستورده (ESLint + اختبار الحدود).
 */
export function createKysely<DB>(options: PoolOptions): Kysely<DB> {
  const logger = new Logger(`Database:${options.name}`);
  const pool = new Pool({
    connectionString: options.connectionString,
    max: options.max,
    application_name: `school-api:${options.name}`,
    // عند توقف القاعدة يفشل الطلب بسرعة بدل أن يعلّق.
    connectionTimeoutMillis: 3000,
  });

  // أخطاء الاتصالات الخاملة تُسجَّل ولا تُسقط العملية.
  pool.on('error', (error) => {
    logger.error(`خطأ في اتصال خامل بقاعدة البيانات: ${error.message}`);
  });

  return new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
}
