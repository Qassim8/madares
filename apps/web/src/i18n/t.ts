import { ar } from './ar';

type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

/** مفتاح رسالة مكتوب النوع، مثل 'auth.login.title'. المفتاح الخاطئ يُكتشف وقت الترجمة. */
export type MessageKey = Leaves<typeof ar>;

type Params = Record<string, string | number>;

/**
 * الرسائل في ملفات i18n/ar فقط (لا نص عربي داخل المكونات). {name} يُستبدل من params.
 * إضافة الإنجليزية لاحقاً: مجلد en بالبنية نفسها وتبديل القاموس هنا.
 */
export function t(key: MessageKey, params?: Params): string {
  let value: unknown = ar;
  for (const part of key.split('.')) {
    value = (value as Record<string, unknown>)[part];
  }
  const text = typeof value === 'string' ? value : key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
}
