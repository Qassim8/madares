import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  WEB_ORIGIN: z.url(),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  PLATFORM_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  logLevel: (typeof LOG_LEVELS)[number];
  /** أصل الواجهة الوحيد المسموح له عبر CORS. */
  webOrigin: string;
  /** اتصال school_app: كل وصول التطبيق لبيانات المدارس (عبر TenantDatabase.withTenant). */
  databaseUrl: string;
  dbPoolMax: number;
  /** اتصال school_platform: يقرؤه PlatformModule وحده (جدول tenants). */
  platformDatabaseUrl: string;
}

/** يُرمى عند نقص متغير بيئة أو عدم صلاحيته. رسالته جاهزة للعرض على المشغّل. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/**
 * يقرأ الإعدادات من متغيرات البيئة ويتحقق منها بـ zod.
 * القيمة الفارغة تُعامل كأنها غير موجودة.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const source = Object.fromEntries(
    Object.entries(env).filter(([, value]) => value !== undefined && value !== ''),
  );
  const parsed = envSchema.safeParse(source);

  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => {
      const name = issue.path.join('.') || '(env)';
      const reason = source[name] === undefined ? 'متغير مطلوب وغير موجود' : issue.message;
      return `  - ${name}: ${reason}`;
    });
    throw new ConfigError(
      [
        'إعدادات البيئة ناقصة أو غير صالحة، لذلك لن يبدأ التطبيق:',
        ...lines,
        'راجع apps/api/.env.example وانسخه إلى apps/api/.env.',
      ].join('\n'),
    );
  }

  const data = parsed.data;
  return {
    nodeEnv: data.NODE_ENV,
    isProduction: data.NODE_ENV === 'production',
    port: data.PORT,
    logLevel: data.LOG_LEVEL,
    webOrigin: data.WEB_ORIGIN,
    databaseUrl: data.DATABASE_URL,
    dbPoolMax: data.DB_POOL_MAX,
    platformDatabaseUrl: data.PLATFORM_DATABASE_URL,
  };
}
