import type { Logger } from '@nestjs/common';
import {
  describeRoleProblems,
  RoleSafetyGate,
  UnsafeDatabaseRoleError,
  type RoleInspection,
} from './role-safety.js';

const safeRole: RoleInspection = {
  roleName: 'school_app',
  isSuperuser: false,
  bypassesRls: false,
  ownedTables: [],
};

function fakeLogger(): { logger: Logger; warn: ReturnType<typeof vi.fn> } {
  const warn = vi.fn();
  return { logger: { warn } as unknown as Logger, warn };
}

describe('describeRoleProblems', () => {
  it('لا مشكلات لدور التطبيق السليم', () => {
    expect(describeRoleProblems(safeRole)).toEqual([]);
  });

  it('يسمّي كل شرط مخالف', () => {
    const problems = describeRoleProblems({
      roleName: 'postgres',
      isSuperuser: true,
      bypassesRls: true,
      ownedTables: ['schema_migrations', 'tenants'],
    });

    expect(problems).toHaveLength(3);
    expect(problems[0]).toMatch(/superuser/);
    expect(problems[1]).toMatch(/BYPASSRLS/);
    expect(problems[2]).toMatch(/schema_migrations, tenants/);
  });
});

describe('RoleSafetyGate', () => {
  it('يتحقق مرة واحدة ثم يحفظ النتيجة', async () => {
    const inspect = vi.fn(() => Promise.resolve(safeRole));
    const gate = new RoleSafetyGate('DATABASE_URL', inspect);

    await gate.ensureSafe();
    await gate.ensureSafe();

    expect(inspect).toHaveBeenCalledTimes(1);
  });

  it('الدور غير الآمن يُرفض دائماً دون إعادة فحص', async () => {
    const inspect = vi.fn(() => Promise.resolve({ ...safeRole, bypassesRls: true }));
    const gate = new RoleSafetyGate('DATABASE_URL', inspect);

    await expect(gate.ensureSafe()).rejects.toBeInstanceOf(UnsafeDatabaseRoleError);
    await expect(gate.ensureSafe()).rejects.toThrow(/DATABASE_URL.*school_app/);
    expect(inspect).toHaveBeenCalledTimes(1);
  });

  it('تعذّر الاتصال يُعاد فحصه في الاستدعاء التالي، ولا يمر قبل نجاحه', async () => {
    const inspect = vi
      .fn<() => Promise<RoleInspection>>()
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValueOnce(safeRole);
    const gate = new RoleSafetyGate('DATABASE_URL', inspect);

    await expect(gate.ensureSafe()).rejects.toThrow('ECONNREFUSED');
    await expect(gate.ensureSafe()).resolves.toBeUndefined();
    expect(inspect).toHaveBeenCalledTimes(2);
  });

  it('عند الإقلاع: الدور غير الآمن يرمي، والقاعدة المتوقفة تُسجَّل تحذيراً فقط', async () => {
    const unsafe = new RoleSafetyGate('PLATFORM_DATABASE_URL', () =>
      Promise.resolve({ ...safeRole, isSuperuser: true }),
    );
    const down = new RoleSafetyGate('DATABASE_URL', () =>
      Promise.reject(new Error('ECONNREFUSED')),
    );
    const { logger, warn } = fakeLogger();

    await expect(unsafe.verifyAtStartup(logger)).rejects.toBeInstanceOf(UnsafeDatabaseRoleError);
    await expect(down.verifyAtStartup(logger)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/ECONNREFUSED/));
  });
});
