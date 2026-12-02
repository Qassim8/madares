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

/** أنواع الجداول. تُضاف واجهة لكل جدول مع ترحيله. */
export interface Database {
  tenants: TenantsTable;
}

/** Kysely الخام لدور school_app. داخلي لـ DatabaseModule، لا يُحقن في وحدات الأعمال. */
export type Db = Kysely<Database>;

declare const tenantScoped: unique symbol;

/**
 * معاملة ضُبط فيها سياق مدرسة (app.tenant_id). لا تُنشأ إلا داخل TenantDatabase.withTenant،
 * فدوال الأعمال التي تأخذها معاملاً لا تقبل معاملة أو Kysely عادية بالخطأ.
 */
export type TenantTransaction = Transaction<Database> & { readonly [tenantScoped]: true };
