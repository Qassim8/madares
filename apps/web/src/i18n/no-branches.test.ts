import { describe, expect, it } from 'vitest';
import { ar } from './ar';

/**
 * DEC-020: تعدد الفروع مؤجل إلى الإصدار 1.2. لا يظهر للمستخدم أي ذكر للفروع في الإصدار 1.
 * (الفرع الرئيسي موجود في الخلفية فقط.) كلمة "ترحيل" (transport) مسموحة وليست منها.
 */
function collect(value: unknown, path: string, out: [string, string][]) {
  if (typeof value === 'string') out.push([path, value]);
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) collect(child, `${path}.${key}`, out);
  }
}

describe('لا ذكر للفروع في واجهة الإصدار 1', () => {
  it('لا نص عربي يحوي "فرع" أو "الفروع"', () => {
    const strings: [string, string][] = [];
    collect(ar, 'ar', strings);
    expect(strings.length).toBeGreaterThan(100);
    expect(strings.filter(([, text]) => /فرع|الفروع|فروع/.test(text))).toEqual([]);
  });
});
