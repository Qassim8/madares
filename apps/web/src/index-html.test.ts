import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('index.html', () => {
  it('يضبط العربية واتجاه RTL افتراضياً', () => {
    // vitest يعمل من مجلد apps/web
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

    expect(html).toMatch(/<html[^>]*\blang="ar"/);
    expect(html).toMatch(/<html[^>]*\bdir="rtl"/);
  });
});
