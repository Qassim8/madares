import type { INestApplication } from '@nestjs/common';
import type { DefaultRoleKey, PermissionKey } from '@school/shared';
import type { Client } from 'pg';
import { asApp, asAuth, asOwner } from './db.js';
import { createTestUser, TestClient, type TestUser, type TestUserOptions } from './auth.js';

/**
 * مساعدات الأدوار والصلاحيات (الخطوة 02b). الكتابة بالأدوار الحقيقية: الأدوار بدور school_app،
 * والإسناد بدور school_auth (الكاتب الوحيد)، وكلاهما بسياق المدرسة.
 */

async function inTenantTx<T>(
  client: Client,
  tenantId: string,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  await client.query('BEGIN');
  try {
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

let roleCounter = 0;

/** دور مخصص بصلاحيات معطاة (school_app). */
export async function createRole(
  tenantId: string,
  permissions: readonly string[],
  name = `دور اختبار ${String((roleCounter += 1))}-${String(Date.now())}`,
): Promise<string> {
  return asApp((client) =>
    inTenantTx(client, tenantId, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO roles (tenant_id, name, permissions) VALUES ($1, $2, $3) RETURNING id`,
        [tenantId, name, [...permissions].sort()],
      );
      const id = rows[0]?.id;
      if (!id) throw new Error('لم يُنشأ الدور');
      return id;
    }),
  );
}

/** يسند دوراً لعضوية المستخدم في المدرسة (school_auth). */
export async function assignRole(tenantId: string, userId: string, roleId: string): Promise<void> {
  await asAuth((client) =>
    inTenantTx(client, tenantId, async (c) => {
      await c.query(
        `INSERT INTO membership_roles (tenant_id, membership_id, role_id)
         SELECT $1, m.id, $3 FROM school_memberships m
         WHERE m.tenant_id = $1 AND m.user_id = $2`,
        [tenantId, userId, roleId],
      );
    }),
  );
}

/** يُنشئ دوراً بالصلاحيات ويسنده. يعيد معرّف الدور. */
export async function grantPermissions(
  tenantId: string,
  userId: string,
  permissions: readonly PermissionKey[],
): Promise<string> {
  const roleId = await createRole(tenantId, permissions);
  await assignRole(tenantId, userId, roleId);
  return roleId;
}

export async function seedDefaultRoles(tenantId: string): Promise<void> {
  await asApp((client) =>
    inTenantTx(client, tenantId, async (c) => {
      await c.query('SELECT app_seed_default_roles()');
    }),
  );
}

export async function systemRoleId(tenantId: string, key: DefaultRoleKey): Promise<string> {
  return asApp((client) =>
    inTenantTx(client, tenantId, async (c) => {
      const { rows } = await c.query<{ id: string }>('SELECT id FROM roles WHERE system_key = $1', [
        key,
      ]);
      const id = rows[0]?.id;
      if (!id) throw new Error(`لا دور افتراضي ${key}`);
      return id;
    }),
  );
}

export interface MemberOptions extends TestUserOptions {
  isOwner?: boolean;
  permissions?: readonly PermissionKey[];
}

/** عضو في مدرسة (وربما مدارس أخرى عبر memberships) بصلاحيات عبر دور مخصص. */
export async function createMember(
  tenantId: string,
  options: MemberOptions = {},
): Promise<TestUser> {
  const user = await createTestUser({
    ...options,
    memberships: [{ tenantId, isOwner: options.isOwner ?? false }, ...(options.memberships ?? [])],
  });
  if (options.permissions !== undefined && options.permissions.length > 0) {
    await grantPermissions(tenantId, user.id, options.permissions);
  }
  return user;
}

/** عميل مسجّل الدخول واختار المدرسة. */
export async function schoolClient(
  app: INestApplication,
  user: TestUser,
  tenantId: string,
): Promise<TestClient> {
  const client = new TestClient(app);
  await client.loginOk(user);
  await client.post('/api/auth/select-school', { schoolId: tenantId }).expect(200);
  return client;
}

export interface SchoolAuditRow {
  action: string;
  actor_user_id: string | null;
  entity_type: string;
  entity_id: string | null;
  reason: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

/** سجل التدقيق داخل المدرسة (قراءة بدور المالك وبسياق المدرسة، للتحقق فقط). */
export async function schoolAudit(tenantId: string, action?: string): Promise<SchoolAuditRow[]> {
  return asOwner((client) =>
    inTenantTx(client, tenantId, async (c) => {
      const { rows } = await c.query<SchoolAuditRow>(
        `SELECT action, actor_user_id, entity_type, entity_id, reason, before, after
         FROM audit_logs WHERE ($1::text IS NULL OR action = $1) ORDER BY occurred_at, id`,
        [action ?? null],
      );
      return rows;
    }),
  );
}

export interface ResetRequestRow {
  id: string;
  status: string;
  routed_to: string;
  target_tenant_id: string | null;
  resolved_by_user_id: string | null;
}

/** طلبات إعادة التعيين للمستخدم (المالك بلا FORCE على هذا الجدول). */
export async function resetRequestsOf(userId: string): Promise<ResetRequestRow[]> {
  return asOwner(async (client) => {
    const { rows } = await client.query<ResetRequestRow>(
      `SELECT id, status, routed_to, target_tenant_id, resolved_by_user_id
       FROM password_reset_requests WHERE user_id = $1 ORDER BY requested_at, id`,
      [userId],
    );
    return rows;
  });
}

/** طلب "نسيت كلمة المرور" بالمسار العام الحقيقي. يعيد الطلب المفتوح المنشأ. */
export async function requestReset(
  app: INestApplication,
  user: TestUser,
): Promise<ResetRequestRow> {
  await new TestClient(app)
    .post('/api/auth/password-reset-requests', { email: user.email })
    .expect(202);
  const open = (await resetRequestsOf(user.id)).filter((r) => r.status === 'open');
  const request = open.at(-1);
  if (!request) throw new Error('لم يُنشأ طلب مفتوح');
  return request;
}

/** عضوية إضافية بعد الإنشاء (school_auth بسياق المدرسة، كما يفعل AuthModule). */
export async function addMembership(tenantId: string, userId: string): Promise<void> {
  await asAuth((client) =>
    inTenantTx(client, tenantId, async (c) => {
      await c.query('INSERT INTO school_memberships (tenant_id, user_id) VALUES ($1, $2)', [
        tenantId,
        userId,
      ]);
    }),
  );
}

/** يقفل الحساب (محاكاة 5 محاولات خاطئة) بدور المالك. */
export async function lockUser(userId: string): Promise<void> {
  await asOwner((client) =>
    client.query(`UPDATE users SET locked_until = now() + interval '15 minutes' WHERE id = $1`, [
      userId,
    ]),
  );
}

export async function isLocked(userId: string): Promise<boolean> {
  return asOwner(async (client) => {
    const { rows } = await client.query<{ locked: boolean }>(
      `SELECT locked_until IS NOT NULL AND locked_until > now() AS locked FROM users WHERE id = $1`,
      [userId],
    );
    return rows[0]?.locked ?? false;
  });
}
