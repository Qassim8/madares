/** الشرطة المائلة العكسية وأحرف التحكم (0-31 و127) مرفوضة: بعض المتصفحات تحوّلها إلى / أو تتجاهلها. */
function hasForbiddenChars(value: string): boolean {
  if (value.includes(String.fromCharCode(92))) return true;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

/**
 * يحوّل returnTo القادم من الرابط إلى مسار داخلي آمن، وإلا "/". يمنع إعادة التوجيه المفتوحة:
 * //evil.com و/\evil.com وhttps://evil.com وjavascript: وأحرف التحكم كلها ترجع إلى "/".
 * الناتج pathname + search + hash من أصل الصفحة نفسه فقط، ولا يعود إلى /login (حلقة).
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value) return '/';
  if (hasForbiddenChars(value)) return '/';
  let url: URL;
  try {
    url = new URL(value, window.location.origin);
  } catch {
    return '/';
  }
  if (url.origin !== window.location.origin) return '/';
  if (url.pathname === '/login') return '/';
  return `${url.pathname}${url.search}${url.hash}`;
}

/** رابط الدخول مع حفظ الصفحة المطلوبة (تُرمَّز كاملة). */
export function loginUrl(returnTo: string): string {
  const safe = safeReturnTo(returnTo);
  return safe === '/' ? '/login' : `/login?returnTo=${encodeURIComponent(safe)}`;
}
