import { Inject, Injectable } from '@nestjs/common';
import type { Tenant } from '../database/database.types.js';
import type { RoleSafetyGate } from '../database/role-safety.js';
import { PLATFORM_KYSELY, PLATFORM_ROLE_GATE, type PlatformDb } from './platform-db.js';

export interface CreateTenantInput {
  name: string;
  /** a-z و0-9 وشرطات مفردة، من 3 إلى 50 حرفاً (CHECK في القاعدة). لا يُعدَّل بعد الإنشاء. */
  slug: string;
  /** اسم IANA مثل Asia/Riyadh (يُتحقق منه في القاعدة). */
  defaultTimezone: string;
}

/**
 * عمليات مدير المنصة على المدارس (عابرة للمدارس بطبيعتها) بدور school_platform.
 * لا endpoint في الخطوة 01؛ ربطها بحساب مدير المنصة وصلاحيته في الخطوة 02.
 * القيود (الصيغة، التفرد، المنطقة الزمنية) في القاعدة نفسها، فلا تُكرَّر هنا.
 */
@Injectable()
export class PlatformTenantsService {
  constructor(
    @Inject(PLATFORM_KYSELY) private readonly db: PlatformDb,
    @Inject(PLATFORM_ROLE_GATE) private readonly roleGate: RoleSafetyGate,
  ) {}

  async createTenant(input: CreateTenantInput): Promise<Tenant> {
    await this.roleGate.ensureSafe();
    return this.db
      .insertInto('tenants')
      .values({ name: input.name, slug: input.slug, default_timezone: input.defaultTimezone })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async findBySlug(slug: string): Promise<Tenant | undefined> {
    await this.roleGate.ensureSafe();
    return this.db.selectFrom('tenants').selectAll().where('slug', '=', slug).executeTakeFirst();
  }
}
