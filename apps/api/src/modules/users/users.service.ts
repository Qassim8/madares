import { Inject, Injectable } from '@nestjs/common';
import type { SchoolMember, SchoolMemberRole, SchoolMembersPage } from '@school/shared';
import { TenantDatabase } from '../../database/tenant-database.js';
import { SchoolMembersDirectory } from '../auth/school-members.directory.js';
import { pageMembers, type UsersListQuery } from './users-list-query.js';

/**
 * قائمة أعضاء المدرسة المختارة: الاسم والبريد والحالة من دليل AuthModule (school_auth، أعضاء هذه
 * المدرسة فقط)، والأدوار من membership_roles (school_app، RLS).
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly directory: SchoolMembersDirectory,
    @Inject(TenantDatabase) private readonly tenantDb: TenantDatabase,
  ) {}

  async list(tenantId: string, query: UsersListQuery): Promise<SchoolMembersPage> {
    const { items, total } = pageMembers(await this.listAll(tenantId), query);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  /** كل أعضاء المدرسة بأدوارهم (التصفية والترقيم في list). */
  async listAll(tenantId: string): Promise<SchoolMember[]> {
    const members = await this.directory.list(tenantId);
    const assignments = await this.tenantDb.withTenant(tenantId, (trx) =>
      trx
        .selectFrom('membership_roles as mr')
        .innerJoin('roles as r', (join) =>
          join.onRef('r.id', '=', 'mr.role_id').onRef('r.tenant_id', '=', 'mr.tenant_id'),
        )
        .select([
          'mr.membership_id as membershipId',
          'r.id as id',
          'r.name as name',
          'r.is_system as isSystem',
        ])
        .orderBy('r.name')
        .execute(),
    );

    const rolesByMembership = new Map<string, SchoolMemberRole[]>();
    for (const { membershipId, ...role } of assignments) {
      const roles = rolesByMembership.get(membershipId) ?? [];
      roles.push(role);
      rolesByMembership.set(membershipId, roles);
    }
    return members.map((member) => ({
      ...member,
      roles: rolesByMembership.get(member.membershipId) ?? [],
    }));
  }
}
