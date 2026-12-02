import type { Logger } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';

/** خصائص دور الاتصال الحالي كما تراها القاعدة. */
export interface RoleInspection {
  roleName: string;
  isSuperuser: boolean;
  bypassesRls: boolean;
  /** جداول public التي يملكها الدور، أو يملكها دور هو عضو فيه (يستطيع SET ROLE إليه). */
  ownedTables: string[];
}

/** دور الاتصال يستطيع تجاوز عزل المدارس. خطأ تشغيل قاتل: لا يُعاد المحاولة. */
export class UnsafeDatabaseRoleError extends Error {
  constructor(
    readonly connection: string,
    readonly roleName: string,
    readonly problems: string[],
  ) {
    super(
      [
        `اتصال ${connection} (الدور ${roleName}) غير آمن للتشغيل، لذلك لن يبدأ التطبيق:`,
        ...problems.map((problem) => `  - ${problem}`),
        'استعمل دوراً ليس superuser ولا يتجاوز RLS ولا يملك الجداول: school_app للتطبيق وschool_platform للمنصة.',
        'المالك (school_owner) للترحيلات فقط. انظر docs/codebase-map.md.',
      ].join('\n'),
    );
    this.name = 'UnsafeDatabaseRoleError';
  }
}

export async function inspectConnectionRole<DB>(db: Kysely<DB>): Promise<RoleInspection> {
  const result = await sql<{
    role_name: string;
    is_superuser: boolean;
    bypasses_rls: boolean;
    owned_tables: string[];
  }>`
    select current_user::text as role_name,
           r.rolsuper as is_superuser,
           r.rolbypassrls as bypasses_rls,
           coalesce((
             select array_agg(c.relname::text order by c.relname)
             from pg_class c
             join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind in ('r', 'p')
               and pg_has_role(current_user, c.relowner, 'MEMBER')
           ), '{}') as owned_tables
    from pg_roles r
    where r.rolname = current_user
  `.execute(db);

  const row = result.rows[0];
  if (!row) throw new Error('تعذر قراءة خصائص دور الاتصال من pg_roles');
  return {
    roleName: row.role_name,
    isSuperuser: row.is_superuser,
    bypassesRls: row.bypasses_rls,
    ownedTables: row.owned_tables,
  };
}

export function describeRoleProblems(role: RoleInspection): string[] {
  const problems: string[] = [];
  if (role.isSuperuser) problems.push('superuser (يتجاوز RLS وكل الصلاحيات)');
  if (role.bypassesRls) problems.push('يتجاوز RLS (BYPASSRLS)');
  if (role.ownedTables.length > 0) {
    problems.push(`يملك جداول في public أو عضو في دور مالكها: ${role.ownedTables.join(', ')}`);
  }
  return problems;
}

/**
 * يتحقق مرة واحدة من أن دور الاتصال آمن، ويحفظ النتيجة:
 * - دور غير آمن: يُرفض دائماً (لا إعادة محاولة) — عند الإقلاع يتوقف التطبيق، وبعده يفشل كل استعلام.
 * - تعذّر الاتصال: يُعاد التحقق في الاستدعاء التالي، فلا يمر أي استعلام قبل تحقق ناجح.
 */
export class RoleSafetyGate {
  private verification: Promise<void> | undefined;

  constructor(
    private readonly connection: string,
    private readonly inspect: () => Promise<RoleInspection>,
  ) {}

  ensureSafe(): Promise<void> {
    this.verification ??= this.verify().catch((error: unknown) => {
      if (!(error instanceof UnsafeDatabaseRoleError)) this.verification = undefined;
      throw error;
    });
    return this.verification;
  }

  /**
   * عند الإقلاع: الدور غير الآمن يوقف التطبيق. القاعدة المتوقفة لا توقفه (سلوك الخطوة 00)،
   * ويُؤجَّل التحقق إلى أول استعلام.
   */
  async verifyAtStartup(logger: Logger): Promise<void> {
    try {
      await this.ensureSafe();
    } catch (error) {
      if (error instanceof UnsafeDatabaseRoleError) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      logger.warn(
        `تعذر التحقق من دور اتصال ${this.connection} عند الإقلاع (${reason}). سيُتحقق منه قبل أول استعلام.`,
      );
    }
  }

  private async verify(): Promise<void> {
    const role = await this.inspect();
    const problems = describeRoleProblems(role);
    if (problems.length > 0) {
      throw new UnsafeDatabaseRoleError(this.connection, role.roleName, problems);
    }
  }
}
