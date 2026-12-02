import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ERROR_CODES, type HealthResponse } from '@school/shared';
import { sql } from 'kysely';
import { AppException } from '../../common/app.exception.js';
import type { Db } from '../../database/database.types.js';
import { KYSELY } from '../../database/database.module.js';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(@Inject(KYSELY) private readonly db: Db) {}

  async check(): Promise<HealthResponse> {
    try {
      await sql`select 1`.execute(this.db);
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
