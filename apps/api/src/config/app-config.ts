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
  AUTH_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  AUTH_DB_POOL_MAX: z.coerce.number().int().min(1).max(20).default(5),
  // فارغ = لا ثقة بأي proxy. رقم = عدد الـ proxies الموثوقة أمام الخادم (Express "trust proxy").
  TRUST_PROXY: z.coerce.number().int().min(1).max(10).optional(),
  SESSION_IDLE_MINUTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .default(60),
  SESSION_ABSOLUTE_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(7 * 24)
    .default(12),
  LOGIN_MAX_FAILED_ATTEMPTS: z.coerce.number().int().min(1).max(100).default(5),
  LOGIN_LOCK_MINUTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .default(15),
  LOGIN_RATE_LIMIT_PER_EMAIL: z.coerce.number().int().min(1).default(10),
  LOGIN_RATE_LIMIT_PER_IP: z.coerce.number().int().min(1).default(100),
  LOGIN_RATE_WINDOW_MINUTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .default(15),
  RESET_RATE_LIMIT_PER_EMAIL: z.coerce.number().int().min(1).default(3),
  RESET_RATE_LIMIT_PER_IP: z.coerce.number().int().min(1).default(20),
  RESET_RATE_WINDOW_MINUTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .default(60),
});

/** إعدادات الهوية والجلسات (الخطوة 02a). القيم الافتراضية قرارات مكتوبة في ملف الميزة. */
export interface AuthConfig {
  /** اتصال school_auth: يقرؤه AuthModule وحده (الجداول العامة للهوية). */
  databaseUrl: string;
  poolMax: number;
  sessionIdleMinutes: number;
  sessionAbsoluteHours: number;
  /** cookie بـ Secure واسم __Secure-sid في الإنتاج فقط. */
  secureCookies: boolean;
  loginMaxFailedAttempts: number;
  loginLockMinutes: number;
  loginRateLimitPerEmail: number;
  loginRateLimitPerIp: number;
  loginRateWindowMinutes: number;
  resetRateLimitPerEmail: number;
  resetRateLimitPerIp: number;
  resetRateWindowMinutes: number;
}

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
  /** عدد الـ proxies الموثوقة لقراءة IP العميل، أو undefined (لا ثقة). */
  trustProxy: number | undefined;
  auth: AuthConfig;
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
    trustProxy: data.TRUST_PROXY,
    auth: {
      databaseUrl: data.AUTH_DATABASE_URL,
      poolMax: data.AUTH_DB_POOL_MAX,
      sessionIdleMinutes: data.SESSION_IDLE_MINUTES,
      sessionAbsoluteHours: data.SESSION_ABSOLUTE_HOURS,
      secureCookies: data.NODE_ENV === 'production',
      loginMaxFailedAttempts: data.LOGIN_MAX_FAILED_ATTEMPTS,
      loginLockMinutes: data.LOGIN_LOCK_MINUTES,
      loginRateLimitPerEmail: data.LOGIN_RATE_LIMIT_PER_EMAIL,
      loginRateLimitPerIp: data.LOGIN_RATE_LIMIT_PER_IP,
      loginRateWindowMinutes: data.LOGIN_RATE_WINDOW_MINUTES,
      resetRateLimitPerEmail: data.RESET_RATE_LIMIT_PER_EMAIL,
      resetRateLimitPerIp: data.RESET_RATE_LIMIT_PER_IP,
      resetRateWindowMinutes: data.RESET_RATE_WINDOW_MINUTES,
    },
  };
}
