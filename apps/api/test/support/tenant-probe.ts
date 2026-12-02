import { Body, Controller, Get, Inject, Module, Post } from '@nestjs/common';
import { TenantDatabase } from '../../src/database/tenant-database.js';
import { CurrentTenantId } from '../../src/modules/auth/auth.decorators.js';

/**
 * نقطة نهاية أعمال تجريبية (في الاختبارات فقط، لا في src) تتبع النمط الموثق:
 * tenantId من @CurrentTenantId() وحده، ثم withTenant. ترسل الاختبارات tenantId لمدرسة أخرى
 * في body وquery والترويسات لتثبت أنه مُهمل.
 */
@Controller('test-probe')
class TenantProbeController {
  constructor(@Inject(TenantDatabase) private readonly tenantDb: TenantDatabase) {}

  private currentSchool(tenantId: string): Promise<{ tenantId: string; visible: string[] }> {
    return this.tenantDb.withTenant(tenantId, async (trx) => {
      const rows = await trx.selectFrom('tenants').select('id').execute();
      return { tenantId, visible: rows.map((row) => row.id) };
    });
  }

  @Get('school')
  read(@CurrentTenantId() tenantId: string): Promise<{ tenantId: string; visible: string[] }> {
    return this.currentSchool(tenantId);
  }

  @Post('school')
  write(
    @CurrentTenantId() tenantId: string,
    @Body() body: unknown,
  ): Promise<{ tenantId: string; visible: string[] }> {
    // الجسم (وفيه tenantId لمدرسة أخرى) يُستقبل عمداً ولا يُستعمل في تحديد المدرسة.
    void body;
    return this.currentSchool(tenantId);
  }
}

@Module({ controllers: [TenantProbeController] })
export class TenantProbeModule {}
