import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_KYSELY } from './database.tokens.js';
import type { Db } from './database.types.js';

/** فحص الاتصال فقط (select 1)، دون أي وصول لجداول. */
@Injectable()
export class DatabaseHealth {
  constructor(@Inject(APP_KYSELY) private readonly db: Db) {}

  async ping(): Promise<void> {
    await sql`select 1`.execute(this.db);
  }
}
