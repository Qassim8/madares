import { Inject, Injectable } from '@nestjs/common';
import {
  DEFAULT_WORK_DAYS,
  ERROR_CODES,
  type SchoolHoliday,
  type SchoolSettings,
} from '@school/shared';
import { sql } from 'kysely';
import { AppException } from '../../common/app.exception.js';
import type { TenantTransaction } from '../../database/database.types.js';
import { TenantDatabase } from '../../database/tenant-database.js';
import { writeAuditLog } from '../audit/audit-log.js';

/** منفذ عملية مدرسية: من الجلسة وحدها. */
export interface SettingsActor {
  tenantId: string;
  userId: string;
  requestId: string | null;
}

export interface HolidayInput {
  name: string;
  startsOn: string;
  endsOn: string;
}

function toHoliday(row: {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
}): SchoolHoliday {
  return { id: row.id, name: row.name, startsOn: row.startsOn, endsOn: row.endsOn };
}

function holidayNotFound(): AppException {
  return new AppException(404, ERROR_CODES.HOLIDAY_NOT_FOUND, 'العطلة غير موجودة.');
}

/**
 * إعدادات المدرسة (الخطوة 04، ORG-010 على مستوى المدرسة): أيام الدوام والعطلات. الجدولان
 * معفيان من branch_id بسبب موثق (يرثهما الفرع الرئيسي). كل تعديل بتدقيق في معاملته. لا يحسب بها
 * شيء قبل الحضور (الخطوة 11).
 */
@Injectable()
export class SchoolService {
  constructor(@Inject(TenantDatabase) private readonly tenantDb: TenantDatabase) {}

  async get(tenantId: string): Promise<SchoolSettings> {
    return this.tenantDb.withTenant(tenantId, async (trx) => {
      const tenant = await trx
        .selectFrom('tenants')
        .select(['name', 'default_timezone as defaultTimezone'])
        .where('id', '=', tenantId)
        .executeTakeFirstOrThrow();
      const work = await trx
        .selectFrom('school_work_settings')
        .select('work_days as workDays')
        .executeTakeFirst();
      return {
        name: tenant.name,
        defaultTimezone: tenant.defaultTimezone,
        workDays: work ? [...work.workDays].sort((a, b) => a - b) : [...DEFAULT_WORK_DAYS],
      };
    });
  }

  async setWorkDays(actor: SettingsActor, workDays: readonly number[]): Promise<SchoolSettings> {
    const days = [...new Set(workDays)].sort((a, b) => a - b);
    await this.tenantDb.withTenant(actor.tenantId, async (trx) => {
      const before = await trx
        .selectFrom('school_work_settings')
        .select('work_days as workDays')
        .executeTakeFirst();
      // مصفوفة صريحة بنوع smallint[] (القيم أعداد مفحوصة 1..7، لا مدخل نصي).
      const literal = sql<number[]>`ARRAY[${sql.join(days)}]::smallint[]`;
      await trx
        .insertInto('school_work_settings')
        .values({ tenant_id: actor.tenantId, work_days: literal })
        .onConflict((conflict) => conflict.column('tenant_id').doUpdateSet({ work_days: literal }))
        .execute();
      await writeAuditLog(trx, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'school.work_days.updated',
        entityType: 'school_work_settings',
        entityId: null,
        requestId: actor.requestId,
        before: { workDays: before ? [...before.workDays].sort((a, b) => a - b) : null },
        after: { workDays: days },
      });
    });
    return this.get(actor.tenantId);
  }

  async listHolidays(tenantId: string): Promise<SchoolHoliday[]> {
    const rows = await this.tenantDb.withTenant(tenantId, (trx) =>
      trx
        .selectFrom('school_holidays')
        .select([
          'id',
          'name',
          sql<string>`starts_on::text`.as('startsOn'),
          sql<string>`ends_on::text`.as('endsOn'),
        ])
        .orderBy('starts_on')
        .orderBy('name')
        .orderBy('id')
        .execute(),
    );
    return rows.map(toHoliday);
  }

  async createHoliday(actor: SettingsActor, input: HolidayInput): Promise<SchoolHoliday> {
    return this.tenantDb.withTenant(actor.tenantId, async (trx) => {
      const row = await trx
        .insertInto('school_holidays')
        .values({
          tenant_id: actor.tenantId,
          name: input.name,
          starts_on: input.startsOn,
          ends_on: input.endsOn,
        })
        .returning([
          'id',
          'name',
          sql<string>`starts_on::text`.as('startsOn'),
          sql<string>`ends_on::text`.as('endsOn'),
        ])
        .executeTakeFirstOrThrow();
      const holiday = toHoliday(row);
      await writeAuditLog(trx, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'school.holiday.created',
        entityType: 'school_holiday',
        entityId: holiday.id,
        requestId: actor.requestId,
        after: { ...holiday },
      });
      return holiday;
    });
  }

  async updateHoliday(
    actor: SettingsActor,
    id: string,
    input: HolidayInput,
  ): Promise<SchoolHoliday> {
    return this.tenantDb.withTenant(actor.tenantId, async (trx) => {
      const before = await this.findHoliday(trx, id);
      if (!before) throw holidayNotFound();
      await trx
        .updateTable('school_holidays')
        .set({ name: input.name, starts_on: input.startsOn, ends_on: input.endsOn })
        .where('id', '=', id)
        .execute();
      const after: SchoolHoliday = { id, ...input };
      await writeAuditLog(trx, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'school.holiday.updated',
        entityType: 'school_holiday',
        entityId: id,
        requestId: actor.requestId,
        before: { ...before },
        after: { ...after },
      });
      return after;
    });
  }

  /** إعدادات وليست مالاً: الحذف جائز، بتدقيق يحفظ ما حُذف. */
  async removeHoliday(actor: SettingsActor, id: string): Promise<void> {
    await this.tenantDb.withTenant(actor.tenantId, async (trx) => {
      const before = await this.findHoliday(trx, id);
      if (!before) throw holidayNotFound();
      await trx.deleteFrom('school_holidays').where('id', '=', id).execute();
      await writeAuditLog(trx, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'school.holiday.deleted',
        entityType: 'school_holiday',
        entityId: id,
        requestId: actor.requestId,
        before: { ...before },
      });
    });
  }

  private async findHoliday(
    trx: TenantTransaction,
    id: string,
  ): Promise<SchoolHoliday | undefined> {
    const row = await trx
      .selectFrom('school_holidays')
      .select([
        'id',
        'name',
        sql<string>`starts_on::text`.as('startsOn'),
        sql<string>`ends_on::text`.as('endsOn'),
      ])
      .where('id', '=', id)
      .executeTakeFirst();
    return row ? toHoliday(row) : undefined;
  }
}
