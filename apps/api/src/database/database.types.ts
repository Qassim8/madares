import type { Generated, Kysely, Selectable, Transaction } from 'kysely';

export type TenantStatus = 'active' | 'suspended';

/** جدول المدارس (الخطوة 01). school_app يقرأ صف مدرسته فقط؛ الإنشاء عبر PlatformModule. */
export interface TenantsTable {
  id: Generated<string>;
  name: string;
  slug: string;
  status: Generated<TenantStatus>;
  default_timezone: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export type Tenant = Selectable<TenantsTable>;

export type MembershipStatus = 'active' | 'disabled';

/**
 * عضوية مستخدم في مدرسة (الخطوة 02a). school_app يقرأ عضويات مدرسته فقط (RLS)، ولا يعدّلها.
 * بيانات المستخدم نفسه (البريد، الاسم، كلمة المرور) ليست في هذا النوع: school_app لا يصل إلى users.
 */
export interface SchoolMembershipsTable {
  id: Generated<string>;
  tenant_id: string;
  user_id: string;
  status: Generated<MembershipStatus>;
  is_owner: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

/** سجل التدقيق داخل المدرسة: school_app يضيف فقط (لا قراءة ولا تعديل ولا حذف). */
export interface AuditLogsTable {
  id: Generated<string>;
  tenant_id: string;
  occurred_at: Generated<Date>;
  actor_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  reason: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  request_id: string | null;
}

/**
 * الجداول التي يصل إليها school_app. جداول الهوية العامة (users، sessions...) ليست هنا عمداً:
 * أنواعها داخل src/modules/auth/internal فقط. تُضاف واجهة لكل جدول مع ترحيله.
 */
export interface Database {
  tenants: TenantsTable;
  school_memberships: SchoolMembershipsTable;
  audit_logs: AuditLogsTable;
}

/** Kysely الخام لدور school_app. داخلي لـ DatabaseModule، لا يُحقن في وحدات الأعمال. */
export type Db = Kysely<Database>;

declare const tenantScoped: unique symbol;

/**
 * معاملة ضُبط فيها سياق مدرسة (app.tenant_id). لا تُنشأ إلا داخل TenantDatabase.withTenant،
 * فدوال الأعمال التي تأخذها معاملاً لا تقبل معاملة أو Kysely عادية بالخطأ.
 */
export type TenantTransaction = Transaction<Database> & { readonly [tenantScoped]: true };
