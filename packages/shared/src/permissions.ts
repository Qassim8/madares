/**
 * كتالوج الصلاحيات: المرجع الوحيد (الخطوة 02b). أي صلاحية غير موجودة هنا تُرفض في الإدخال.
 * الصيغة: جزآن أو ثلاثة، `module.action` أو `module.resource.action` (مثل fees.payment.create).
 * كل خطوة تضيف صلاحياتها هنا، ثم إلى DEFAULT_ROLES وإلى app_seed_default_roles (انظر codebase-map).
 */
export const PERMISSION_KEY_PATTERN = /^[a-z][a-z_]*(\.[a-z][a-z_]*){1,2}$/;

export const PERMISSIONS = {
  'users.read': { description: 'عرض أعضاء المدرسة وأدوارهم وحالاتهم' },
  'users.manage': {
    description: 'إنشاء المستخدمين وتعديل أدوارهم وتعطيل عضوياتهم وتفعيلها',
  },
  'users.reset_password': {
    description: 'معالجة طلبات إعادة تعيين كلمة المرور، وإعادة التعيين المباشرة، وفك قفل الدخول',
  },
  'roles.read': { description: 'عرض الأدوار وصلاحياتها وكتالوج الصلاحيات' },
  'roles.manage': { description: 'إنشاء الأدوار المخصصة وتعديلها وحذفها' },
  'settings.read': { description: 'عرض إعدادات المدرسة: أيام الدوام والعطلات والإجازات' },
  'settings.manage': { description: 'تعديل أيام الدوام وإدارة العطلات والإجازات' },
} as const satisfies Record<string, { description: string }>;

export type PermissionKey = keyof typeof PERMISSIONS;

export const PERMISSION_KEYS: readonly PermissionKey[] = Object.keys(
  PERMISSIONS,
).sort() as PermissionKey[];

export function isPermissionKey(value: string): value is PermissionKey {
  return Object.hasOwn(PERMISSIONS, value);
}

/** نطاق التفويض. tenant فقط في 02b؛ branch وgrade وroute تُضاف في خطواتها. */
export type PermissionScopeType = 'tenant';

export interface PermissionScope {
  type: PermissionScopeType;
  /** null لنطاق tenant (المدرسة كلها). */
  id: string | null;
}

export type DefaultRoleKey =
  | 'general_manager'
  | 'branch_manager'
  | 'accountant'
  | 'academic_supervisor'
  | 'transport_supervisor'
  | 'teacher';

export interface DefaultRoleDefinition {
  systemKey: DefaultRoleKey;
  name: string;
  description: string;
  permissions: readonly PermissionKey[];
}

/**
 * الأدوار الافتراضية لكل مدرسة (قرار مالك المنتج، 02b: D-3). تطابق app_seed_default_roles في
 * القاعدة حرفياً (اختبار تكامل يقارنهما). الصلاحيات مرتبة أبجدياً كما تُخزن.
 */
export const DEFAULT_ROLES: readonly DefaultRoleDefinition[] = [
  {
    systemKey: 'general_manager',
    name: 'المدير العام',
    description: 'الإشراف على العمليات والتقارير وفق ما يسمح به المالك',
    permissions: [
      'roles.read',
      'settings.manage',
      'settings.read',
      'users.manage',
      'users.read',
      'users.reset_password',
    ],
  },
  {
    systemKey: 'branch_manager',
    name: 'مدير الفرع',
    description: 'متابعة الطلاب والموظفين والحضور والجداول والتقارير',
    permissions: ['settings.read', 'users.read'],
  },
  {
    systemKey: 'accountant',
    name: 'المحاسب',
    description: 'الرسوم والأقساط والمدفوعات والمصروفات والصناديق والرواتب وأسعار الصرف',
    permissions: [],
  },
  {
    systemKey: 'academic_supervisor',
    name: 'المشرف الأكاديمي',
    description: 'تسجيل الطلاب ونقلهم والحضور والملاحظات والجداول',
    permissions: [],
  },
  {
    systemKey: 'transport_supervisor',
    name: 'مشرف الترحيل',
    description: 'قوائم المشتركين والمسارات والصعود والنزول',
    permissions: [],
  },
  {
    systemKey: 'teacher',
    name: 'المعلم',
    description: 'الاطلاع على جدوله وفصوله وتسجيل ما يُمنح له من حضور',
    permissions: [],
  },
];
