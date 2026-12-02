import { checkPasswordPolicy } from './password-policy.js';

describe('سياسة كلمة المرور (10 أحرف على الأقل، وحرف ورقم ورمز)', () => {
  const ctx = { email: 'staff@example.test' };

  it('يقبل كلمة تجتاز كل الشروط', () => {
    expect(checkPasswordPolicy('Correct-Horse-42!', ctx)).toEqual([]);
    expect(checkPasswordPolicy('abcdefg1-x', ctx)).toEqual([]); // 10 بالضبط
  });

  it('يقبل الحروف والأرقام العربية', () => {
    expect(checkPasswordPolicy('مدرستي-الجميلة-٢٠٢٦', ctx)).toEqual([]);
    expect(checkPasswordPolicy('كلمةسرية5!x', ctx)).toEqual([]);
  });

  it.each([
    ['abcdefg1-', ['too_short']],
    ['abcdefghij!', ['missing_digit']],
    ['abcdefghij1', ['missing_symbol']],
    ['1234567890!', ['missing_letter']],
    ['short', ['too_short', 'missing_digit', 'missing_symbol']],
  ])('%s → %j', (password, expected) => {
    expect(checkPasswordPolicy(password, ctx)).toEqual(expected);
  });

  it('يرفض أطول من 128', () => {
    expect(checkPasswordPolicy(`a1!${'x'.repeat(126)}`, ctx)).toEqual(['too_long']);
  });

  it('الطول بالمحارف بعد NFC، لا بوحدات UTF-16', () => {
    // 9 محارف + رمز تعبيري واحد (وحدتا UTF-16) = 10 محارف.
    expect(checkPasswordPolicy('abcdefg1-😀', ctx)).toEqual([]);
    // "é" مفككة (e + ◌́) تُحسب محرفاً واحداً بعد التطبيع.
    expect(checkPasswordPolicy('abcdef1-e\u0301', ctx)).toEqual(['too_short']);
  });

  it('يرفض مساواة البريد (بلا حساسية لحالة الأحرف) والكلمة الحالية', () => {
    expect(checkPasswordPolicy('Staff1@Example.test', { email: 'staff1@example.test' })).toContain(
      'same_as_email',
    );
    expect(
      checkPasswordPolicy('Correct-Horse-42!', { ...ctx, currentPassword: 'Correct-Horse-42!' }),
    ).toEqual(['same_as_current']);
  });
});
