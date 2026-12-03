import { sql } from 'kysely';
import type { PermissionKey } from '@school/shared';
import type { MembershipStatus } from '../../../database/database.types.js';
import {
  resolvePermissions,
  type EffectivePermissions,
  type ResolveOptions,
} from '../../access/effective-permissions.js';
import { auditRow, type AuditEntry } from '../../audit/audit-log.js';
import type { AuthTransaction, ResetRequestStatus, ResetRoute } from './auth-db.js';

/**
 * استعلامات إدارة المستخدمين ومعالجة طلبات إعادة التعيين (الخطوة 02b)، بدور school_auth.
 * دوال "المدرسة" تتطلب setTenantContext: RLS يقصر users على أعضاء المدرسة، والطلبات على
 * الموجهة إليها، وأي تعديل لكلمة المرور أو القفل أو الجلسات على من تسمح به القاعدة.
 * مع setTargetUserContext تُرى عضويات الهدف في مدارس أخرى، لذلك تُقيَّد الاستعلامات هنا
 * بـ tenant_id صراحة حيث يلزم.
 */

// ─── الأعضاء ───

export interface MemberRow {
  membershipId: string;
  userId: string;
  status: MembershipStatus;
  isOwner: boolean;
}

export async function findMembershipInTenant(
  trx: AuthTransaction,
  tenantId: string,
  userId: string,
): Promise<MemberRow | undefined> {
  return trx
    .selectFrom('school_memberships')
    .select(['id as membershipId', 'user_id as userId', 'status', 'is_owner as isOwner'])
    .where('tenant_id', '=', tenantId)
    .where('user_id', '=', userId)
    .executeTakeFirst();
}

export interface DirectoryRow {
  membershipId: string;
  userId: string;
  fullName: string;
  email: string;
  status: MembershipStatus;
  isOwner: boolean;
  isLocked: boolean;
}

/** دليل أعضاء المدرسة الحالية: لا password_hash ولا عضويات مدارس أخرى. */
export async function listDirectory(
  trx: AuthTransaction,
  tenantId: string,
): Promise<DirectoryRow[]> {
  return trx
    .selectFrom('school_memberships as m')
    .innerJoin('users as u', 'u.id', 'm.user_id')
    .select([
      'm.id as membershipId',
      'u.id as userId',
      'u.full_name as fullName',
      'u.email as email',
      'm.status as status',
      'm.is_owner as isOwner',
      sql<boolean>`u.locked_until is not null and u.locked_until > now()`.as('isLocked'),
    ])
    .where('m.tenant_id', '=', tenantId)
    .orderBy('u.full_name')
    .orderBy('u.id')
    .execute();
}

/** الصلاحيات من app_member_grants (التعريف نفسه الذي يستعمله حارس الصلاحيات). */
export async function loadMemberPermissions(
  trx: AuthTransaction,
  tenantId: string,
  userId: string,
  options: ResolveOptions = {},
): Promise<EffectivePermissions> {
  const membership = await findMembershipInTenant(trx, tenantId, userId);
  if (membership === undefined) return resolvePermissions(undefined, []);
  const { rows } = await sql<{
    permission: string;
    scopeType: string;
    scopeId: string | null;
  }>`select permission, scope_type as "scopeType", scope_id as "scopeId"
     from app_member_grants(${userId}::uuid)`.execute(trx);
  return resolvePermissions(membership, rows, options);
}

export async function permissionHolders(
  trx: AuthTransaction,
  key: PermissionKey,
): Promise<string[]> {
  const { rows } = await sql<{ userId: string }>`
    select h as "userId" from app_permission_holders(${key}) as h`.execute(trx);
  return rows.map((row) => row.userId);
}

export async function setMembershipStatus(
  trx: AuthTransaction,
  membershipId: string,
  status: MembershipStatus,
): Promise<void> {
  const result = await trx
    .updateTable('school_memberships')
    .set({ status })
    .where('id', '=', membershipId)
    .executeTakeFirst();
  if (Number(result.numUpdatedRows) !== 1) {
    throw new Error('رفضت القاعدة تعديل العضوية رغم موافقة الخدمة: تعارض بين القاعدتين');
  }
}

// ─── الأدوار والإسناد ───

export interface RoleRow {
  id: string;
  name: string;
  permissions: string[];
  systemKey: string | null;
}

export async function findRoles(
  trx: AuthTransaction,
  roleIds: readonly string[],
): Promise<RoleRow[]> {
  if (roleIds.length === 0) return [];
  return trx
    .selectFrom('roles')
    .select(['id', 'name', 'permissions', 'system_key as systemKey'])
    .where('id', 'in', [...roleIds])
    .execute();
}

/** أدوار العضوية بنطاق tenant (النطاق الوحيد في 02b). */
export async function listMembershipRoleIds(
  trx: AuthTransaction,
  membershipId: string,
): Promise<string[]> {
  const rows = await trx
    .selectFrom('membership_roles')
    .select('role_id')
    .where('membership_id', '=', membershipId)
    .where('scope_type', '=', 'tenant')
    .execute();
  return rows.map((row) => row.role_id).sort();
}

export async function insertMembershipRoles(
  trx: AuthTransaction,
  input: { tenantId: string; membershipId: string; roleIds: readonly string[]; createdBy: string },
): Promise<void> {
  if (input.roleIds.length === 0) return;
  await trx
    .insertInto('membership_roles')
    .values(
      input.roleIds.map((roleId) => ({
        tenant_id: input.tenantId,
        membership_id: input.membershipId,
        role_id: roleId,
        created_by_user_id: input.createdBy,
      })),
    )
    .execute();
}

export async function deleteMembershipRoles(
  trx: AuthTransaction,
  membershipId: string,
  roleIds: readonly string[],
): Promise<void> {
  if (roleIds.length === 0) return;
  await trx
    .deleteFrom('membership_roles')
    .where('membership_id', '=', membershipId)
    .where('scope_type', '=', 'tenant')
    .where('role_id', 'in', [...roleIds])
    .execute();
}

// ─── التدقيق داخل المدرسة ───

export async function insertSchoolAudit(trx: AuthTransaction, entry: AuditEntry): Promise<void> {
  await trx.insertInto('audit_logs').values(auditRow(entry)).execute();
}

// ─── طلبات إعادة التعيين ───

export interface ResetRequestRow {
  id: string;
  userId: string;
  status: ResetRequestStatus;
  routedTo: ResetRoute;
  targetTenantId: string | null;
  expired: boolean;
}

export async function findResetRequest(
  trx: AuthTransaction,
  requestId: string,
): Promise<ResetRequestRow | undefined> {
  return trx
    .selectFrom('password_reset_requests')
    .select([
      'id',
      'user_id as userId',
      'status',
      'routed_to as routedTo',
      'target_tenant_id as targetTenantId',
      sql<boolean>`expires_at <= now()`.as('expired'),
    ])
    .where('id', '=', requestId)
    .executeTakeFirst();
}

export interface OpenRequestRow {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  routedTo: ResetRoute;
  targetTenantId: string | null;
  requestedAt: Date;
  expiresAt: Date;
}

/** الطلبات المفتوحة غير المنتهية التي يراها السياق الحالي (RLS). */
export async function listOpenRequests(trx: AuthTransaction): Promise<OpenRequestRow[]> {
  return trx
    .selectFrom('password_reset_requests as r')
    .innerJoin('users as u', 'u.id', 'r.user_id')
    .select([
      'r.id as id',
      'r.user_id as userId',
      'u.full_name as fullName',
      'u.email as email',
      'r.routed_to as routedTo',
      'r.target_tenant_id as targetTenantId',
      'r.requested_at as requestedAt',
      'r.expires_at as expiresAt',
    ])
    .where('r.status', '=', 'open')
    .where('r.expires_at', '>', sql<Date>`now()`)
    .orderBy('r.requested_at')
    .orderBy('r.id')
    .execute();
}

export async function markRequestExpired(trx: AuthTransaction, requestId: string): Promise<void> {
  await trx
    .updateTable('password_reset_requests')
    .set({ status: 'expired' })
    .where('id', '=', requestId)
    .where('status', '=', 'open')
    .execute();
}

/** التوجيه لم يعد لهذه المدرسة: يذهب الطلب إلى المنصة (يبقى مفتوحاً). */
export async function rerouteRequestToPlatform(
  trx: AuthTransaction,
  requestId: string,
): Promise<void> {
  await trx
    .updateTable('password_reset_requests')
    .set({ routed_to: 'platform', target_tenant_id: null })
    .where('id', '=', requestId)
    .where('status', '=', 'open')
    .execute();
}

/** يغلق الطلب. يعيد عدد الصفوف (0 = رفضته RLS أو لم يعد مفتوحاً). */
export async function resolveRequest(
  trx: AuthTransaction,
  requestId: string,
  status: 'approved' | 'rejected',
  actorUserId: string,
): Promise<number> {
  const result = await trx
    .updateTable('password_reset_requests')
    .set({ status, resolved_at: sql`now()`, resolved_by_user_id: actorUserId })
    .where('id', '=', requestId)
    .where('status', '=', 'open')
    .executeTakeFirst();
  return Number(result.numUpdatedRows);
}

/** يغلق كل طلبات المستخدم المفتوحة المرئية (إعادة تعيين مباشرة تغني عنها). يعيد معرفاتها. */
export async function approveOpenRequestsOf(
  trx: AuthTransaction,
  userId: string,
  actorUserId: string,
): Promise<string[]> {
  const rows = await trx
    .updateTable('password_reset_requests')
    .set({ status: 'approved', resolved_at: sql`now()`, resolved_by_user_id: actorUserId })
    .where('user_id', '=', userId)
    .where('status', '=', 'open')
    .returning('id')
    .execute();
  return rows.map((row) => row.id);
}
