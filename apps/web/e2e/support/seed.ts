import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { apiTestEnv } from './test-urls';

/**
 * تجهيز بيانات e2e بإعادة استعمال خدمات الـ CLI والعضويات الموجودة (لا SQL يدوي). بيانات اصطناعية
 * فقط، وبريد وslug فريدان لكل استدعاء كي لا تتعارض التشغيلات.
 */
const RUNNER = fileURLToPath(new URL('./seed-runner.mjs', import.meta.url));
const WEB_ORIGIN = 'http://localhost:4173';

function runSeed<T>(input: Record<string, unknown>): T {
  const stdout = execFileSync(process.execPath, [RUNNER, JSON.stringify(input)], {
    env: { ...process.env, ...apiTestEnv(WEB_ORIGIN) },
    encoding: 'utf8',
    timeout: 60_000,
  });
  return JSON.parse(stdout) as T;
}

export interface SeededSchool {
  tenantId: string;
  name: string;
  ownerUserId: string;
  ownerEmail: string;
  ownerName: string;
  /** كلمة مؤقتة: أول دخول يُجبر على تغييرها. */
  tempPassword: string;
}

export function seedSchool(name: string, ownerName = 'مدير مدرسة تجريبي'): SeededSchool {
  const unique = randomUUID().slice(0, 8);
  const ownerEmail = `owner-${unique}@example.test`;
  const created = runSeed<{ tenantId: string; ownerUserId: string; tempPassword: string }>({
    command: 'create-school',
    name,
    slug: `e2e-${unique}`,
    ownerEmail,
    ownerName,
  });
  return { ...created, name, ownerEmail, ownerName };
}

/** يضيف مالك مدرسة موجود عضواً في مدرسة أخرى ببريده (عضوية فقط، بلا كلمة جديدة). */
export function addExistingUserToSchool(school: SeededSchool, email: string, fullName: string) {
  return runSeed<{ accountExisted: boolean; userId: string }>({
    command: 'add-member',
    tenantId: school.tenantId,
    actorUserId: school.ownerUserId,
    email,
    fullName,
  });
}
