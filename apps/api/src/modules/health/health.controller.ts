import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@school/shared';
import { Public } from '../auth/auth.decorators.js';
import { HealthService } from './health.service.js';

@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** عام: فحص الصحة للمراقبة وe2e، ولا يكشف بيانات. */
  @Public()
  @Get()
  check(): Promise<HealthResponse> {
    return this.health.check();
  }
}
