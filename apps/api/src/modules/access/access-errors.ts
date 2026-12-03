import { HttpStatus } from '@nestjs/common';
import { ERROR_CODES, type PermissionKey } from '@school/shared';
import { AppException } from '../../common/app.exception.js';

/** أخطاء الصلاحيات وإدارة المستخدمين (الخطوة 02b). تُستعمل في AccessModule وAuthModule. */

export function permissionDenied(permission?: PermissionKey): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    ERROR_CODES.PERMISSION_DENIED,
    'Missing permission',
    permission === undefined ? undefined : { permission },
  );
}

export function schoolNotSelected(): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    ERROR_CODES.SCHOOL_NOT_SELECTED,
    'School not selected',
  );
}

export function platformAdminRequired(): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    ERROR_CODES.PLATFORM_ADMIN_REQUIRED,
    'Platform administrator only',
  );
}

export function permissionEscalation(missing?: readonly string[]): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    ERROR_CODES.PERMISSION_ESCALATION,
    'Cannot grant or manage permissions beyond your own',
    missing === undefined ? undefined : { missing },
  );
}

export function ownerProtected(): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    ERROR_CODES.OWNER_PROTECTED,
    'Only an owner can manage an owner membership',
  );
}

/** عضوية المالك لا تُعدَّل من سياق مدرسة إطلاقاً (ولا بيد مالك آخر): نقل الملكية عبر المنصة. */
export function ownerMembershipLocked(): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    ERROR_CODES.OWNER_PROTECTED,
    'An owner membership cannot be changed from a school; ownership changes go through the platform',
  );
}

export function selfActionForbidden(): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    ERROR_CODES.SELF_ACTION_FORBIDDEN,
    'This action cannot target your own account',
  );
}

export function lastPermissionHolder(permissions: readonly PermissionKey[]): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.LAST_PERMISSION_HOLDER,
    'You are the last holder of this permission besides the owner',
    { permissions },
  );
}

export function memberNotFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.NOT_FOUND, 'Member not found');
}

export function memberAlreadyExists(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.MEMBER_ALREADY_EXISTS,
    'This email is already a member of the school',
  );
}

export function roleNotFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.ROLE_NOT_FOUND, 'Role not found');
}

export function roleNameTaken(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.ROLE_NAME_TAKEN,
    'A role with this name already exists',
  );
}

export function roleInUse(memberCount?: number): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.ROLE_IN_USE,
    'The role is assigned to members; remove it from them first',
    memberCount === undefined ? undefined : { memberCount },
  );
}

export function systemRoleProtected(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.SYSTEM_ROLE_PROTECTED,
    'Default roles cannot be deleted',
  );
}

export function resetRoutedToPlatform(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.RESET_ROUTED_TO_PLATFORM,
    'Password reset for this user is handled by the platform administrator',
  );
}

export function resetRequestNotFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.NOT_FOUND, 'Reset request not found');
}

export function resetRequestNotOpen(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.RESET_REQUEST_NOT_OPEN,
    'The request is closed or expired',
  );
}

/** رمز خطأ PostgreSQL (مثل 23505) من خطأ pg، أو undefined. */
export function pgErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  const { code } = error;
  return typeof code === 'string' ? code : undefined;
}

export function roleNotAssignable(): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    ERROR_CODES.ROLE_NOT_ASSIGNABLE,
    'This role is not available for assignment',
  );
}
