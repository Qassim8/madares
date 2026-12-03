import Decimal from 'decimal.js';
import { cn } from '../../lib/utils';

export interface MoneyAmountProps {
  /** المبلغ نصاً (لا number أبداً): "1250.5". */
  amount: string;
  /** رمز العملة المعروض (مثل "ر.س" أو "ج.س")، من إعدادات العملة لا من الكود. */
  currency: string;
  /** عدد المنازل العشرية للعملة (0 أو 2 أو 3...). */
  decimals: number;
  className?: string;
}

/**
 * يُنسّق المبلغ نصياً: تقريب بـ decimal.js (ROUND_HALF_UP) ثم تجميع الآحاد بفواصل بالنص، دون
 * parseFloat ولا Number. يرمي خطأً على مدخل غير رقمي بدل عرض رقم مضلل.
 */
export function formatMoney(amount: string, decimals: number): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 6) {
    throw new RangeError(`عدد المنازل غير صالح: ${String(decimals)}`);
  }
  if (!/^-?\d+(\.\d+)?$/.test(amount.trim())) {
    throw new TypeError('المبلغ يجب أن يكون نصاً رقمياً');
  }
  const rounded = new Decimal(amount.trim()).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  const fixed = rounded.abs().toFixed(decimals);
  const [integer = '0', fraction] = fixed.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = fraction === undefined ? grouped : `${grouped}.${fraction}`;
  // الصفر المقرّب (مثل -0.001 بمنزلتين) لا يحمل إشارة.
  return rounded.isNegative() && !rounded.isZero() ? `-${body}` : body;
}

/** المكون الوحيد المسموح لعرض المال (docs/design/ui-guidelines.md §6). */
export function MoneyAmount({ amount, currency, decimals, className }: MoneyAmountProps) {
  const formatted = formatMoney(amount, decimals);
  return (
    <span className={cn('whitespace-nowrap tabular-nums', className)}>
      <bdi dir="ltr">{formatted}</bdi> {currency}
    </span>
  );
}
