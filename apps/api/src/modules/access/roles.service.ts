import { Inject, Injectable } from '@nestjs/common';
import {
  HIDDEN_SYSTEM_ROLES_UNTIL_1_2,
  isHiddenSystemRole,
  isPermissionKey,
  type PermissionKey,
  type RoleView,
} from '@school/shared';
import { sql } from 'kysely';
import type { TenantTransaction } from '../../database/database.types.js';
import { TenantDatabase } from '../../database/tenant-database.js';
import { writeAuditLog } from '../audit/audit-log.js';
import {
  lastPermissionHolder,
  permissionDenied,
  permissionEscalation,
  pgErrorCode,
  roleInUse,
  roleNameTaken,
  roleNotFound,
  systemRoleProtected,
} from './access-errors.js';
import { hasPermission } from './effective-permissions.js';
import { lostGuardedPermissions, missingPermissions } from './escalation.js';
import { PermissionService } from './permission.service.js';

/** منفذ عملية مدرسية: من الجلسة وحدها. */
export interface SchoolActor {
  tenantId: string;
  userId: string;
  requestId: string | null;
}

export interface RoleInput {
  name: string;
  description: string;
  permissions: readonly PermissionKey[];
}

export type RolePatch = Partial<RoleInput>;

interface RoleRow {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  isSystem: boolean;
  systemKey: string | null;
}

function normalizePermissions(permissions: readonly string[]): PermissionKey[] {
  return [...new Set(permissions)].filter(isPermissionKey).sort();
}

function toView(row: RoleRow, memberCount: number): RoleView {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    permissions: normalizePermissions(row.permissions),
    isSystem: row.isSystem,
    systemKey: row.systemKey,
    memberCount,
  };
}

/**
 * الأدوار (roles.read / roles.manage)، بدور school_app. منع التصعيد (02b):
 * - لا يُنشئ غير المالك دوراً، ولا يعدّل دوراً أو يحذفه، إلا إن كانت كل صلاحياته (قبل وبعد) يملكها.
 * - لا يزيل المنفذ عن نفسه users.manage/roles.manage بتعديل دور إن كان آخر من يملكها بجانب المالك.
 * كل عملية تأخذ القفل الاستشاري للمدرسة، وتُسجَّل في audit_logs (4.1).
 */
@Injectable()
export class RolesService {
  constructor(
    @Inject(TenantDatabase) private readonly tenantDb: TenantDatabase,
    private readonly permissions: PermissionService,
  ) {}

  list(tenantId: string): Promise<RoleView[]> {
    return this.tenantDb.withTenant(tenantId, async (trx) => {
      const rows = await trx
        .selectFrom('roles as r')
        .leftJoin('membership_roles as mr', (join) =>
          join.onRef('mr.role_id', '=', 'r.id').onRef('mr.tenant_id', '=', 'r.tenant_id'),
        )
        .select([
          'r.id as id',
          'r.name as name',
          'r.description as description',
          'r.permissions as permissions',
          'r.is_system as isSystem',
          'r.system_key as systemKey',
          sql<number>`count(mr.id)::int`.as('memberCount'),
        ])
        // أدوار مخفية في الإصدار 1: لا تظهر في القائمة أبداً (قائمة واحدة في shared).
        .where((eb) =>
          HIDDEN_SYSTEM_ROLES_UNTIL_1_2.length === 0
            ? eb.val(true)
            : eb.or([
                eb('r.system_key', 'is', null),
                eb('r.system_key', 'not in', [...HIDDEN_SYSTEM_ROLES_UNTIL_1_2]),
              ]),
        )
        .groupBy('r.id')
        .orderBy('r.is_system', 'desc')
        .orderBy('r.name')
        .execute();
      return rows.map((row) => toView(row, row.memberCount));
    });
  }

  create(actor: SchoolActor, input: RoleInput): Promise<RoleView> {
    const permissions = normalizePermissions(input.permissions);
    return this.tenantDb.withTenant(actor.tenantId, async (trx) => {
      await this.permissions.lockIn(trx, actor.tenantId);
      const actorPerms = await this.permissions.effectiveIn(trx, actor.userId);
      if (!hasPermission(actorPerms, 'roles.manage')) throw permissionDenied('roles.manage');
      const missing = missingPermissions(actorPerms, permissions);
      if (missing.length > 0) throw permissionEscalation(missing);

      const row = await this.mapUniqueName(() =>
        trx
          .insertInto('roles')
          .values({
            tenant_id: actor.tenantId,
            name: input.name,
            description: input.description,
            permissions,
          })
          .returning([
            'id',
            'name',
            'description',
            'permissions',
            'is_system as isSystem',
            'system_key as systemKey',
          ])
          .executeTakeFirstOrThrow(),
      );
      await writeAuditLog(trx, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'role.created',
        entityType: 'role',
        entityId: row.id,
        after: { name: row.name, permissions },
        requestId: actor.requestId,
      });
      return toView(row, 0);
    });
  }

  update(actor: SchoolActor, roleId: string, patch: RolePatch): Promise<RoleView> {
    return this.tenantDb.withTenant(actor.tenantId, async (trx) => {
      await this.permissions.lockIn(trx, actor.tenantId);
      const before = await this.permissions.effectiveIn(trx, actor.userId);
      if (!hasPermission(before, 'roles.manage')) throw permissionDenied('roles.manage');
      const role = await this.findRole(trx, roleId);

      const nextPermissions =
        patch.permissions === undefined
          ? normalizePermissions(role.permissions)
          : normalizePermissions(patch.permissions);
      // دور فيه ما لا يملكه المنفذ لا يعدّله (لا رفعاً ولا خفضاً)، ولا يضيف إليه ما لا يملكه.
      const missing = missingPermissions(before, [...role.permissions, ...nextPermissions]);
      if (missing.length > 0) throw permissionEscalation(missing);

      const row = await this.mapUniqueName(() =>
        trx
          .updateTable('roles')
          .set({
            name: patch.name ?? role.name,
            description: patch.description ?? role.description,
            permissions: nextPermissions,
          })
          .where('id', '=', roleId)
          .returning([
            'id',
            'name',
            'description',
            'permissions',
            'is_system as isSystem',
            'system_key as systemKey',
          ])
          .executeTakeFirstOrThrow(),
      );
      await this.assertNotLastHolder(trx, actor, before);

      const memberCount = await this.memberCount(trx, roleId);
      await writeAuditLog(trx, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'role.updated',
        entityType: 'role',
        entityId: roleId,
        before: { name: role.name, description: role.description, permissions: role.permissions },
        after: { name: row.name, description: row.description, permissions: nextPermissions },
        requestId: actor.requestId,
      });
      return toView(row, memberCount);
    });
  }

  remove(actor: SchoolActor, roleId: string): Promise<void> {
    return this.tenantDb.withTenant(actor.tenantId, async (trx) => {
      await this.permissions.lockIn(trx, actor.tenantId);
      const actorPerms = await this.permissions.effectiveIn(trx, actor.userId);
      if (!hasPermission(actorPerms, 'roles.manage')) throw permissionDenied('roles.manage');
      const role = await this.findRole(trx, roleId);
      if (role.isSystem) throw systemRoleProtected();
      const missing = missingPermissions(actorPerms, role.permissions);
      if (missing.length > 0) throw permissionEscalation(missing);

      const memberCount = await this.memberCount(trx, roleId);
      if (memberCount > 0) throw roleInUse(memberCount);
      try {
        await trx.deleteFrom('roles').where('id', '=', roleId).execute();
      } catch (error) {
        // إسناد متزامن رغم القفل (احتياط): المفتاح الأجنبي يرفض، والرد 409 لا خطأ قاعدة خام.
        if (pgErrorCode(error) === '23503') throw roleInUse();
        throw error;
      }
      await writeAuditLog(trx, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'role.deleted',
        entityType: 'role',
        entityId: roleId,
        before: { name: role.name, permissions: role.permissions },
        requestId: actor.requestId,
      });
    });
  }

  private async findRole(trx: TenantTransaction, roleId: string): Promise<RoleRow> {
    const role = await trx
      .selectFrom('roles')
      .select([
        'id',
        'name',
        'description',
        'permissions',
        'is_system as isSystem',
        'system_key as systemKey',
      ])
      .where('id', '=', roleId)
      .executeTakeFirst();
    // المخفي كأنه غير موجود (لا تعديل ولا حذف ولا كشف).
    if (role === undefined || isHiddenSystemRole(role.systemKey)) throw roleNotFound();
    return role;
  }

  private async memberCount(trx: TenantTransaction, roleId: string): Promise<number> {
    const row = await trx
      .selectFrom('membership_roles')
      .select(sql<number>`count(*)::int`.as('count'))
      .where('role_id', '=', roleId)
      .executeTakeFirstOrThrow();
    return row.count;
  }

  private async assertNotLastHolder(
    trx: TenantTransaction,
    actor: SchoolActor,
    before: Awaited<ReturnType<PermissionService['effectiveIn']>>,
  ): Promise<void> {
    const after = await this.permissions.effectiveIn(trx, actor.userId);
    const lost: PermissionKey[] = [];
    for (const key of lostGuardedPermissions(before, after)) {
      if ((await this.permissions.holdersIn(trx, key)).length === 0) lost.push(key);
    }
    if (lost.length > 0) throw lastPermissionHolder(lost);
  }

  private async mapUniqueName<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (pgErrorCode(error) === '23505') throw roleNameTaken();
      throw error;
    }
  }
}
