import { ConfigError, loadConfig } from './app-config.js';

const validEnv = {
  WEB_ORIGIN: 'http://localhost:5173',
  DATABASE_URL: 'postgres://school_app:pw@localhost:5440/school_dev?sslmode=disable',
  PLATFORM_DATABASE_URL: 'postgres://school_platform:pw@localhost:5440/school_dev?sslmode=disable',
  AUTH_DATABASE_URL: 'postgres://school_auth:pw@localhost:5440/school_dev?sslmode=disable',
};

describe('loadConfig', () => {
  it('يقرأ المتغيرات المطلوبة ويطبّق القيم الافتراضية', () => {
    const config = loadConfig(validEnv);

    expect(config).toMatchObject({
      nodeEnv: 'development',
      isProduction: false,
      port: 3000,
      logLevel: 'info',
      webOrigin: 'http://localhost:5173',
      dbPoolMax: 10,
    });
  });

  it('يحوّل المنفذ وحجم المجمّع إلى أرقام', () => {
    const config = loadConfig({ ...validEnv, PORT: '4000', DB_POOL_MAX: '5' });

    expect(config.port).toBe(4000);
    expect(config.dbPoolMax).toBe(5);
  });

  it('يتوقف برسالة واضحة تسمّي كل متغير ناقص', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({})).toThrow(/WEB_ORIGIN/);
    expect(() => loadConfig({})).toThrow(/PLATFORM_DATABASE_URL/);
    expect(() => loadConfig({})).toThrow(/AUTH_DATABASE_URL/);
  });

  it('قيم الجلسات والقفل والمعدل الافتراضية (قرارات الخطوة 02a)', () => {
    const config = loadConfig(validEnv);

    expect(config.trustProxy).toBeUndefined();
    expect(config.auth).toMatchObject({
      poolMax: 5,
      sessionIdleMinutes: 60,
      sessionAbsoluteHours: 12,
      secureCookies: false,
      loginMaxFailedAttempts: 5,
      loginLockMinutes: 15,
      loginRateLimitPerEmail: 10,
      loginRateLimitPerIp: 100,
      loginRateWindowMinutes: 15,
      resetRateLimitPerEmail: 3,
      resetRateLimitPerIp: 20,
      resetRateWindowMinutes: 60,
    });
    expect(loadConfig({ ...validEnv, NODE_ENV: 'production' }).auth.secureCookies).toBe(true);
    expect(loadConfig({ ...validEnv, TRUST_PROXY: '1' }).trustProxy).toBe(1);
  });

  it('يعامل القيمة الفارغة كأنها غير موجودة', () => {
    expect(() => loadConfig({ ...validEnv, DATABASE_URL: '' })).toThrow(/DATABASE_URL/);
  });

  it('يرفض مستوى سجل غير معروف ورابط قاعدة ببروتوكول غير postgres', () => {
    expect(() => loadConfig({ ...validEnv, LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL/);
    expect(() => loadConfig({ ...validEnv, DATABASE_URL: 'http://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });
});
