import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_KYSELY, APP_ROLE_GATE } from './database.tokens.js';
import type { Db } from './database.types.js';
import type { RoleSafetyGate } from './role-safety.js';

/** فحص الاتصال (select 1) دون وصول لجداول، بعد التحقق من دور الاتصال. */
@Injectable()
export class DatabaseHealth {
  constructor(
    @Inject(APP_KYSELY) private readonly db: Db,
    @Inject(APP_ROLE_GATE) private readonly roleGate: RoleSafetyGate,
  ) {}

  async ping(): Promise<void> {
    await this.roleGate.ensureSafe();
    await sql`select 1`.execute(this.db);
  }
}
