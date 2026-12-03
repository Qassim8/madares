import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DataTable, type DataTableProps } from './data-table';

interface Row {
  id: string;
  name: string;
  email: string;
}

const ROWS: Row[] = [
  { id: '1', name: 'أحمد', email: 'ahmad@example.test' },
  { id: '2', name: 'بشير', email: 'bashir@example.test' },
];

function setup(overrides: Partial<DataTableProps<Row>> = {}) {
  const onPageChange = vi.fn();
  const onSortChange = vi.fn();
  const onSearch = vi.fn();
  const props: DataTableProps<Row> = {
    caption: 'المستخدمون',
    columns: [
      { id: 'name', header: 'الاسم', cell: (r) => r.name, sortable: true, primary: true },
      { id: 'email', header: 'البريد', cell: (r) => r.email, sortable: true },
    ],
    rows: ROWS,
    rowKey: (r) => r.id,
    empty: { title: 'لا بيانات', description: 'أضف أول سجل' },
    page: 1,
    pageSize: 2,
    total: 5,
    onPageChange,
    onSortChange,
    sort: { id: 'name', order: 'asc' },
    search: { value: '', onChange: onSearch, placeholder: 'بحث' },
    ...overrides,
  };
  return { ...render(<DataTable {...props} />), onPageChange, onSortChange, onSearch };
}

describe('DataTable', () => {
  it('يعرض الصفوف في جدول بعنوان مخفي، ويسمّي كل خلية بعمودها (للبطاقات على الهاتف)', () => {
    setup();
    const table = screen.getByRole('table', { name: 'المستخدمون' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('أحمد')).toBeInTheDocument();
    // الخلية غير الأساسية تحمل data-label لتظهر تسميتها في البطاقة.
    expect(within(table).getByText('ahmad@example.test').closest('td')).toHaveAttribute(
      'data-label',
      'البريد',
    );
    expect(within(table).getByText('أحمد').closest('td')).not.toHaveAttribute('data-label');
  });

  it('الترتيب: aria-sort على العمود الفعّال، والنقر يبدّل الاتجاه أو العمود', async () => {
    const user = userEvent.setup();
    const { onSortChange } = setup();
    expect(screen.getByRole('columnheader', { name: /الاسم/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    expect(screen.getByRole('columnheader', { name: /البريد/ })).not.toHaveAttribute('aria-sort');

    await user.click(screen.getByRole('button', { name: /الاسم/ }));
    expect(onSortChange).toHaveBeenLastCalledWith({ id: 'name', order: 'desc' });
    await user.click(screen.getByRole('button', { name: /البريد/ }));
    expect(onSortChange).toHaveBeenLastCalledWith({ id: 'email', order: 'asc' });
  });

  it('قائمة الترتيب للهاتف تعمل بلوحة المفاتيح العادية', async () => {
    const user = userEvent.setup();
    const { onSortChange } = setup();
    await user.selectOptions(screen.getByLabelText('ترتيب حسب'), 'email:desc');
    expect(onSortChange).toHaveBeenCalledWith({ id: 'email', order: 'desc' });
  });

  it('الترقيم: النطاق والإجمالي، والسابق معطّل في الصفحة الأولى، والتالي يطلب الصفحة 2', async () => {
    const user = userEvent.setup();
    const { onPageChange } = setup();
    expect(screen.getByText('1–2 من 5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'السابق' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'التالي' }));
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it('الصفحة الأخيرة: التالي معطّل، والسابق يعمل', async () => {
    const user = userEvent.setup();
    const { onPageChange } = setup({ page: 3, rows: [ROWS[0] as Row] });
    expect(screen.getByText('5–5 من 5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'التالي' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'السابق' }));
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it('تغيير حجم الصفحة', async () => {
    const user = userEvent.setup();
    const onPageSizeChange = vi.fn();
    setup({ onPageSizeChange });
    await user.selectOptions(screen.getByLabelText('عدد الصفوف'), '50');
    expect(onPageSizeChange).toHaveBeenCalledWith(50);
  });

  it('البحث يُرسل بعد توقف الكتابة فقط (debounce) وليس مع كل حرف', async () => {
    const user = userEvent.setup();
    const { onSearch } = setup();
    await user.type(screen.getByRole('searchbox', { name: 'بحث' }), 'أحم');
    expect(onSearch).not.toHaveBeenCalled();
    await waitFor(() => expect(onSearch).toHaveBeenCalledWith('أحم'));
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it('التحميل الأول: هياكل بحالة status، بلا جدول', () => {
    setup({ rows: undefined, isLoading: true });
    expect(screen.getByRole('status', { name: 'جارٍ التحميل…' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('التحديث مع صفوف سابقة: تبقى الصفوف ويُعلَّم الجدول مشغولاً', () => {
    setup({ isLoading: true });
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('أحمد')).toBeInTheDocument();
  });

  it('فارغ: عنوان وإرشاد، ولا ترقيم', () => {
    setup({ rows: [], total: 0 });
    expect(screen.getByText('لا بيانات')).toBeInTheDocument();
    expect(screen.getByText('أضف أول سجل')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('فارغ مع بحث: "لا نتائج مطابقة" بدل إرشاد الإنشاء', () => {
    setup({
      rows: [],
      total: 0,
      search: { value: 'زيد', onChange: vi.fn(), placeholder: 'بحث' },
    });
    expect(screen.getByText('لا نتائج مطابقة')).toBeInTheDocument();
    expect(screen.queryByText('أضف أول سجل')).not.toBeInTheDocument();
  });

  it('خطأ: رسالة وإعادة محاولة، بلا جدول', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    setup({ errorMessage: 'تعذّر الوصول إلى الخادم.', onRetry });
    expect(screen.getByRole('alert')).toHaveTextContent('تعذّر الوصول إلى الخادم.');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('إجراءات الصف: عمود أخير بعنوان مخفي', () => {
    setup({ rowActions: (row) => <button type="button">إجراء {row.name}</button> });
    expect(screen.getByRole('button', { name: 'إجراء أحمد' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'الإجراءات' })).toBeInTheDocument();
  });
});
