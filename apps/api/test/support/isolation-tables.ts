import { asOwner } from './db.js';

/**
 * جدولان تجريبيان يتبعان نمط الجداول التابعة لمدرسة (لا جداول أعمال بعد في الخطوة 01).
 * ينشئهما school_owner عبر app_enable_tenant_isolation كما سيفعل كل ترحيل قادم.
 * test_isolation_children يرتبط بالأول بمفتاح أجنبي مركب (tenant_id, item_id).
 * كلاهما يحمل branch_id بمفتاح مركب إلى branches (DEC-020)، كما سيفعل كل جدول تشغيلي قادم.
 */
export const ISOLATION_ITEMS = 'test_isolation_items';
export const ISOLATION_CHILDREN = 'test_isolation_children';

const CREATE_SQL = `
  DROP TABLE IF EXISTS ${ISOLATION_CHILDREN}, ${ISOLATION_ITEMS};

  CREATE TABLE ${ISOLATION_ITEMS} (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants (id),
    branch_id uuid NOT NULL,
    label text NOT NULL,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id)
  );
  SELECT app_enable_tenant_isolation('${ISOLATION_ITEMS}');

  CREATE TABLE ${ISOLATION_CHILDREN} (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants (id),
    item_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
    FOREIGN KEY (tenant_id, item_id) REFERENCES ${ISOLATION_ITEMS} (tenant_id, id)
  );
  SELECT app_enable_tenant_isolation('${ISOLATION_CHILDREN}');
`;

export async function createIsolationTables(): Promise<void> {
  await asOwner((client) => client.query(CREATE_SQL));
}

export async function dropIsolationTables(): Promise<void> {
  await asOwner((client) =>
    client.query(`DROP TABLE IF EXISTS ${ISOLATION_CHILDREN}, ${ISOLATION_ITEMS}`),
  );
}
