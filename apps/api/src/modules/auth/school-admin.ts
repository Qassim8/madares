import type { RequestMeta } from './auth-context.js';
import {
  type AuthDb,
  lockTenantAccess,
  setTenantContext,
  type AuthTransaction,
} from './internal/auth-db.js';

/** منفذ عملية إدارية داخل المدرسة المختارة: من الجلسة وحدها (لا tenantId من الطلب). */
export interface SchoolAdminActor {
  tenantId: string;
  userId: string;
  meta: RequestMeta;
}

/** منفذ عملية لمدير المنصة (بلا سياق مدرسة). */
export interface PlatformAdminActor {
  userId: string;
  sessionId: string;
  meta: RequestMeta;
}

/**
 * معاملة school_auth بسياق المدرسة: RLS يقصر الهوية على أعضاء المدرسة، ثم القفل الاستشاري
 * للمدرسة (نفسه في RolesService) فتتسلسل تغييرات الصلاحيات. ما يُفحص هنا لا يتغير قبل الكتابة.
 * أي عمل بلا سياق مدرسة (البحث عن البريد، إنشاء الحساب) يسبق هذه الدالة في المعاملة نفسها.
 */
export async function enterSchoolScope(trx: AuthTransaction, tenantId: string): Promise<void> {
  await setTenantContext(trx, tenantId);
  await lockTenantAccess(trx, tenantId);
}

export function schoolTransaction<T>(
  authDb: AuthDb,
  tenantId: string,
  fn: (trx: AuthTransaction) => Promise<T>,
): Promise<T> {
  return authDb.transaction(async (trx) => {
    await enterSchoolScope(trx, tenantId);
    return fn(trx);
  });
}
