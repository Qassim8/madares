import { Injectable } from '@nestjs/common';
import type { MembershipStatus } from '@school/shared';
import { AuthDb, setTenantContext } from './internal/auth-db.js';
import { listDirectory } from './internal/admin-store.js';

export interface DirectoryMember {
  userId: string;
  membershipId: string;
  fullName: string;
  email: string;
  status: MembershipStatus;
  isOwner: boolean;
  isLocked: boolean;
}

/**
 * دليل أعضاء المدرسة الحالية (الخطوة 02b). school_app لا يقرأ users، فهذه الخدمة المحدودة هي
 * طريق وحدات الأعمال إلى الاسم والبريد. القيد في القاعدة نفسها: المعاملة بسياق المدرسة، وسياسة
 * auth_school_members_read لا تكشف من users إلا أعضاء هذه المدرسة. لا password_hash ولا
 * عضويات المدارس الأخرى في الناتج.
 */
@Injectable()
export class SchoolMembersDirectory {
  constructor(private readonly authDb: AuthDb) {}

  list(tenantId: string): Promise<DirectoryMember[]> {
    return this.authDb.transaction(async (trx) => {
      await setTenantContext(trx, tenantId);
      return listDirectory(trx, tenantId);
    });
  }
}
