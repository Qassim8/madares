import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

/**
 * يحمّل ملف .env إن وُجد في مجلد التشغيل. لا يستبدل متغيرات موجودة أصلاً في البيئة،
 * فتتقدم متغيرات CI والنشر على الملف.
 */
export function loadEnvFile(path = '.env'): void {
  if (!existsSync(path)) return;

  for (const [key, value] of Object.entries(parseEnv(readFileSync(path, 'utf8')))) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}
