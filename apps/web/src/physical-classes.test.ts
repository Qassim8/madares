import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RTL حقيقي: لا أصناف فيزيائية (left/right) في الواجهة؛ المنطقية فقط (ms/me/ps/pe/start/end).
 * الأصناف الفيزيائية تنكسر عند تبديل الاتجاه.
 */
const FORBIDDEN: Array<[string, RegExp]> = [
  ['ml-/mr-/pl-/pr-', /(?<![\w-])-?(?:ml|mr|pl|pr)-/],
  ['scroll-ml/mr/pl/pr', /(?<![\w-])-?scroll-(?:ml|mr|pl|pr)-/],
  ['left-/right- (موضع)', /(?<![\w-])-?(?:left|right)-(?!\w*:)/],
  ['text-left/right', /(?<![\w-])text-(?:left|right)(?![\w-])/],
  ['float-left/right', /(?<![\w-])float-(?:left|right)(?![\w-])/],
  ['border-l/r', /(?<![\w-])border-(?:l|r)(?:-|\s|"|'|`|$)/],
  ['rounded-l/r', /(?<![\w-])rounded-(?:l|r)(?:-|\s|"|'|`|$)/],
  ['rounded-tl/tr/bl/br', /(?<![\w-])rounded-(?:tl|tr|bl|br)(?:-|\s|"|'|`|$)/],
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'test' ? [] : sourceFiles(path);
    return /\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('لا أصناف فيزيائية في الأنماط', () => {
  const files = sourceFiles(resolve(process.cwd(), 'src'));

  it('يوجد ملفات للفحص', () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(FORBIDDEN)('%s', (_name, pattern) => {
    const hits = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, index) => ({ file, line: index + 1, text: line }))
        // التعليقات توثّق الممنوع نفسه.
        .filter(({ text }) => !/^\s*(\/\/|\/\*|\*)/.test(text) && pattern.test(text)),
    );
    expect(hits).toEqual([]);
  });

  it('الفحص نفسه يكتشف المخالفات (لا يمر صامتاً)', () => {
    const samples = [
      'ml-2',
      'class="mr-4"',
      'pl-3',
      'pr-1',
      'left-0',
      '-right-2',
      'text-left',
      'text-right',
      'float-left',
      'float-right',
      'border-l',
      'border-r-2',
      'rounded-l-md',
      'rounded-r',
      'rounded-tl-lg',
      'rounded-br-lg',
      'scroll-ml-4',
    ];
    for (const sample of samples) {
      expect(FORBIDDEN.some(([, pattern]) => pattern.test(`"${sample}"`))).toBe(true);
    }
    for (const ok of [
      'ms-2',
      'me-4',
      'ps-3',
      'start-0',
      'end-0',
      'text-start',
      'border-s',
      'rounded-s-md',
      'rtl:rotate-180',
      'border-border',
      'inset-x-4',
    ]) {
      expect(FORBIDDEN.some(([, pattern]) => pattern.test(`"${ok}"`))).toBe(false);
    }
  });
});
