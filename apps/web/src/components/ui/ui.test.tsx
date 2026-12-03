import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './button';
import { ConfirmDialog } from './confirm-dialog';
import { EmptyState } from './empty-state';
import { ErrorState } from './error-state';
import { FormField } from './form-field';
import { Input } from './input';
import { OneTimeSecret } from './one-time-secret';
import { PageHeader } from './page-header';
import { Skeleton } from './skeleton';
import { StatusBadge } from './status-badge';

describe('Button', () => {
  it('loading يعطّل الزر ويعلن الانشغال', () => {
    render(<Button loading>حفظ</Button>);
    const button = screen.getByRole('button', { name: 'حفظ' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });
  it('نوعه button افتراضياً (لا يرسل نموذجاً دون قصد)', () => {
    render(<Button>س</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
  });
});

describe('FormField + Input', () => {
  it('يربط التسمية والتلميح والخطأ بالحقل', () => {
    render(
      <FormField label="البريد" hint="مثال: a@b.com" error="مطلوب">
        {(control) => <Input {...control} invalid />}
      </FormField>,
    );
    const input = screen.getByLabelText('البريد');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const describedBy = input.getAttribute('aria-describedby') ?? '';
    expect(describedBy.split(' ')).toHaveLength(2);
    expect(screen.getByRole('alert')).toHaveTextContent('مطلوب');
    expect(document.getElementById(describedBy.split(' ')[0] ?? '')).toHaveTextContent('مثال');
  });
  it('بلا خطأ: لا aria-invalid ولا alert', () => {
    render(<FormField label="س">{(control) => <Input {...control} />}</FormField>);
    expect(screen.getByLabelText('س')).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('PageHeader / EmptyState / ErrorState / Skeleton / StatusBadge', () => {
  it('PageHeader', () => {
    render(<PageHeader title="العنوان" description="وصف" actions={<button>إجراء</button>} />);
    expect(screen.getByRole('heading', { name: 'العنوان' })).toBeInTheDocument();
    expect(screen.getByText('وصف')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'إجراء' })).toBeInTheDocument();
  });
  it('EmptyState يرشد المستخدم', () => {
    render(<EmptyState title="لا طلاب" description="أضف طالباً" action={<button>إضافة</button>} />);
    expect(screen.getByText('لا طلاب')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'إضافة' })).toBeInTheDocument();
  });
  it('ErrorState: زر إعادة المحاولة', async () => {
    const retry = vi.fn();
    render(<ErrorState message="فشل" onRetry={retry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('فشل');
    await userEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(retry).toHaveBeenCalledOnce();
  });
  it('Skeleton مخفي عن قارئات الشاشة', () => {
    const { container } = render(<Skeleton className="h-4" />);
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
  });
  it('StatusBadge بالعربية', () => {
    render(<StatusBadge status="overdue" />);
    expect(screen.getByText('متأخر')).toBeInTheDocument();
  });
});

describe('ConfirmDialog', () => {
  it('السبب الإلزامي: لا تأكيد دونه', async () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="تعطيل المستخدم"
        requireReason
        destructive
        confirmLabel="تعطيل"
        onConfirm={onConfirm}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'تعطيل' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(await screen.findByText('السبب إلزامي.')).toBeInTheDocument();

    await userEvent.type(screen.getByRole('textbox', { name: 'السبب' }), '  ترك العمل ');
    await userEvent.click(screen.getByRole('button', { name: 'تعطيل' }));
    expect(onConfirm).toHaveBeenCalledWith('ترك العمل');
  });
  it('بلا سبب مطلوب: يؤكد مباشرة، والإلغاء يغلق', async () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(<ConfirmDialog open onOpenChange={onOpenChange} title="تأكيد" onConfirm={onConfirm} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'تأكيد' }));
    expect(onConfirm).toHaveBeenCalledWith(undefined);
    await userEvent.click(screen.getByRole('button', { name: 'إلغاء' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('OneTimeSecret', () => {
  it('يعرض السر ltr مع تحذير، والنسخ يعمل', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(<OneTimeSecret secret="Ab3$xyz-Qw9!pLmN" />);
    const code = screen.getByText('Ab3$xyz-Qw9!pLmN');
    expect(code).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText(/مرة واحدة فقط/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'نسخ' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Ab3$xyz-Qw9!pLmN'));
    expect(await screen.findByRole('button', { name: 'تم النسخ' })).toBeInTheDocument();
  });
});
