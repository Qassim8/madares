// يُشغَّل بعملية مستقلة من e2e/support/seed.ts: يعيد استعمال خدمات الـ CLI نفسها (dist) بدل SQL.
// الدخل: JSON في argv[2]. الخرج: JSON في stdout. يتطلب `pnpm build` قبله.
import { createRequire } from 'node:module';

const apiRoot = new URL('../../../api/', import.meta.url);
const requireFromApi = createRequire(new URL('package.json', apiRoot));
const { NestFactory } = requireFromApi('@nestjs/core');
const { CliModule } = await import(new URL('dist/cli/cli.module.js', apiRoot));
const { createSchoolWithOwner } = await import(new URL('dist/cli/commands.js', apiRoot));
const { SchoolMembershipAdmin } = await import(
  new URL('dist/modules/auth/school-membership-admin.service.js', apiRoot)
);

const input = JSON.parse(process.argv[2] ?? '{}');

const app = await NestFactory.createApplicationContext(CliModule, { logger: ['error'] });
try {
  await app.init();
  let result;
  if (input.command === 'create-school') {
    const output = await createSchoolWithOwner(app, {
      name: input.name,
      slug: input.slug,
      timezone: 'Asia/Riyadh',
      ownerEmail: input.ownerEmail,
      ownerName: input.ownerName,
    });
    const text = output.lines.join('\n');
    const ids = text.match(/\(([0-9a-f-]{36})\)[^(]*\(([0-9a-f-]{36})\)/);
    const password = text.match(/كلمة المرور المؤقتة للمالك: (\S+)/);
    if (!ids || !password) throw new Error('تعذّر قراءة خرج create-school');
    result = { tenantId: ids[1], ownerUserId: ids[2], tempPassword: password[1] };
  } else if (input.command === 'add-member') {
    // مسار "البريد موجود ← عضوية فقط" (02b): بلا كلمة مرور جديدة.
    const created = await app.get(SchoolMembershipAdmin).createMember(
      {
        tenantId: input.tenantId,
        userId: input.actorUserId,
        meta: { ip: null, userAgent: 'e2e-seed', requestId: null },
      },
      { email: input.email, fullName: input.fullName, roleIds: [] },
    );
    result = { accountExisted: created.accountExisted, userId: created.userId };
  } else {
    throw new Error(`أمر تجهيز غير معروف: ${String(input.command)}`);
  }
  process.stdout.write(JSON.stringify(result));
} finally {
  await app.close();
}
