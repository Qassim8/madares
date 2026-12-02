import type { TenantTransaction } from '../../database/database.types.js';

/**
 * حدث تدقيق داخل المدرسة (7.6): المنفذ والإجراء والكيان والسبب وما قبل/بعد. لا كلمات مرور ولا
 * رموز. الجدول للإضافة فقط (صلاحيات + trigger). يُكتب في معاملة العملية نفسها.
 */
export interface AuditEntry {
  tenantId: string;
  actorUserId: string;
  action: string;
  entityType: string;
  entityId: string | null;
  reason?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  requestId?: string | null;
}

/** الحقول كما تُدرج في audit_logs (يستعملها school_app هنا، وschool_auth في AuthModule). */
export function auditRow(entry: AuditEntry): {
  tenant_id: string;
  actor_user_id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  reason: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  request_id: string | null;
} {
  return {
    tenant_id: entry.tenantId,
    actor_user_id: entry.actorUserId,
    action: entry.action,
    entity_type: entry.entityType,
    entity_id: entry.entityId,
    reason: entry.reason ?? null,
    before: entry.before ?? null,
    after: entry.after ?? null,
    request_id: entry.requestId ?? null,
  };
}

export async function writeAuditLog(trx: TenantTransaction, entry: AuditEntry): Promise<void> {
  await trx.insertInto('audit_logs').values(auditRow(entry)).execute();
}
