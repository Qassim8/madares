import type {
  CreateSchoolUserResponse,
  PermissionCatalogEntry,
  PermissionKey,
  RoleView,
  SchoolHoliday,
  SchoolMembersPage,
  SchoolResetRequestView,
  SchoolSettings,
  TempPasswordIssued,
} from '@school/shared';
import { apiRequest } from './api';

export interface UsersListParams {
  page: number;
  pageSize: number;
  q: string;
  sort: 'name' | 'email' | 'status';
  order: 'asc' | 'desc';
}

function usersQuery(params: UsersListParams): string {
  const search = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
    sort: params.sort,
    order: params.order,
  });
  const q = params.q.trim();
  if (q !== '') search.set('q', q);
  return search.toString();
}

/** المستخدمون (02b + ترقيم 04). الخادم هو من يفحص كل صلاحية، والواجهة تخفي للتسهيل فقط. */
export const usersApi = {
  list: (params: UsersListParams, signal?: AbortSignal) =>
    apiRequest<SchoolMembersPage>(`/users?${usersQuery(params)}`, signal ? { signal } : {}),
  create: (body: { email: string; fullName: string; roleIds: string[] }) =>
    apiRequest<CreateSchoolUserResponse>('/users', { method: 'POST', body }),
  setRoles: (userId: string, roleIds: string[], reason?: string) =>
    apiRequest<{ roleIds: string[] }>(`/users/${userId}/roles`, {
      method: 'PUT',
      body: reason ? { roleIds, reason } : { roleIds },
    }),
  disable: (userId: string, reason: string) =>
    apiRequest<void>(`/users/${userId}/disable`, { method: 'POST', body: { reason } }),
  enable: (userId: string, reason: string) =>
    apiRequest<void>(`/users/${userId}/enable`, { method: 'POST', body: { reason } }),
  resetPassword: (userId: string, reason: string) =>
    apiRequest<TempPasswordIssued>(`/users/${userId}/reset-password`, {
      method: 'POST',
      body: { reason },
    }),
  unlock: (userId: string, reason: string) =>
    apiRequest<void>(`/users/${userId}/unlock`, { method: 'POST', body: { reason } }),
};

export interface RoleInput {
  name: string;
  description: string;
  permissions: PermissionKey[];
}

export const rolesApi = {
  list: (signal?: AbortSignal) => apiRequest<RoleView[]>('/roles', signal ? { signal } : {}),
  permissions: (signal?: AbortSignal) =>
    apiRequest<PermissionCatalogEntry[]>('/permissions', signal ? { signal } : {}),
  create: (body: RoleInput) => apiRequest<RoleView>('/roles', { method: 'POST', body }),
  update: (roleId: string, body: Partial<RoleInput>) =>
    apiRequest<RoleView>(`/roles/${roleId}`, { method: 'PATCH', body }),
  remove: (roleId: string) => apiRequest<void>(`/roles/${roleId}`, { method: 'DELETE' }),
};

export const resetRequestsApi = {
  list: (signal?: AbortSignal) =>
    apiRequest<SchoolResetRequestView[]>('/password-reset-requests', signal ? { signal } : {}),
  approve: (requestId: string, reason?: string) =>
    apiRequest<TempPasswordIssued>(`/password-reset-requests/${requestId}/approve`, {
      method: 'POST',
      body: reason ? { reason } : {},
    }),
  reject: (requestId: string, reason: string) =>
    apiRequest<void>(`/password-reset-requests/${requestId}/reject`, {
      method: 'POST',
      body: { reason },
    }),
};

export interface HolidayInput {
  name: string;
  startsOn: string;
  endsOn: string;
}

export const schoolApi = {
  get: (signal?: AbortSignal) => apiRequest<SchoolSettings>('/school', signal ? { signal } : {}),
  setWorkDays: (workDays: number[]) =>
    apiRequest<SchoolSettings>('/school/work-days', { method: 'PUT', body: { workDays } }),
  holidays: (signal?: AbortSignal) =>
    apiRequest<SchoolHoliday[]>('/school/holidays', signal ? { signal } : {}),
  createHoliday: (body: HolidayInput) =>
    apiRequest<SchoolHoliday>('/school/holidays', { method: 'POST', body }),
  updateHoliday: (id: string, body: HolidayInput) =>
    apiRequest<SchoolHoliday>(`/school/holidays/${id}`, { method: 'PUT', body }),
  removeHoliday: (id: string) => apiRequest<void>(`/school/holidays/${id}`, { method: 'DELETE' }),
};
