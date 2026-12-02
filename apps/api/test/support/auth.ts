import { randomInt, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { CSRF_HEADER, CSRF_HEADER_VALUE, type AuthMeResponse } from '@school/shared';
import request from 'supertest';
import { hashPassword } from '../../src/modules/auth/crypto/password-hasher.js';
import { hashSessionToken } from '../../src/modules/auth/crypto/session-token.js';
import { asAuth, asOwner, asPlatform } from './db.js';

/** كلمة مرور اصطناعية تجتاز السياسة (10+، حرف، رقم، رمز). */
export const TEST_PASSWORD = 'Correct-Horse-42!';

export function uniqueEmail(prefix = 'user'): string {
  return `${prefix}-${randomUUID().slice(0, 12)}@example.test`;
}

/** IP مستقل لكل حالة اختبار (مع TRUST_PROXY=1)، فلا تتداخل عدادات حد المعدل بين الاختبارات. */
export function uniqueIp(): string {
  return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
}

export interface TestMembership {
  tenantId: string;
  isOwner?: boolean;
  status?: 'active' | 'disabled';
}

export interface TestUserOptions {
  email?: string;
  fullName?: string;
  password?: string;
  isActive?: boolean;
  isPlatformAdmin?: boolean;
  mustChangePassword?: boolean;
  /** صلاحية الكلمة المؤقتة بالساعات (سالبة = منتهية). مع mustChangePassword فقط. */
  tempPasswordHours?: number;
  memberships?: TestMembership[];
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
}

/**
 * مستخدم اصطناعي بدور school_auth الحقيقي (INSERT على users والعضويات بسياق المدرسة).
 * الحالات التي لا يملكها school_auth (معطّل) تُضبط بعد الإنشاء بدور المالك، محاكاةً لـ 02b.
 */
export async function createTestUser(options: TestUserOptions = {}): Promise<TestUser> {
  const email = options.email ?? uniqueEmail();
  const password = options.password ?? TEST_PASSWORD;
  const passwordHash = await hashPassword(password);
  const mustChange = options.mustChangePassword ?? false;

  const id = await asAuth(async (client) => {
    await client.query('BEGIN');
    try {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO users (email, full_name, password_hash, is_platform_admin,
                            must_change_password, temp_password_expires_at)
         VALUES ($1, $2, $3, $4, $5,
                 CASE WHEN $5 THEN now() + make_interval(hours => $6::int) END)
         RETURNING id`,
        [
          email,
          options.fullName ?? 'مستخدم اختبار',
          passwordHash,
          options.isPlatformAdmin ?? false,
          mustChange,
          options.tempPasswordHours ?? 24,
        ],
      );
      const userId = rows[0]?.id;
      if (!userId) throw new Error('لم يُنشأ المستخدم');
      for (const membership of options.memberships ?? []) {
        await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [membership.tenantId]);
        await client.query(
          `INSERT INTO school_memberships (tenant_id, user_id, is_owner, status)
           VALUES ($1, $2, $3, $4)`,
          [membership.tenantId, userId, membership.isOwner ?? false, membership.status ?? 'active'],
        );
      }
      await client.query('COMMIT');
      return userId;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });

  if (options.isActive === false) await setUserActive(id, false);
  return { id, email, password };
}

/** تعطيل/تفعيل مستخدم (إدارة المستخدمين في 02b؛ هنا بدور المالك). */
export async function setUserActive(userId: string, active: boolean): Promise<void> {
  await asOwner((client) =>
    client.query('UPDATE users SET is_active = $2 WHERE id = $1', [userId, active]),
  );
}

/** تعطيل عضوية في مدرسة (02b؛ هنا بدور المالك وبسياق المدرسة لأن RLS مفروض عليه). */
export async function setMembershipStatus(
  tenantId: string,
  userId: string,
  status: 'active' | 'disabled',
): Promise<void> {
  await asOwner(async (client) => {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    await client.query(
      'UPDATE school_memberships SET status = $3 WHERE tenant_id = $1 AND user_id = $2',
      [tenantId, userId, status],
    );
    await client.query('COMMIT');
  });
}

/** إيقاف مدرسة بمسار المنصة (school_platform يملك UPDATE(status) على tenants). */
export async function setTenantStatus(
  tenantId: string,
  status: 'active' | 'suspended',
): Promise<void> {
  await asPlatform((client) =>
    client.query('UPDATE tenants SET status = $2 WHERE id = $1', [tenantId, status]),
  );
}

/** تعديل أوقات جلسة لمحاكاة مرور الزمن (بدور المالك). */
export async function updateSessionByToken(token: string, setSql: string): Promise<void> {
  await asOwner((client) =>
    client.query(`UPDATE sessions SET ${setSql} WHERE token_hash = $1`, [hashSessionToken(token)]),
  );
}

export async function sessionByToken(
  token: string,
): Promise<
  | { revoked_at: Date | null; revoke_reason: string | null; selected_tenant_id: string | null }
  | undefined
> {
  return asOwner(async (client) => {
    const { rows } = await client.query<{
      revoked_at: Date | null;
      revoke_reason: string | null;
      selected_tenant_id: string | null;
    }>('SELECT revoked_at, revoke_reason, selected_tenant_id FROM sessions WHERE token_hash = $1', [
      hashSessionToken(token),
    ]);
    return rows[0];
  });
}

export interface AuditRow {
  event: string;
  user_id: string | null;
  selected_tenant_id: string | null;
  session_id: string | null;
  details: Record<string, unknown>;
}

/** أحداث تدقيق الهوية لمستخدم (school_auth لا يقرأ هذا الجدول؛ القراءة بدور المالك للتحقق فقط). */
export async function auditEventsFor(userId: string): Promise<AuditRow[]> {
  return asOwner(async (client) => {
    const { rows } = await client.query<AuditRow>(
      `SELECT event, user_id, selected_tenant_id, session_id, details
       FROM auth_audit_logs WHERE user_id = $1 ORDER BY occurred_at, id`,
      [userId],
    );
    return rows;
  });
}

export function serverOf(app: INestApplication): Server {
  return app.getHttpServer() as Server;
}

/** رمز الجلسة من Set-Cookie (لمحاكاة مرور الزمن على الجلسة نفسها). */
export function sessionTokenFrom(response: request.Response): string {
  const raw = response.headers['set-cookie'] as unknown;
  const cookies = Array.isArray(raw) ? (raw as string[]) : [];
  const match = cookies.map((c) => /^sid=([^;]+)/.exec(c)).find((m) => m !== null);
  if (!match?.[1]) throw new Error('لا cookie جلسة في الرد');
  return match[1];
}

/**
 * عميل HTTP كمتصفح واحد: يحفظ cookie الجلسة، ويرسل ترويسة CSRF مع الطلبات المغيّرة،
 * ويثبت IP مستقلاً عبر X-Forwarded-For.
 */
export class TestClient {
  readonly agent: ReturnType<typeof request.agent>;

  constructor(
    app: INestApplication,
    readonly ip: string = uniqueIp(),
  ) {
    this.agent = request.agent(serverOf(app));
  }

  get(path: string): request.Test {
    return this.agent.get(path).set('X-Forwarded-For', this.ip);
  }

  post(path: string, body?: object): request.Test {
    const req = this.agent
      .post(path)
      .set('X-Forwarded-For', this.ip)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE);
    return body === undefined ? req : req.send(body);
  }

  put(path: string, body?: object): request.Test {
    const req = this.agent
      .put(path)
      .set('X-Forwarded-For', this.ip)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE);
    return body === undefined ? req : req.send(body);
  }

  patch(path: string, body?: object): request.Test {
    const req = this.agent
      .patch(path)
      .set('X-Forwarded-For', this.ip)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE);
    return body === undefined ? req : req.send(body);
  }

  delete(path: string): request.Test {
    return this.agent
      .delete(path)
      .set('X-Forwarded-For', this.ip)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE);
  }

  login(email: string, password: string): request.Test {
    return this.post('/api/auth/login', { email, password });
  }

  /** دخول ناجح إلزامي؛ يعيد الرمز وجسم /me. */
  async loginOk(user: TestUser): Promise<{ token: string; me: AuthMeResponse }> {
    const response = await this.login(user.email, user.password).expect(200);
    return { token: sessionTokenFrom(response), me: response.body as AuthMeResponse };
  }
}
