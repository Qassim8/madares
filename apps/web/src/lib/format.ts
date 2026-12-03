const DATE_TIME = new Intl.DateTimeFormat('ar-u-nu-latn', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const DATE = new Intl.DateTimeFormat('ar-u-nu-latn', { dateStyle: 'medium', timeZone: 'UTC' });

/** وقت كامل بالتقويم الميلادي وأرقام لاتينية، بمنطقة المتصفح. */
export function formatDateTime(iso: string): string {
  return DATE_TIME.format(new Date(iso));
}

/** تاريخ YYYY-MM-DD كما هو (بلا انزياح منطقة زمنية). */
export function formatDate(isoDate: string): string {
  return DATE.format(new Date(`${isoDate}T00:00:00Z`));
}
