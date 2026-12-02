import { randomBytes } from 'node:crypto';
import { hash, verify, type Algorithm, type Options } from '@node-rs/argon2';

/**
 * argon2id بمعاملات OWASP Password Storage Cheat Sheet (الخيار الأول لـ argon2id):
 * m = 19 MiB، t = 2، p = 1. وهي نفسها القيم الموصى بها في توثيق @node-rs/argon2 (2.2.x).
 * تُكتب صراحة كي لا يتغير الأمان بتغير افتراضات المكتبة.
 */
const ARGON2ID = 2 satisfies Algorithm;

export const PASSWORD_HASH_OPTIONS: Readonly<Options> = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

/** كل كلمة مرور تُطبَّع NFC قبل التجزئة والتحقق، فلا يختلف الشكل المركب عن المفكك. */
export function normalizePassword(password: string): string {
  return password.normalize('NFC');
}

export function hashPassword(password: string): Promise<string> {
  return hash(normalizePassword(password), PASSWORD_HASH_OPTIONS);
}

/** لا يرمي عند hash تالف: يعيد false. */
export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, normalizePassword(password));
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * تحقق وهمي بالكلفة نفسها، للبريد غير الموجود أو الحساب المقفل/المعطّل: زمن الرد لا يكشف السبب.
 * النتيجة مهملة دائماً.
 */
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hash(randomBytes(32).toString('base64url'), PASSWORD_HASH_OPTIONS);
  await verifyPassword(await dummyHash, password);
}
