import type { SchoolMember } from '@school/shared';
import { z } from 'zod';

export const USERS_MAX_PAGE_SIZE = 100;
export const USERS_DEFAULT_PAGE_SIZE = 25;

/**
 * استعلام GET /api/users: كل قيمة محققة صراحة (الأخطاء 400 VALIDATION_FAILED). strict: أي مفتاح
 * غير معروف يُرفض بدل أن يُهمل بصمت. q يُقصّ ثم يُعامل الفارغ كغائب.
 */
export const usersListQuery = z.strictObject({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce
    .number()
    .int()
    .positive()
    .max(USERS_MAX_PAGE_SIZE)
    .default(USERS_DEFAULT_PAGE_SIZE),
  q: z
    .string()
    .trim()
    .max(100)
    .transform((value) => (value === '' ? undefined : value))
    .optional(),
  sort: z.enum(['name', 'email', 'status']).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
});

export type UsersListQuery = z.output<typeof usersListQuery>;

const STATUS_RANK: Record<SchoolMember['status'], number> = { active: 0, disabled: 1 };

function compareBy(sort: UsersListQuery['sort'], a: SchoolMember, b: SchoolMember): number {
  switch (sort) {
    case 'email':
      return a.email.toLowerCase().localeCompare(b.email.toLowerCase());
    case 'status':
      return STATUS_RANK[a.status] - STATUS_RANK[b.status];
    case 'name':
      return a.fullName.localeCompare(b.fullName, 'ar');
  }
}

/**
 * التصفية والترتيب والترقيم في الخدمة بعد تحميل كل أعضاء المدرسة (دين تقني مسجل في codebase-map:
 * ينتقل إلى SQL إذا تجاوزت مدرسة 500 عضو). الترتيب مستقر: عند التساوي بالاسم ثم المعرّف.
 */
export function pageMembers(
  members: readonly SchoolMember[],
  query: UsersListQuery,
): { items: SchoolMember[]; total: number } {
  const needle = query.q?.toLowerCase();
  const filtered =
    needle === undefined
      ? [...members]
      : members.filter(
          (m) =>
            m.fullName.toLowerCase().includes(needle) || m.email.toLowerCase().includes(needle),
        );
  const direction = query.order === 'desc' ? -1 : 1;
  filtered.sort(
    (a, b) =>
      direction * compareBy(query.sort, a, b) ||
      a.fullName.localeCompare(b.fullName, 'ar') ||
      a.userId.localeCompare(b.userId),
  );
  const start = (query.page - 1) * query.pageSize;
  return { items: filtered.slice(start, start + query.pageSize), total: filtered.length };
}
