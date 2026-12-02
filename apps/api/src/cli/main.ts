import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { ConfigError } from '../config/app-config.js';
import { loadEnvFile } from '../config/load-env-file.js';
import { UnsafeDatabaseRoleError } from '../database/role-safety.js';
import { CliModule } from './cli.module.js';
import {
  AuthAdminError,
  bootstrapPlatformAdmin,
  createSchoolWithOwner,
  resetPlatformAdminPassword,
  type CommandOutput,
} from './commands.js';

/**
 * أوامر التهيئة الأولى (دون بريد ودون واجهة). تُشغَّل من جذر المستودع:
 *   pnpm platform:bootstrap --email <e> --name <n>
 *   pnpm platform:create-school --name <n> --slug <s> --timezone <tz> --owner-email <e> --owner-name <n>
 *   pnpm platform:reset-admin-password --email <e>
 * تقرأ apps/api/.env (مهما كان مجلد التشغيل).
 */
const USAGE = `الاستعمال:
  bootstrap-platform-admin --email <email> --name <full name>
  create-school --name <name> --slug <slug> --timezone <IANA tz> --owner-email <email> --owner-name <full name>
  reset-platform-admin-password --email <email>`;

class UsageError extends Error {}

function required(values: Record<string, string | undefined>, name: string): string {
  const value = values[name]?.trim();
  if (!value) throw new UsageError(`الخيار --${name} مطلوب.`);
  return value;
}

async function run(argv: string[]): Promise<CommandOutput> {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    strict: true,
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      slug: { type: 'string' },
      timezone: { type: 'string' },
      'owner-email': { type: 'string' },
      'owner-name': { type: 'string' },
    },
  });

  // تحقق من المدخلات قبل الاتصال بالقاعدة.
  let execute: (
    app: Awaited<ReturnType<typeof NestFactory.createApplicationContext>>,
  ) => Promise<CommandOutput>;
  switch (command) {
    case 'bootstrap-platform-admin': {
      const input = { email: required(values, 'email'), name: required(values, 'name') };
      execute = (app) => bootstrapPlatformAdmin(app, input);
      break;
    }
    case 'create-school': {
      const input = {
        name: required(values, 'name'),
        slug: required(values, 'slug'),
        timezone: required(values, 'timezone'),
        ownerEmail: required(values, 'owner-email'),
        ownerName: required(values, 'owner-name'),
      };
      execute = (app) => createSchoolWithOwner(app, input);
      break;
    }
    case 'reset-platform-admin-password': {
      const input = { email: required(values, 'email') };
      execute = (app) => resetPlatformAdminPassword(app, input);
      break;
    }
    default:
      throw new UsageError(command ? `أمر غير معروف: ${command}` : 'لم يُحدد أمر.');
  }

  const app = await NestFactory.createApplicationContext(CliModule, { logger: ['error'] });
  try {
    await app.init();
    return await execute(app);
  } finally {
    await app.close();
  }
}

loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)));

try {
  const output = await run(process.argv.slice(2));
  process.stdout.write(`${output.lines.join('\n')}\n`);
} catch (error) {
  if (error instanceof UsageError) {
    process.stderr.write(`${error.message}\n\n${USAGE}\n`);
  } else if (
    error instanceof AuthAdminError ||
    error instanceof ConfigError ||
    error instanceof UnsafeDatabaseRoleError
  ) {
    process.stderr.write(`${error.message}\n`);
  } else {
    process.stderr.write(`فشل الأمر: ${error instanceof Error ? error.message : String(error)}\n`);
  }
  process.exitCode = 1;
}
