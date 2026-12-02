import { Inject, Injectable } from '@nestjs/common';
import { sql, type ColumnType, type Generated, type Kysely, type Transaction } from 'kysely';
import { createKysely } from '../../../database/create-pool.js';
import type {
  AuditLogsTable,
  MembershipRolesTable,
  MembershipStatus,
  RolesTable,
  SchoolMembershipsTable,
  TenantsTable,
} from '../../../database/database.types.js';
import { accessLockKey } from '../../access/access.constants.js';
import type { RoleSafetyGate } from '../../../database/role-safety.js';

/**
 * طبقة القاعدة الخاصة بـ AuthModule (دور school_auth). لا يستوردها أحد خارج src/modules/auth
 * (ESLint + src/architecture.spec.ts)، فلا تصل وحدة أعمال إلى password_hash ولا إلى الجلسات.
 * والضمان الأساسي في القاعدة نفسها: school_app بلا أي صلاحية على هذه الجداول.
 */

/** مجمّع صغير: استعلامات المصادقة قصيرة (التحقق من الجلسة في كل طلب، والدخول). */
export const AUTH_POOL_NAME = 'auth';

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type NullableTimestamp = ColumnType<
  Date | null,
  Date | string | null | undefined,
  Date | string | null
>;
type Json = ColumnType<Record<string, unknown>, Record<string, unknown> | undefined, never>;

export interface UsersTable {
  id: Generated<string>;
  email: string;
  full_name: string;
  password_hash: string;
  must_change_password: Generated<boolean>;
  temp_password_expires_at: NullableTimestamp;
  is_active: Generated<boolean>;
  is_platform_admin: Generated<boolean>;
  failed_login_count: Generated<number>;
  locked_until: NullableTimestamp;
  password_changed_at: Generated<Date>;
  last_login_at: NullableTimestamp;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export type SessionRevokeReason =
  'logout' | 'password_changed' | 'expired' | 'user_inactive' | 'admin_reset' | 'superseded';

export interface SessionsTable {
  id: Generated<string>;
  token_hash: Buffer;
  user_id: string;
  selected_tenant_id: string | null;
  created_at: Generated<Date>;
  last_seen_at: Generated<Date>;
  absolute_expires_at: Timestamp;
  revoked_at: NullableTimestamp;
  revoke_reason: SessionRevokeReason | null;
  ip: string | null;
  user_agent: string | null;
}

export type ResetRequestStatus = 'open' | 'approved' | 'rejected' | 'expired';
export type ResetRoute = 'school' | 'platform';

export interface PasswordResetRequestsTable {
  id: Generated<string>;
  user_id: string;
  status: Generated<ResetRequestStatus>;
  routed_to: ResetRoute;
  target_tenant_id: string | null;
  requested_at: Generated<Date>;
  expires_at: Timestamp;
  requester_ip: string | null;
  resolved_at: NullableTimestamp;
  resolved_by_user_id: string | null;
}

export type AuthAuditEvent =
  | 'login_succeeded'
  | 'login_failed'
  | 'login_rate_limited'
  | 'logout'
  | 'password_changed'
  | 'school_selected'
  | 'password_reset_requested'
  | 'password_reset_rate_limited'
  | 'platform_admin_bootstrapped'
  | 'school_owner_created'
  | 'platform_admin_password_reset'
  | 'platform_reset_request_approved'
  | 'platform_reset_request_rejected';

export interface AuthAuditLogsTable {
  id: Generated<string>;
  occurred_at: Generated<Date>;
  event: AuthAuditEvent;
  user_id: string | null;
  selected_tenant_id: string | null;
  session_id: string | null;
  ip: string | null;
  user_agent: string | null;
  request_id: string | null;
  details: Json;
}

export interface AuthRateLimitsTable {
  bucket: string;
  window_start: Timestamp;
  count: Generated<number>;
}

/**
 * ما يراه school_auth فقط. tenants والعضويات مقيدة بسياسات RLS (المستخدم الحالي أو المستهدف أو
 * المدرسة الحالية). roles قراءة فقط، وmembership_roles وaudit_logs بسياق المدرسة (02b).
 */
export interface AuthDatabase {
  users: UsersTable;
  sessions: SessionsTable;
  password_reset_requests: PasswordResetRequestsTable;
  auth_audit_logs: AuthAuditLogsTable;
  auth_rate_limits: AuthRateLimitsTable;
  school_memberships: SchoolMembershipsTable;
  tenants: TenantsTable;
  roles: RolesTable;
  membership_roles: MembershipRolesTable;
  audit_logs: AuditLogsTable;
}

export type AuthKysely = Kysely<AuthDatabase>;
export type AuthTransaction = Transaction<AuthDatabase>;
export type { MembershipStatus };

/** مفتاح حقن Kysely الخاص بـ school_auth. لا يُصدَّر من AuthModule. */
export const AUTH_KYSELY = Symbol('AUTH_KYSELY');
/** بوابة التحقق من دور اتصال AUTH_DATABASE_URL. لا تُصدَّر من AuthModule. */
export const AUTH_ROLE_GATE = Symbol('AUTH_ROLE_GATE');

export function createAuthKysely(connectionString: string, max: number): AuthKysely {
  return createKysely<AuthDatabase>({ connectionString, max, name: AUTH_POOL_NAME });
}

/**
 * يفتح معاملات school_auth بعد التحقق من أن الدور لا يتجاوز RLS ولا يملك الجداول.
 * سياق المستخدم (app.user_id) والمدرسة (app.tenant_id) يُضبطان محلياً للمعاملة فقط.
 */
@Injectable()
export class AuthDb {
  constructor(
    @Inject(AUTH_KYSELY) private readonly db: AuthKysely,
    @Inject(AUTH_ROLE_GATE) private readonly roleGate: RoleSafetyGate,
  ) {}

  async transaction<T>(fn: (trx: AuthTransaction) => Promise<T>): Promise<T> {
    await this.roleGate.ensureSafe();
    return this.db.transaction().execute(fn);
  }
}

/** يقصر رؤية العضويات وأسماء المدارس على هذا المستخدم (سياستا auth_user_memberships وauth_member_tenants). */
export async function setUserContext(trx: AuthTransaction, userId: string): Promise<void> {
  await sql`select set_config('app.user_id', ${userId}, true)`.execute(trx);
}

/**
 * سياق مدرسة: سياسة العزل القياسية على الجداول التابعة، ومنذ 02b يقصر أيضاً users وsessions
 * وpassword_reset_requests على أعضاء هذه المدرسة ومن تسمح قاعدة إعادة التعيين بتعديله.
 */
export async function setTenantContext(trx: AuthTransaction, tenantId: string): Promise<void> {
  await sql`select set_config('app.tenant_id', ${tenantId}, true)`.execute(trx);
}

/**
 * المستخدم المستهدف بعملية إدارية (02b): مستقل عن app.user_id (المستخدم المسجّل). يكشف عضويات
 * الهدف عبر المدارس (سياسة auth_target_memberships) لحساب التوجيه، وهو شرط أي تعديل على
 * كلمة مروره أو قفله أو جلساته من سياق مدرسة (app_auth_school_may_reset).
 */
export async function setTargetUserContext(trx: AuthTransaction, userId: string): Promise<void> {
  await sql`select set_config('app.target_user_id', ${userId}, true)`.execute(trx);
}

/** القفل الاستشاري نفسه الذي يأخذه RolesService (access.constants.ts). */
export async function lockTenantAccess(trx: AuthTransaction, tenantId: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${accessLockKey(tenantId)}, 0))`.execute(
    trx,
  );
}
