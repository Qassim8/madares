import type { Kysely } from 'kysely';

/**
 * أنواع الجداول. فارغة في الخطوة 00 (لا جداول أعمال بعد)،
 * وتُضاف إليها واجهة لكل جدول مع ترحيله.
 */
export type Database = Record<string, never>;

export type Db = Kysely<Database>;
