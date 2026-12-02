import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ERROR_CODES, type HealthResponse } from '@school/shared';
import { AppException } from '../../common/app.exception.js';
import { DatabaseHealth } from '../../database/database-health.js';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(@Inject(DatabaseHealth) private readonly database: DatabaseHealth) {}

  async check(): Promise<HealthResponse> {
    try {
      await this.database.ping();
    } catch (error) {
      this.logger.warn(
        `فشل فحص قاعدة البيانات: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ERROR_CODES.DATABASE_UNAVAILABLE,
        'Database is unavailable',
      );
    }

    return { status: 'ok', database: 'up', timestamp: new Date().toISOString() };
  }
}
