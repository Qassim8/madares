import type { INestApplicationContext } from '@nestjs/common';
import type { Tenant } from '../database/database.types.js';
import { AuthAdminError, AuthAdminService } from '../modules/auth/auth-admin.service.js';
import { SchoolProvisioningService } from '../modules/branches/school-provisioning.service.js';
import { PlatformTenantsService } from '../platform/platform-tenants.service.js';

export { AuthAdminError };

export interface CommandOutput {
  /** أسطر تُطبع للمشغّل. الكلمة المؤقتة تظهر هنا مرة واحدة فقط ولا تُسجل في أي مكان آخر. */
  lines: string[];
}

const TEMP_NOTE =
  'سلّمها لصاحبها شخصياً. صالحة 24 ساعة، ويُجبر على تغييرها عند أول دخول. لن تظهر مرة أخرى.';

export async function bootstrapPlatformAdmin(
  app: INestApplicationContext,
  input: { email: string; name: string },
): Promise<CommandOutput> {
  const admin = app.get(AuthAdminService);
  const account = await admin.createFirstPlatformAdmin({
    email: input.email,
    fullName: input.name,
  });
  return {
    lines: [
      `تم إنشاء مدير المنصة (${account.userId}).`,
      `كلمة المرور المؤقتة: ${account.tempPassword}`,
      TEMP_NOTE,
    ],
  };
}

export async function createSchoolWithOwner(
  app: INestApplicationContext,
  input: { name: string; slug: string; timezone: string; ownerEmail: string; ownerName: string },
): Promise<CommandOutput> {
  const admin = app.get(AuthAdminService);
  const tenants = app.get(PlatformTenantsService);

  // تحقق مسبق كي لا تُنشأ مدرسة يتيمة لسبب معروف (اتصالان مختلفان، فلا ذرية كاملة).
  await admin.assertEmailAvailable(input.ownerEmail);
  if (await tenants.findBySlug(input.slug)) {
    throw new AuthAdminError(`المعرّف (slug) "${input.slug}" مستخدم بالفعل.`);
  }

  const tenant: Tenant = await tenants.createTenant({
    name: input.name,
    slug: input.slug,
    defaultTimezone: input.timezone,
  });

  try {
    // الأدوار الافتراضية (02b) والفرع الرئيسي المخفي (04) قبل المالك. إعادة المحاولة آمنة.
    await app.get(SchoolProvisioningService).provision(tenant.id);
    const owner = await admin.createSchoolOwner({
      tenantId: tenant.id,
      email: input.ownerEmail,
      fullName: input.ownerName,
    });
    return {
      lines: [
        `تم إنشاء المدرسة "${tenant.name}" (${tenant.id}) ومالكها (${owner.userId}).`,
        `كلمة المرور المؤقتة للمالك: ${owner.tempPassword}`,
        TEMP_NOTE,
      ],
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new AuthAdminError(
      `أُنشئت المدرسة (${tenant.id}) لكن تعذّر إنشاء مالكها: ${reason}. لا تُحذف المدارس؛ راجع مدير المنصة.`,
    );
  }
}

export async function resetPlatformAdminPassword(
  app: INestApplicationContext,
  input: { email: string },
): Promise<CommandOutput> {
  const admin = app.get(AuthAdminService);
  const account = await admin.resetPlatformAdminPassword(input.email);
  return {
    lines: [
      `أُعيد تعيين كلمة مرور مدير المنصة (${account.userId}) وأُلغيت كل جلساته.`,
      `كلمة المرور المؤقتة: ${account.tempPassword}`,
      TEMP_NOTE,
    ],
  };
}
