import { sql } from 'kysely';
import type { RequestMeta } from '../auth-context.js';
import type {
  AuthAuditEvent,
  AuthTransaction,
  ResetRoute,
  SessionRevokeReason,
} from './auth-db.js';

/**
 * استعلامات الهوية بدور school_auth. كل دالة تأخذ معاملة من AuthDb.transaction.
 * الأوقات تُحسب بساعة القاعدة (now()) لا بساعة الخادم، فلا يختلف حساب الانتهاء بين نسختين.
 * داخلية لـ AuthModule.
 */

// ─── المستخدمون ───

export interface UserForLogin {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string;
  isActive: boolean;
  isPlatformAdmin: boolean;
  mustChangePassword: boolean;
  isLocked: boolean;
  tempPasswordExpired: boolean;
}

/** البريد يصل مُطبَّعاً (trim + lowercase)، والمقارنة على lower(email) تطابق الفهرس الفريد. */
export async function findUserByEmail(
  trx: AuthTransaction,
  normalizedEmail: string,
): Promise<UserForLogin | undefined> {
  return trx
    .selectFrom('users')
    .select([
      'id',
      'email',
      'full_name as fullName',
      'password_hash as passwordHash',
      'is_active as isActive',
      'is_platform_admin as isPlatformAdmin',
      'must_change_password as mustChangePassword',
      sql<boolean>`locked_until is not null and locked_until > now()`.as('isLocked'),
      sql<boolean>`must_change_password and temp_password_expires_at is not null
                   and temp_password_expires_at <= now()`.as('tempPasswordExpired'),
    ])
    .where(sql`lower(email)`, '=', normalizedEmail)
    .executeTakeFirst();
}

export async function findUserById(
  trx: AuthTransaction,
  userId: string,
): Promise<UserForLogin | undefined> {
  return trx
    .selectFrom('users')
    .select([
      'id',
      'email',
      'full_name as fullName',
      'password_hash as passwordHash',
      'is_active as isActive',
      'is_platform_admin as isPlatformAdmin',
      'must_change_password as mustChangePassword',
      sql<boolean>`locked_until is not null and locked_until > now()`.as('isLocked'),
      sql<boolean>`must_change_password and temp_password_expires_at is not null
                   and temp_password_expires_at <= now()`.as('tempPasswordExpired'),
    ])
    .where('id', '=', userId)
    .executeTakeFirst();
}

export async function emailExists(trx: AuthTransaction, normalizedEmail: string): Promise<boolean> {
  const row = await trx
    .selectFrom('users')
    .select('id')
    .where(sql`lower(email)`, '=', normalizedEmail)
    .executeTakeFirst();
  return row !== undefined;
}

/**
 * يسجل محاولة خاطئة ذرياً: يزيد العداد، وعند بلوغ الحد يقفل الحساب ويصفّر العداد.
 * يعيد true إن قُفل الحساب الآن.
 */
export async function recordFailedPassword(
  trx: AuthTransaction,
  userId: string,
  maxAttempts: number,
  lockMinutes: number,
): Promise<boolean> {
  const row = await trx
    .updateTable('users')
    .set({
      failed_login_count: sql`case when failed_login_count + 1 >= ${maxAttempts}::int
                                   then 0 else failed_login_count + 1 end`,
      locked_until: sql`case when failed_login_count + 1 >= ${maxAttempts}::int
                             then now() + make_interval(mins => ${lockMinutes}::int)
                             else locked_until end`,
    })
    .where('id', '=', userId)
    .returning(sql<boolean>`locked_until is not null and locked_until > now()`.as('locked'))
    .executeTakeFirstOrThrow();
  return row.locked;
}

export async function recordSuccessfulLogin(trx: AuthTransaction, userId: string): Promise<void> {
  await trx
    .updateTable('users')
    .set({ failed_login_count: 0, locked_until: null, last_login_at: sql`now()` })
    .where('id', '=', userId)
    .execute();
}

/** كلمة مرور جديدة يختارها المستخدم: تنهي حالة الكلمة المؤقتة والقفل. */
export async function setChosenPassword(
  trx: AuthTransaction,
  userId: string,
  passwordHash: string,
): Promise<void> {
  await trx
    .updateTable('users')
    .set({
      password_hash: passwordHash,
      must_change_password: false,
      temp_password_expires_at: null,
      password_changed_at: sql`now()`,
      failed_login_count: 0,
      locked_until: null,
    })
    .where('id', '=', userId)
    .execute();
}

/** كلمة مؤقتة (إعادة تعيين): تُجبر على التغيير، صالحة لمدة محددة، وتصفّر القفل. */
export async function setTemporaryPassword(
  trx: AuthTransaction,
  userId: string,
  passwordHash: string,
  ttlHours: number,
): Promise<number> {
  const result = await trx
    .updateTable('users')
    .set({
      password_hash: passwordHash,
      must_change_password: true,
      temp_password_expires_at: sql`now() + make_interval(hours => ${ttlHours}::int)`,
      password_changed_at: sql`now()`,
      failed_login_count: 0,
      locked_until: null,
    })
    .where('id', '=', userId)
    .executeTakeFirst();
  return Number(result.numUpdatedRows);
}

/** فك قفل الدخول (02b). يعيد عدد الصفوف (0 إن رفضته سياسة RLS في سياق مدرسة). */
export async function unlockUser(trx: AuthTransaction, userId: string): Promise<number> {
  const result = await trx
    .updateTable('users')
    .set({ failed_login_count: 0, locked_until: null })
    .where('id', '=', userId)
    .executeTakeFirst();
  return Number(result.numUpdatedRows);
}

export interface NewUserInput {
  email: string;
  fullName: string;
  passwordHash: string;
  isPlatformAdmin: boolean;
  tempPasswordTtlHours: number;
}

/** مستخدم جديد بكلمة مؤقتة دائماً (AUTH-002): يُجبر على تغييرها عند أول دخول. */
export async function insertUserWithTempPassword(
  trx: AuthTransaction,
  input: NewUserInput,
): Promise<string> {
  const row = await trx
    .insertInto('users')
    .values({
      email: input.email,
      full_name: input.fullName,
      password_hash: input.passwordHash,
      is_platform_admin: input.isPlatformAdmin,
      must_change_password: true,
      temp_password_expires_at: sql`now() + make_interval(hours => ${input.tempPasswordTtlHours}::int)`,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

export async function platformAdminExists(trx: AuthTransaction): Promise<boolean> {
  const row = await trx
    .selectFrom('users')
    .select('id')
    .where('is_platform_admin', '=', true)
    .executeTakeFirst();
  return row !== undefined;
}

// ─── العضويات والمدارس (تتطلب setUserContext للمستخدم نفسه) ───

export interface ActiveSchool {
  id: string;
  name: string;
  isOwner: boolean;
}

/** المدارس التي يملك فيها المستخدم عضوية نشطة والمدرسة نفسها نشطة. */
export async function listActiveSchools(
  trx: AuthTransaction,
  userId: string,
): Promise<ActiveSchool[]> {
  return trx
    .selectFrom('school_memberships as m')
    .innerJoin('tenants as t', 't.id', 'm.tenant_id')
    .select(['t.id as id', 't.name as name', 'm.is_owner as isOwner'])
    .where('m.user_id', '=', userId)
    .where('m.status', '=', 'active')
    .where('t.status', '=', 'active')
    .orderBy('t.name')
    .orderBy('t.id')
    .execute();
}

export async function hasActiveAccessToSchool(
  trx: AuthTransaction,
  userId: string,
  tenantId: string,
): Promise<boolean> {
  const row = await trx
    .selectFrom('school_memberships as m')
    .innerJoin('tenants as t', 't.id', 'm.tenant_id')
    .select('m.id')
    .where('m.user_id', '=', userId)
    .where('m.tenant_id', '=', tenantId)
    .where('m.status', '=', 'active')
    .where('t.status', '=', 'active')
    .executeTakeFirst();
  return row !== undefined;
}

/**
 * كل عضويات المستخدم أياً كانت حالتها: أساس توجيه طلب إعادة التعيين. يتطلب setUserContext
 * (المستخدم نفسه) أو setTargetUserContext (عملية إدارية، 02b) لرؤيتها عبر المدارس.
 */
export async function listAllMemberships(
  trx: AuthTransaction,
  userId: string,
): Promise<Array<{ tenantId: string; isOwner: boolean; isActive: boolean }>> {
  return trx
    .selectFrom('school_memberships')
    .select([
      'tenant_id as tenantId',
      'is_owner as isOwner',
      sql<boolean>`status = 'active'`.as('isActive'),
    ])
    .where('user_id', '=', userId)
    .execute();
}

/** يتطلب setTenantContext للمدرسة نفسها (سياسة العزل القياسية). */
export async function insertMembership(
  trx: AuthTransaction,
  input: { tenantId: string; userId: string; isOwner: boolean },
): Promise<string> {
  const row = await trx
    .insertInto('school_memberships')
    .values({ tenant_id: input.tenantId, user_id: input.userId, is_owner: input.isOwner })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

// ─── الجلسات ───

export interface SessionLookup {
  sessionId: string;
  userId: string;
  selectedTenantId: string | null;
  revoked: boolean;
  absoluteExpired: boolean;
  idleExpired: boolean;
  touchDue: boolean;
  userActive: boolean;
  isPlatformAdmin: boolean;
  mustChangePassword: boolean;
}

/** أقل فاصل بين تحديثين لـ last_seen_at: لا كتابة في كل طلب. */
const TOUCH_INTERVAL_SECONDS = 60;

export async function findSessionByTokenHash(
  trx: AuthTransaction,
  tokenHash: Buffer,
  idleMinutes: number,
): Promise<SessionLookup | undefined> {
  return trx
    .selectFrom('sessions as s')
    .innerJoin('users as u', 'u.id', 's.user_id')
    .select([
      's.id as sessionId',
      's.user_id as userId',
      's.selected_tenant_id as selectedTenantId',
      sql<boolean>`s.revoked_at is not null`.as('revoked'),
      sql<boolean>`s.absolute_expires_at <= now()`.as('absoluteExpired'),
      sql<boolean>`s.last_seen_at <= now() - make_interval(mins => ${idleMinutes}::int)`.as(
        'idleExpired',
      ),
      sql<boolean>`s.last_seen_at <= now() - make_interval(secs => ${TOUCH_INTERVAL_SECONDS}::int)`.as(
        'touchDue',
      ),
      'u.is_active as userActive',
      'u.is_platform_admin as isPlatformAdmin',
      'u.must_change_password as mustChangePassword',
    ])
    .where('s.token_hash', '=', tokenHash)
    .executeTakeFirst();
}

export async function insertSession(
  trx: AuthTransaction,
  input: { tokenHash: Buffer; userId: string; absoluteHours: number; meta: RequestMeta },
): Promise<string> {
  const row = await trx
    .insertInto('sessions')
    .values({
      token_hash: input.tokenHash,
      user_id: input.userId,
      absolute_expires_at: sql`now() + make_interval(hours => ${input.absoluteHours}::int)`,
      ip: input.meta.ip,
      user_agent: input.meta.userAgent,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

export async function touchSession(trx: AuthTransaction, sessionId: string): Promise<void> {
  await trx
    .updateTable('sessions')
    .set({ last_seen_at: sql`now()` })
    .where('id', '=', sessionId)
    .execute();
}

export async function setSelectedSchool(
  trx: AuthTransaction,
  sessionId: string,
  tenantId: string | null,
): Promise<void> {
  await trx
    .updateTable('sessions')
    .set({ selected_tenant_id: tenantId })
    .where('id', '=', sessionId)
    .execute();
}

export async function revokeSession(
  trx: AuthTransaction,
  sessionId: string,
  reason: SessionRevokeReason,
): Promise<void> {
  await trx
    .updateTable('sessions')
    .set({ revoked_at: sql`now()`, revoke_reason: reason })
    .where('id', '=', sessionId)
    .where('revoked_at', 'is', null)
    .execute();
}

/**
 * يلغي الجلسة التي يحملها cookie الطلب إن كانت صالحة (غير ملغاة ولم تنتهِ)، بسبب 'superseded'.
 * يعيد معرّفها أو undefined. الجلسة المنتهية تُترك ليلغيها AuthGuard بسبب 'expired'.
 */
export async function revokeSupersededSession(
  trx: AuthTransaction,
  tokenHash: Buffer,
  idleMinutes: number,
): Promise<string | undefined> {
  const row = await trx
    .updateTable('sessions')
    .set({ revoked_at: sql`now()`, revoke_reason: 'superseded' })
    .where('token_hash', '=', tokenHash)
    .where('revoked_at', 'is', null)
    .where('absolute_expires_at', '>', sql<Date>`now()`)
    .where('last_seen_at', '>', sql<Date>`now() - make_interval(mins => ${idleMinutes}::int)`)
    .returning('id')
    .executeTakeFirst();
  return row?.id;
}

/** يلغي كل جلسات المستخدم النشطة، عدا `exceptSessionId` إن أُعطي. يعيد عددها. */
export async function revokeUserSessions(
  trx: AuthTransaction,
  userId: string,
  reason: SessionRevokeReason,
  exceptSessionId?: string,
): Promise<number> {
  let query = trx
    .updateTable('sessions')
    .set({ revoked_at: sql`now()`, revoke_reason: reason })
    .where('user_id', '=', userId)
    .where('revoked_at', 'is', null);
  if (exceptSessionId !== undefined) query = query.where('id', '<>', exceptSessionId);
  const result = await query.executeTakeFirst();
  return Number(result.numUpdatedRows);
}

// ─── طلبات إعادة التعيين ───

/** الطلبات المفتوحة المنتهية تصبح expired قبل إنشاء طلب جديد. */
export async function expireStaleResetRequests(
  trx: AuthTransaction,
  userId: string,
): Promise<void> {
  await trx
    .updateTable('password_reset_requests')
    .set({ status: 'expired' })
    .where('user_id', '=', userId)
    .where('status', '=', 'open')
    .where(sql<boolean>`expires_at <= now()`)
    .execute();
}

/** لا يضاعف الطلب المفتوح (الفهرس الجزئي). يعيد true إن أُنشئ طلب جديد. */
export async function insertResetRequestIfNoneOpen(
  trx: AuthTransaction,
  input: {
    userId: string;
    routedTo: ResetRoute;
    targetTenantId: string | null;
    ttlDays: number;
    requesterIp: string | null;
  },
): Promise<boolean> {
  const result = await trx
    .insertInto('password_reset_requests')
    .values({
      user_id: input.userId,
      routed_to: input.routedTo,
      target_tenant_id: input.targetTenantId,
      expires_at: sql`now() + make_interval(days => ${input.ttlDays}::int)`,
      requester_ip: input.requesterIp,
    })
    .onConflict((oc) => oc.column('user_id').where('status', '=', 'open').doNothing())
    .executeTakeFirst();
  return Number(result.numInsertedOrUpdatedRows ?? 0n) > 0;
}

// ─── التدقيق ───

export interface AuthAuditEntry {
  event: AuthAuditEvent;
  userId?: string | null;
  selectedTenantId?: string | null;
  sessionId?: string | null;
  meta?: RequestMeta;
  /** السبب وما شابه فقط: لا كلمات مرور ولا رموز ولا بريد. */
  details?: Record<string, unknown>;
}

export async function insertAuthAudit(trx: AuthTransaction, entry: AuthAuditEntry): Promise<void> {
  await trx
    .insertInto('auth_audit_logs')
    .values({
      event: entry.event,
      user_id: entry.userId ?? null,
      selected_tenant_id: entry.selectedTenantId ?? null,
      session_id: entry.sessionId ?? null,
      ip: entry.meta?.ip ?? null,
      user_agent: entry.meta?.userAgent ?? null,
      request_id: entry.meta?.requestId ?? null,
      details: entry.details ?? {},
    })
    .execute();
}

// ─── حد المعدل (نافذة ثابتة) ───

/** يزيد عداد النافذة الحالية ذرياً ويعيد قيمته بعد الزيادة. */
export async function hitRateLimit(
  trx: AuthTransaction,
  bucket: string,
  windowMinutes: number,
): Promise<number> {
  const windowSeconds = windowMinutes * 60;
  const row = await trx
    .insertInto('auth_rate_limits')
    .values({
      bucket,
      window_start: sql`to_timestamp(floor(extract(epoch from now()) / ${windowSeconds}::int) * ${windowSeconds}::int)`,
    })
    .onConflict((oc) =>
      oc.columns(['bucket', 'window_start']).doUpdateSet({
        count: sql`auth_rate_limits.count + 1`,
      }),
    )
    .returning('count')
    .executeTakeFirstOrThrow();
  return row.count;
}
