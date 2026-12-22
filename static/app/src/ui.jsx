import { showDate } from '@engine/coverage.js';
import { findInQuote } from '@engine/extract.js';

const PATHS = {
  covered: <path d="M4 8.4l2.7 2.7L12.2 5.4" />,
  gap: <path d="M4.6 4.6l6.8 6.8M11.4 4.6l-6.8 6.8" />,
  expired: <><circle cx="8" cy="8" r="5.2" /><path d="M8 5.1V8l2 1.5" /></>,
  conflicting: <path d="M3.4 6h8.4M9.4 3.6L11.8 6 9.4 8.4M12.6 10.4H4.2M6.6 8l-2.4 2.4 2.4 2.4" />,
  unverified: <><path d="M6 6.1a2 2 0 113 1.7c-.7.4-1 .8-1 1.5" /><path d="M8 11.6v.01" /></>,
  'none-stated': <path d="M5 8h6" />,
  back: <path d="M9.6 3.8L5.4 8l4.2 4.2" />,
  out: <path d="M6.4 3.8H3.8v8.4h8.4V9.6M9 3.6h3.4V7M12.2 3.8L7.4 8.6" />,
  chevron: <path d="M5.4 3.8L9.6 8l-4.2 4.2" />,
  add: <path d="M8 3.6v8.8M3.6 8h8.8" />,
  doc: <><path d="M4.2 2.6h4.9l2.7 2.7v8.1H4.2z" /><path d="M9 2.8v2.7h2.6M6.2 8.4h3.6M6.2 10.7h3.6" /></>,
};

export const Icon = ({ name, size = 16 }) => (
  <svg className={`icon icon-${name}`} width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>
);

export const LABEL = { covered: 'Covered', gap: 'Gap', expired: 'Expired', conflicting: 'Conflict', unverified: 'Unverified', 'none-stated': 'None stated' };
export const Status = ({ status, children }) => <span className={`status s-${status}`}><Icon name={status} size={14} />{children || LABEL[status]}</span>;

export const Button = ({ kind = 'default', icon, busy, children, ...rest }) => (
  <button type="button" className={`btn btn-${kind}`} {...rest} disabled={rest.disabled || busy} aria-busy={busy || undefined}>
    {icon && <Icon name={icon} />}{children}
  </button>
);

/** The exact words from the PDF, with the value highlighted. Set in a serif so it reads as the document, not as us. */
export function Quote({ fact }) {
  const at = findInQuote(fact.quote || '', fact);
  const q = fact.quote || '';
  return (
    <blockquote className="quote">
      {fact.cutStart && <i>… </i>}{at ? <>{q.slice(0, at[0])}<mark>{q.slice(at[0], at[1])}</mark>{q.slice(at[1])}</> : q}{fact.cutEnd && <i> …</i>}
    </blockquote>
  );
}

export const showValue = (f) => (f.value === 'open' ? 'Until terminated' : /^\d{4}-\d{2}-\d{2}$/.test(f.value || '') ? showDate(f.value) : f.value);
export const when = (iso) => (iso ? showDate(iso.slice(0, 10)) : '');
export const joined = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
