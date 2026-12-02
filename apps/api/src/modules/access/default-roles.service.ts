import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { TenantDatabase } from '../../database/tenant-database.js';

/**
 * الأدوار الافتراضية لمدرسة جديدة (الخطوة 02b): الدالة app_seed_default_roles في القاعدة هي
 * التعريف الذي يستعمله الترحيل للمدارس الموجودة أيضاً، وDEFAULT_ROLES في packages/shared يطابقها
 * (اختبار تكامل). لا تكرر الموجود، فإعادة التشغيل آمنة.
 */
@Injectable()
export class DefaultRolesService {
  constructor(@Inject(TenantDatabase) private readonly tenantDb: TenantDatabase) {}

  async seed(tenantId: string): Promise<void> {
    await this.tenantDb.withTenant(tenantId, async (trx) => {
      await sql`select app_seed_default_roles()`.execute(trx);
    });
  }
}
