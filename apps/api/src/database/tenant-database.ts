import { AsyncLocalStorage } from 'node:async_hooks';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_KYSELY, APP_ROLE_GATE } from './database.tokens.js';
import type { Db, TenantTransaction } from './database.types.js';
import type { RoleSafetyGate } from './role-safety.js';
import { assertTenantId, TenantContextError } from './tenant-id.js';

/** على مستوى الوحدة (لا النسخة): يكشف التداخل حتى بين نسختين مختلفتين من الخدمة. */
const activeTenantScope = new AsyncLocalStorage<{ tenantId: string }>();

/**
 * البوابة الوحيدة لبيانات المدارس. كل استعلام على جدول تابع لمدرسة يمر عبر withTenant:
 * تفتح معاملة، وتضبط app.tenant_id محلياً للمعاملة، ثم تنفذ الدالة. سياسات RLS في القاعدة
 * هي الضمان؛ هذه الخدمة تضبط السياق فقط ولا تضيف شروط tenant_id.
 */
@Injectable()
export class TenantDatabase {
  constructor(
    @Inject(APP_KYSELY) private readonly db: Db,
    @Inject(APP_ROLE_GATE) private readonly roleGate: RoleSafetyGate,
  ) {}

  /**
   * ينفذ `fn` داخل معاملة سياقها المدرسة `tenantId`.
   * - `tenantId` يجب أن يكون uuid صالحاً (يُفحص قبل أي اتصال).
   * - الاستدعاء المتداخل (withTenant داخل withTenant) يرمي TenantContextError:
   *   استعمل `trx` الممرَّرة بدل فتح معاملة ثانية.
   * - لا استعلام قبل التحقق من أن دور الاتصال لا يتجاوز RLS (RoleSafetyGate).
   * - أي خطأ داخل `fn` يتراجع عن المعاملة كاملة، ويزول السياق بانتهائها.
   */
  async withTenant<T>(tenantId: string, fn: (trx: TenantTransaction) => Promise<T>): Promise<T> {
    if (activeTenantScope.getStore() !== undefined) {
      throw new TenantContextError(
        'withTenant متداخل غير مدعوم: استعمل المعاملة الممرَّرة (trx) بدل فتح سياق جديد.',
      );
    }
    assertTenantId(tenantId);
    await this.roleGate.ensureSafe();

    return activeTenantScope.run({ tenantId }, () =>
      this.db.transaction().execute(async (trx) => {
        // معامل مُمرَّر (لا دمج نصوص)، وtrue = محلي للمعاملة فلا يتسرب إلى الاتصال في الـ pool.
        await sql`select set_config('app.tenant_id', ${tenantId}, true)`.execute(trx);
        return fn(trx as TenantTransaction);
      }),
    );
  }
}
