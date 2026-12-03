import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { t } from '../../i18n/t';
import { cn } from '../../lib/utils';
import { Button } from './button';
import { EmptyState } from './empty-state';
import { ErrorState } from './error-state';
import { Input } from './input';
import { Skeleton } from './skeleton';

export type SortOrder = 'asc' | 'desc';

export interface DataTableColumn<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** يظهر زر الترتيب في الترويسة (وفي قائمة الترتيب على الهاتف). الترتيب من الخادم. */
  sortable?: boolean;
  /** عنوان البطاقة على الهاتف: يُعرض بلا تسمية، بخط أكبر. عمود واحد على الأكثر. */
  primary?: boolean;
  className?: string;
}

export interface DataTableProps<T> {
  /** اسم الجدول لقارئات الشاشة. */
  caption: string;
  columns: readonly DataTableColumn<T>[];
  /** undefined أثناء التحميل الأول. */
  rows: readonly T[] | undefined;
  rowKey: (row: T) => string;
  isLoading?: boolean;
  /** رسالة خطأ جاهزة (مترجمة)، مع إعادة المحاولة. */
  errorMessage?: string | undefined;
  onRetry?: () => void;
  empty: { title: string; description?: string; action?: ReactNode };
  /** إجراءات الصف (عمود أخير؛ يظهر أسفل البطاقة على الهاتف). */
  rowActions?: (row: T) => ReactNode;
  /** ترقيم من الخادم. قوائم صغيرة بلا ترقيم: hidePagination. */
  page?: number;
  pageSize?: number;
  total?: number;
  hidePagination?: boolean;
  pageSizeOptions?: readonly number[];
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  sort?: { id: string; order: SortOrder };
  onSortChange?: (sort: { id: string; order: SortOrder }) => void;
  search?: { value: string; onChange: (value: string) => void; placeholder: string };
  /** عنصر إضافي بجانب البحث (زر إنشاء مثلاً). */
  toolbar?: ReactNode;
}

const SEARCH_DEBOUNCE_MS = 300;

function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const [text, setText] = useState(value);
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => latest.current(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, value]);

  return (
    <div className="relative w-full sm:max-w-xs">
      <Search
        className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted"
        aria-hidden="true"
      />
      <Input
        type="search"
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => setText(event.target.value)}
        className="ps-9"
      />
    </div>
  );
}

/**
 * جدول بيانات: ترتيب وبحث وترقيم من الخادم، وحالات التحميل والفراغ والخطأ. على الهاتف يتحول كل
 * صف إلى بطاقة (CSS فقط، DOM واحد)، فلا تمرير أفقي على 360px. أزرار وحقول أصلية للوحة المفاتيح.
 */
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  isLoading = false,
  errorMessage,
  onRetry,
  empty,
  rowActions,
  page = 1,
  pageSize = 25,
  total = rows?.length ?? 0,
  hidePagination = false,
  pageSizeOptions = [10, 25, 50],
  onPageChange,
  onPageSizeChange,
  sort,
  onSortChange,
  search,
  toolbar,
}: DataTableProps<T>) {
  const sortId = useId();
  const sortable = columns.filter((column) => column.sortable);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const searching = (search?.value.trim() ?? '') !== '';

  function toggleSort(id: string) {
    if (!onSortChange) return;
    onSortChange({ id, order: sort?.id === id && sort.order === 'asc' ? 'desc' : 'asc' });
  }

  const showTable = !errorMessage && rows !== undefined && rows.length > 0;

  return (
    <section className="flex flex-col gap-3">
      {(search || toolbar || (sortable.length > 0 && onSortChange)) && (
        <div className="flex flex-wrap items-center gap-2">
          {search && <SearchBox {...search} />}
          {sortable.length > 0 && onSortChange && sort && (
            <div className="flex items-center gap-2 md:hidden">
              <label htmlFor={sortId} className="text-sm text-muted">
                {t('common.table.sortBy')}
              </label>
              <select
                id={sortId}
                value={`${sort.id}:${sort.order}`}
                onChange={(event) => {
                  const [id, order] = event.target.value.split(':');
                  if (id && (order === 'asc' || order === 'desc')) onSortChange({ id, order });
                }}
                className="h-10 rounded-control border border-border bg-card px-2 text-sm text-text"
              >
                {sortable.flatMap((column) =>
                  (['asc', 'desc'] as const).map((order) => (
                    <option key={`${column.id}:${order}`} value={`${column.id}:${order}`}>
                      {column.header} (
                      {t(order === 'asc' ? 'common.table.ascending' : 'common.table.descending')})
                    </option>
                  )),
                )}
              </select>
            </div>
          )}
          {toolbar && <div className="ms-auto flex items-center gap-2">{toolbar}</div>}
        </div>
      )}

      <div className="rounded-card border border-border bg-card">
        {errorMessage ? (
          <ErrorState message={errorMessage} {...(onRetry ? { onRetry } : {})} />
        ) : rows === undefined || (isLoading && rows.length === 0) ? (
          <div role="status" aria-label={t('common.loading')} className="flex flex-col gap-2 p-4">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          searching ? (
            <EmptyState
              title={t('common.table.noResults')}
              description={t('common.table.noResultsHint')}
              icon={Search}
            />
          ) : (
            <EmptyState
              title={empty.title}
              {...(empty.description ? { description: empty.description } : {})}
              {...(empty.action ? { action: empty.action } : {})}
            />
          )
        ) : (
          <table
            aria-busy={isLoading || undefined}
            className={cn('block w-full text-sm md:table', isLoading && 'opacity-60')}
          >
            <caption className="sr-only">{caption}</caption>
            <thead className="sr-only md:not-sr-only md:table-header-group">
              <tr className="md:table-row">
                {columns.map((column) => (
                  <th
                    key={column.id}
                    scope="col"
                    aria-sort={
                      column.sortable && sort?.id === column.id
                        ? sort.order === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : undefined
                    }
                    className="border-b border-border px-4 py-3 text-start font-medium text-muted"
                  >
                    {column.sortable && onSortChange ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(column.id)}
                        className="font-medium hover:text-text"
                      >
                        {column.header}
                        {sort?.id === column.id && (
                          <span aria-hidden="true">{sort.order === 'asc' ? ' ▲' : ' ▼'}</span>
                        )}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                ))}
                {rowActions && (
                  <th scope="col" className="border-b border-border px-4 py-3">
                    <span className="sr-only">{t('common.table.actions')}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {showTable &&
                rows.map((row) => (
                  <tr
                    key={rowKey(row)}
                    className="block border-b border-border p-3 last:border-b-0 md:table-row md:p-0"
                  >
                    {columns.map((column) => (
                      <td
                        key={column.id}
                        data-label={column.primary ? undefined : column.header}
                        className={cn(
                          'flex items-start justify-between gap-3 py-1 md:table-cell md:px-4 md:py-3 md:align-middle',
                          !column.primary &&
                            'before:shrink-0 before:text-xs before:text-muted before:content-[attr(data-label)] md:before:hidden',
                          column.primary && 'text-base font-semibold md:text-sm md:font-normal',
                          column.className,
                        )}
                      >
                        <span className="min-w-0 text-end md:text-start">{column.cell(row)}</span>
                      </td>
                    ))}
                    {rowActions && (
                      <td className="flex justify-end pt-2 md:table-cell md:px-4 md:py-3 md:text-end">
                        {rowActions(row)}
                      </td>
                    )}
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </div>

      {!hidePagination && !errorMessage && rows !== undefined && total > 0 && (
        <nav
          aria-label={t('common.table.pagination')}
          className="flex flex-wrap items-center justify-between gap-3 text-sm"
        >
          <p className="text-muted" aria-live="polite">
            {t('common.table.range', { from, to, total })}
          </p>
          <div className="flex items-center gap-2">
            {onPageSizeChange && (
              <label className="flex items-center gap-2 text-muted">
                {t('common.table.pageSize')}
                <select
                  value={pageSize}
                  onChange={(event) => onPageSizeChange(Number(event.target.value))}
                  className="h-9 rounded-control border border-border bg-card px-2 text-text"
                >
                  {pageSizeOptions.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => onPageChange?.(page - 1)}
            >
              <ChevronRight className="size-4" aria-hidden="true" />
              {t('common.table.previous')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={page >= pageCount}
              onClick={() => onPageChange?.(page + 1)}
            >
              {t('common.table.next')}
              <ChevronLeft className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </nav>
      )}
    </section>
  );
}
