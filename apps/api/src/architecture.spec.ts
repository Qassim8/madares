import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * حدود الوصول لقاعدة البيانات (الخطوتان 01 و02a)، بجانب قاعدة no-restricted-imports في ESLint:
 * 1) لا شيء خارج src/platform يستورد منه، إلا app.module.ts لـ platform/platform.module.js وحده،
 *    وأوامر CLI (src/cli) لـ platform.module.js وplatform-tenants.service.js فقط.
 * 2) لا وصول خام للقاعدة (pg، create-pool، database.tokens) خارج src/database وsrc/platform
 *    وsrc/modules/auth/internal.
 * 3) لا شيء خارج src/modules/auth يستورد من auth/internal (دور school_auth: password_hash والجلسات).
 */
const THIS_FILE = fileURLToPath(import.meta.url);
const SRC_DIR = dirname(THIS_FILE);

type SourceFiles = ReadonlyMap<string, string>; // مسار نسبي إلى src (بشرطات /) ← المحتوى

const IMPORT_PATTERNS = [
  /\bfrom\s+['"]([^'"]+)['"]/g, // import ... from 'x' / export ... from 'x'
  /\bimport\s+['"]([^'"]+)['"]/g, // import 'x'
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g, // import('x')
];

const RAW_DB_TARGETS = ['database/create-pool.js', 'database/database.tokens.js'];
const CLI_PLATFORM_TARGETS = [
  'platform/platform.module.js',
  'platform/platform-tenants.service.js',
];
const AUTH_DIR = 'modules/auth/';
const AUTH_INTERNAL_DIR = 'modules/auth/internal/';

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listSourceFiles(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

function readSources(): SourceFiles {
  return new Map(
    // هذا الملف مستثنى: أمثلته المصطنعة نصوص تشبه الاستيراد.
    listSourceFiles(SRC_DIR)
      .filter((file) => file !== THIS_FILE)
      .map((file) => [relative(SRC_DIR, file).split(sep).join('/'), readFileSync(file, 'utf8')]),
  );
}

/** يعيد [المستورِد، الهدف]؛ الهدف مسار نسبي إلى src للاستيراد النسبي، أو اسم الحزمة كما هو. */
function collectImports(files: SourceFiles): Array<[string, string]> {
  const edges: Array<[string, string]> = [];
  for (const [file, content] of files) {
    for (const pattern of IMPORT_PATTERNS) {
      for (const match of content.matchAll(pattern)) {
        const specifier = match[1];
        if (!specifier) continue;
        const target = specifier.startsWith('.')
          ? posix.normalize(posix.join(posix.dirname(file), specifier))
          : specifier;
        edges.push([file, target]);
      }
    }
  }
  return edges;
}

function findBoundaryViolations(files: SourceFiles): string[] {
  const violations: string[] = [];
  for (const [importer, target] of collectImports(files)) {
    const inPlatform = importer.startsWith('platform/');
    const inDatabase = importer.startsWith('database/');
    const inAuthInternal = importer.startsWith(AUTH_INTERNAL_DIR);

    if (target.startsWith('platform/') && !inPlatform) {
      const allowed =
        (importer === 'app.module.ts' && target === 'platform/platform.module.js') ||
        (importer.startsWith('cli/') && CLI_PLATFORM_TARGETS.includes(target));
      if (!allowed) violations.push(`${importer} → ${target} (مسار المنصة خاص بـ PlatformModule)`);
    }

    if (
      !inPlatform &&
      !inDatabase &&
      !inAuthInternal &&
      (target === 'pg' || RAW_DB_TARGETS.includes(target))
    ) {
      violations.push(`${importer} → ${target} (وصول خام للقاعدة؛ استعمل TenantDatabase)`);
    }

    if (target.startsWith(AUTH_INTERNAL_DIR) && !importer.startsWith(AUTH_DIR)) {
      violations.push(`${importer} → ${target} (طبقة قاعدة الهوية خاصة بـ AuthModule)`);
    }
  }
  return violations;
}

describe('حدود الوصول لقاعدة البيانات', () => {
  const sources = readSources();

  it('الفحص يرى الكود فعلاً (ليس فارغاً)', () => {
    expect(sources.has('app.module.ts')).toBe(true);
    expect(collectImports(sources)).toContainEqual([
      'app.module.ts',
      'platform/platform.module.js',
    ]);
  });

  it('لا وحدة غير PlatformModule تستورد من مسار المنصة، ولا وصول خام للقاعدة', () => {
    expect(findBoundaryViolations(sources)).toEqual([]);
  });

  it('يكشف المخالفات في أمثلة مصطنعة', () => {
    const fake: SourceFiles = new Map([
      [
        'modules/students/students.service.ts',
        "import { X } from '../../platform/platform-db.js';",
      ],
      ['modules/fees/fees.service.ts', "import { Pool } from 'pg';"],
      ['modules/x/x.ts', "export { PLATFORM_KYSELY } from '../../platform/platform-db.js';"],
      ['modules/y/y.ts', "const m = await import('../../database/database.tokens.js');"],
      [
        'app.module.ts',
        "import { PlatformTenantsService } from './platform/platform-tenants.service.js';",
      ],
      ['database/tenant-database.ts', "import { createKysely } from './create-pool.js';"],
      ['modules/grades/grades.service.ts', "import { AuthDb } from '../auth/internal/auth-db.js';"],
      ['modules/auth/auth.service.ts', "import { AuthDb } from './internal/auth-db.js';"],
      [
        'modules/auth/internal/auth-db.ts',
        "import { createKysely } from '../../../database/create-pool.js';",
      ],
      ['modules/auth/raw.ts', "import { Pool } from 'pg';"],
      [
        'cli/commands.ts',
        "import { PlatformTenantsService } from '../platform/platform-tenants.service.js';",
      ],
      ['cli/raw-platform.ts', "import { PLATFORM_KYSELY } from '../platform/platform-db.js';"],
      [
        'cli/raw-auth.ts',
        "import { findUserByEmail } from '../modules/auth/internal/auth-store.js';",
      ],
    ]);

    expect(findBoundaryViolations(fake)).toEqual([
      'modules/students/students.service.ts → platform/platform-db.js (مسار المنصة خاص بـ PlatformModule)',
      'modules/fees/fees.service.ts → pg (وصول خام للقاعدة؛ استعمل TenantDatabase)',
      'modules/x/x.ts → platform/platform-db.js (مسار المنصة خاص بـ PlatformModule)',
      'modules/y/y.ts → database/database.tokens.js (وصول خام للقاعدة؛ استعمل TenantDatabase)',
      'app.module.ts → platform/platform-tenants.service.js (مسار المنصة خاص بـ PlatformModule)',
      'modules/grades/grades.service.ts → modules/auth/internal/auth-db.js (طبقة قاعدة الهوية خاصة بـ AuthModule)',
      'modules/auth/raw.ts → pg (وصول خام للقاعدة؛ استعمل TenantDatabase)',
      'cli/raw-platform.ts → platform/platform-db.js (مسار المنصة خاص بـ PlatformModule)',
      'cli/raw-auth.ts → modules/auth/internal/auth-store.js (طبقة قاعدة الهوية خاصة بـ AuthModule)',
    ]);
  });
});
