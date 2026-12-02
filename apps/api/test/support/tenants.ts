import { randomUUID } from 'node:crypto';
import type { Tenant } from '../../src/database/database.types.js';
import { inspectConnectionRole, RoleSafetyGate } from '../../src/database/role-safety.js';
import { createPlatformDb } from '../../src/platform/platform-db.js';
import {
  PlatformTenantsService,
  type CreateTenantInput,
} from '../../src/platform/platform-tenants.service.js';
import { testDatabaseUrls } from './db.js';

export interface TenantPair {
  a: Tenant;
  b: Tenant;
}

/** slug فريد لكل تشغيل (القاعدة لا تُفرَّغ بين ملفات الاختبار، ولا حذف للمدارس). */
export function uniqueSlug(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

/** يشغّل الدالة بخدمة المنصة الحقيقية (دور school_platform) ثم يغلق مجمّعها. */
export async function withPlatformTenants<T>(
  fn: (service: PlatformTenantsService) => Promise<T>,
): Promise<T> {
  const db = createPlatformDb(testDatabaseUrls().platform);
  try {
    const gate = new RoleSafetyGate('TEST_PLATFORM_DATABASE_URL', () => inspectConnectionRole(db));
    return await fn(new PlatformTenantsService(db, gate));
  } finally {
    await db.destroy();
  }
}

/** ينشئ مدرسة اصطناعية بمسار المنصة. */
export function createTestTenant(overrides: Partial<CreateTenantInput> = {}): Promise<Tenant> {
  return withPlatformTenants((service) =>
    service.createTenant({
      name: 'مدرسة اختبار',
      slug: uniqueSlug('test'),
      defaultTimezone: 'Asia/Riyadh',
      ...overrides,
    }),
  );
}

/**
 * مدرستان اصطناعيتان A وB لاختبارات العزل. أعد استعمالها في كل خطوة قادمة:
 * كل جدول جديد يُختبر بأن سياق A لا يقرأ ولا يكتب ولا يحذف سجلات B.
 */
export async function createTenantPair(): Promise<TenantPair> {
  return withPlatformTenants(async (service) => ({
    a: await service.createTenant({
      name: 'مدرسة أ',
      slug: uniqueSlug('school-a'),
      defaultTimezone: 'Asia/Riyadh',
    }),
    b: await service.createTenant({
      name: 'مدرسة ب',
      slug: uniqueSlug('school-b'),
      defaultTimezone: 'Africa/Cairo',
    }),
  }));
}
