import { describe, expect, it } from 'vitest';
import { passwordRuleStates, violationsOf } from './password-rules';

const ctx = { email: 'user@example.test' };

describe('violationsOf (يعكس سياسة الخادم)', () => {
  it('كلمة قوية: لا مخالفات', () => {
    expect(violationsOf('Correct-Horse-42!', ctx)).toEqual([]);
  });
  it('قصيرة بلا رقم ولا رمز', () => {
    expect(violationsOf('abc', ctx)).toEqual(['too_short', 'missing_digit', 'missing_symbol']);
  });
  it('تقبل العربية حرفاً', () => {
    expect(violationsOf('كلمةمرور-12345', ctx)).toEqual([]);
  });
  it('تساوي البريد أو الكلمة الحالية', () => {
    expect(violationsOf('USER@example.test', ctx)).toContain('same_as_email');
    expect(violationsOf('Same-Pass-1234', { ...ctx, currentPassword: 'Same-Pass-1234' })).toContain(
      'same_as_current',
    );
  });
  it('أطول من 128 محرفاً', () => {
    expect(violationsOf(`a1!${'x'.repeat(130)}`, ctx)).toContain('too_long');
  });
});

describe('passwordRuleStates', () => {
  it('تتحقق الشروط واحداً واحداً أثناء الكتابة', () => {
    const state = (password: string) =>
      Object.fromEntries(passwordRuleStates(password, ctx).map((s) => [s.rule, s.ok]));
    expect(state('')).toMatchObject({ too_short: false, missing_letter: false });
    expect(state('abcdefghij')).toMatchObject({
      too_short: true,
      missing_letter: true,
      missing_digit: false,
      missing_symbol: false,
    });
    expect(state('abcdefghi1!')).toMatchObject({ missing_digit: true, missing_symbol: true });
  });
});
