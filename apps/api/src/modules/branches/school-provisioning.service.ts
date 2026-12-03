import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { TenantDatabase } from '../../database/tenant-database.js';

/**
 * تهيئة مدرسة جديدة: نقطة واحدة تضمن الأدوار الافتراضية (02b) والفرع الرئيسي المخفي (04، DEC-020)
 * في معاملة واحدة. كل مسار ينشئ مدرسة (platform:create-school، ولوحة المنصة 04p) يمر بها.
 * لا تكرر الموجود، فإعادة المحاولة آمنة.
 */
@Injectable()
export class SchoolProvisioningService {
  constructor(@Inject(TenantDatabase) private readonly tenantDb: TenantDatabase) {}

  async provision(tenantId: string): Promise<void> {
    await this.tenantDb.withTenant(tenantId, async (trx) => {
      await sql`select app_seed_default_roles()`.execute(trx);
      await sql`select app_ensure_main_branch()`.execute(trx);
    });
  }
}
