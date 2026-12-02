import { Inject, Injectable } from '@nestjs/common';
import type { PermissionKey, PermissionScope } from '@school/shared';
import { sql } from 'kysely';
import type { TenantTransaction } from '../../database/database.types.js';
import { TenantDatabase } from '../../database/tenant-database.js';
import { permissionDenied } from './access-errors.js';
import { accessLockKey } from './access.constants.js';
import {
  hasPermission,
  resolvePermissions,
  scopesFor,
  type EffectivePermissions,
  type ResolveOptions,
} from './effective-permissions.js';

/**
 * فحص الصلاحيات على الخادم (الخطوة 02b)، من القاعدة في كل استدعاء: لا كاش، فتعديل أدوار مستخدم
 * أو صلاحيات دور يسري في الطلب التالي مباشرة. يحقنها أي module:
 *
 *   await this.permissions.assertIn(trx, auth.userId, 'fees.payment.create');
 *   const scopes = await this.permissions.allowedScopesIn(trx, auth.userId, 'students.read');
 *
 * نسخ `*In(trx, ...)` لمن يعمل داخل withTenant (لا withTenant متداخل).
 */
@Injectable()
export class PermissionService {
  constructor(@Inject(TenantDatabase) private readonly tenantDb: TenantDatabase) {}

  effective(tenantId: string, userId: string): Promise<EffectivePermissions> {
    return this.tenantDb.withTenant(tenantId, (trx) => this.effectiveIn(trx, userId));
  }

  async effectiveIn(
    trx: TenantTransaction,
    userId: string,
    options: ResolveOptions = {},
  ): Promise<EffectivePermissions> {
    const membership = await trx
      .selectFrom('school_memberships')
      .select(['status', 'is_owner as isOwner'])
      .where('user_id', '=', userId)
      .executeTakeFirst();
    if (membership === undefined) return resolvePermissions(undefined, []);

    const { rows } = await sql<{
      permission: string;
      scopeType: string;
      scopeId: string | null;
    }>`select permission, scope_type as "scopeType", scope_id as "scopeId"
       from app_member_grants(${userId}::uuid)`.execute(trx);
    return resolvePermissions(membership, rows, options);
  }

  async has(tenantId: string, userId: string, key: PermissionKey): Promise<boolean> {
    return hasPermission(await this.effective(tenantId, userId), key);
  }

  async hasIn(trx: TenantTransaction, userId: string, key: PermissionKey): Promise<boolean> {
    return hasPermission(await this.effectiveIn(trx, userId), key);
  }

  /** يرمي 403 PERMISSION_DENIED إن لم يملكها. */
  async assertIn(trx: TenantTransaction, userId: string, key: PermissionKey): Promise<void> {
    if (!(await this.hasIn(trx, userId, key))) throw permissionDenied(key);
  }

  /** النطاقات المسموحة (فارغة = لا وصول). في 02b: [{type:'tenant'}] أو []. */
  async allowedScopes(
    tenantId: string,
    userId: string,
    key: PermissionKey,
  ): Promise<readonly PermissionScope[]> {
    return scopesFor(await this.effective(tenantId, userId), key);
  }

  async allowedScopesIn(
    trx: TenantTransaction,
    userId: string,
    key: PermissionKey,
  ): Promise<readonly PermissionScope[]> {
    return scopesFor(await this.effectiveIn(trx, userId), key);
  }

  /** أعضاء المدرسة النشطون (غير المالكين) الذين تمنحهم أدوارهم الصلاحية. */
  async holdersIn(trx: TenantTransaction, key: PermissionKey): Promise<string[]> {
    const { rows } = await sql<{ userId: string }>`
      select h as "userId" from app_permission_holders(${key}) as h`.execute(trx);
    return rows.map((row) => row.userId);
  }

  /** يسلسل تغييرات الصلاحيات في المدرسة الحالية حتى نهاية المعاملة. */
  async lockIn(trx: TenantTransaction, tenantId: string): Promise<void> {
    await sql`select pg_advisory_xact_lock(hashtextextended(${accessLockKey(tenantId)}, 0))`.execute(
      trx,
    );
  }
}
