import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatMoney, MoneyAmount } from './money-amount';

describe('formatMoney', () => {
  it('منزلتان', () => {
    expect(formatMoney('1250', 2)).toBe('1,250.00');
    expect(formatMoney('1250.5', 2)).toBe('1,250.50');
    expect(formatMoney('0.1', 2)).toBe('0.10');
  });
  it('بلا منازل (0) وثلاث منازل', () => {
    expect(formatMoney('45000', 0)).toBe('45,000');
    expect(formatMoney('45000.5', 0)).toBe('45,001');
    expect(formatMoney('12.3456', 3)).toBe('12.346');
    expect(formatMoney('1', 3)).toBe('1.000');
  });
  it('صفر', () => {
    expect(formatMoney('0', 2)).toBe('0.00');
    expect(formatMoney('0.00', 0)).toBe('0');
    expect(formatMoney('-0', 2)).toBe('0.00');
  });
  it('سالب، والصفر المقرّب بلا إشارة', () => {
    expect(formatMoney('-1234.5', 2)).toBe('-1,234.50');
    expect(formatMoney('-0.001', 2)).toBe('0.00');
    expect(formatMoney('-0.005', 2)).toBe('-0.01');
  });
  it('مبالغ كبيرة جداً بلا فقدان دقة (لا float)', () => {
    expect(formatMoney('9007199254740993', 2)).toBe('9,007,199,254,740,993.00');
    expect(formatMoney('123456789012345678901234567890.12', 2)).toBe(
      '123,456,789,012,345,678,901,234,567,890.12',
    );
    expect(formatMoney('0.1000000000000000055511151231257827', 2)).toBe('0.10');
  });
  it('التقريب نصفاً لأعلى على الحدود', () => {
    expect(formatMoney('1.005', 2)).toBe('1.01'); // float يعطي 1.00
    expect(formatMoney('2.675', 2)).toBe('2.68');
  });
  it('يرفض مدخلاً غير رقمي ومنازل غير صالحة', () => {
    expect(() => formatMoney('abc', 2)).toThrow(TypeError);
    expect(() => formatMoney('1e5', 2)).toThrow(TypeError);
    expect(() => formatMoney('', 2)).toThrow(TypeError);
    expect(() => formatMoney('1', -1)).toThrow(RangeError);
    expect(() => formatMoney('1', 1.5)).toThrow(RangeError);
  });
});

describe('MoneyAmount', () => {
  it('يعرض الرقم برمز العملة، والرقم ltr', () => {
    render(<MoneyAmount amount="1250" currency="ر.س" decimals={2} />);
    const node = screen.getByText('1,250.00');
    expect(node.tagName).toBe('BDI');
    expect(node).toHaveAttribute('dir', 'ltr');
    expect(node.parentElement).toHaveTextContent('1,250.00 ر.س');
  });
});
