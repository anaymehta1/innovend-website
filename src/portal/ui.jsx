// Small shared building blocks for the admin portal, client portal and onboarding pages.
import React from 'react';
import { X, Loader2 } from 'lucide-react';

export const cx = (...parts) => parts.filter(Boolean).join(' ');

export const toDate = (v) => {
  if (!v) return null;
  if (typeof v.toDate === 'function') return v.toDate();
  if (v.seconds !== undefined) return new Date(v.seconds * 1000);
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};

export const fmtDate = (v, withTime = false) => {
  const d = toDate(v);
  if (!d) return '';
  return withTime
    ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

export const timeAgo = (v) => {
  const d = toDate(v);
  if (!d) return '';
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(d);
};

export const toInputDate = (v) => {
  const d = toDate(v);
  return d ? d.toISOString().split('T')[0] : '';
};

export const fmtPhone = (p) => {
  const d = String(p || '').replace(/\D/g, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (p || '');
};

export const friendlyError = (e) => {
  const msg = e?.message || String(e || 'Something went wrong');
  if (e?.code === 'permission-denied' || /insufficient permissions/i.test(msg)) {
    return 'Permission denied by the database rules.';
  }
  return msg.replace(/^Firebase: /, '').replace(/ \(functions\/[a-z-]+\)\.?$/, '');
};

export function Modal({ title, subtitle, onClose, children, footer, wide = false }) {
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[60] flex items-end sm:items-start justify-center sm:p-4 overflow-y-auto" role="dialog" aria-modal="true">
      <div className={cx('bg-slate-900 w-full sm:my-8 border border-blue-400/30 shadow-2xl flex flex-col max-h-[100dvh] sm:max-h-[90vh] rounded-t-2xl sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-xl')}>
        <div className="p-5 border-b border-gray-700 flex justify-between items-start gap-4 flex-shrink-0">
          <div>
            <h2 className="text-xl font-bold">{title}</h2>
            {subtitle && <p className="text-sm text-gray-400 mt-1">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white p-1" aria-label="Close"><X className="w-6 h-6" /></button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
        {footer && <div className="p-4 border-t border-gray-700 flex flex-wrap justify-end gap-3 flex-shrink-0">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, hint, required, children, className }) {
  return (
    <label className={cx('block', className)}>
      <span className="block text-sm font-medium text-gray-300 mb-1">
        {label}{required && <span className="text-red-400"> *</span>}
      </span>
      {children}
      {hint && <span className="block text-xs text-gray-500 mt-1">{hint}</span>}
    </label>
  );
}

const inputClass = 'w-full px-3 py-2.5 bg-slate-800 border border-gray-600 rounded-lg focus:border-blue-400 focus:outline-none text-white placeholder-gray-500';

export const Input = React.forwardRef(function Input(props, ref) {
  return <input ref={ref} {...props} className={cx(inputClass, props.className)} />;
});

export function Select({ children, ...props }) {
  return <select {...props} className={cx(inputClass, props.className)}>{children}</select>;
}

export function Textarea(props) {
  return <textarea rows={3} {...props} className={cx(inputClass, props.className)} />;
}

export function Button({ variant = 'primary', loading, children, className, ...props }) {
  const styles = {
    primary: 'bg-blue-500 hover:bg-blue-600 text-white',
    secondary: 'bg-slate-700 hover:bg-slate-600 text-white',
    danger: 'bg-red-500/90 hover:bg-red-600 text-white',
    ghost: 'bg-transparent hover:bg-slate-800 text-gray-300',
    success: 'bg-green-600 hover:bg-green-700 text-white',
  };
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={cx('inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed', styles[variant], className)}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}

const BADGE_COLORS = {
  green: 'bg-green-500/15 text-green-300 border-green-500/30',
  blue: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  yellow: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30',
  red: 'bg-red-500/15 text-red-300 border-red-500/30',
  gray: 'bg-slate-500/15 text-gray-300 border-slate-500/30',
  purple: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  cyan: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
};

export function Badge({ color = 'gray', children }) {
  return <span className={cx('inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap', BADGE_COLORS[color])}>{children}</span>;
}

export const STATUS_COLORS = {
  active: 'green', completed: 'green', resolved: 'green', converted: 'green', Converted: 'green',
  pending: 'yellow', new: 'yellow', sent: 'blue', opened: 'blue', verified: 'cyan', 'in-progress': 'cyan',
  contacted: 'cyan', Contacted: 'cyan', onboarding: 'blue', 'pending-install': 'purple',
  maintenance: 'yellow', inactive: 'gray', removed: 'gray', closed: 'gray', revoked: 'gray',
  disabled: 'red', locked: 'red', expired: 'red', declined: 'red', urgent: 'red',
};

export function StatusBadge({ status }) {
  if (!status) return null;
  return <Badge color={STATUS_COLORS[status] || 'gray'}>{String(status).replace(/-/g, ' ')}</Badge>;
}

export function Card({ children, className }) {
  return <div className={cx('bg-slate-800/50 border border-gray-700 rounded-xl', className)}>{children}</div>;
}

export function Empty({ icon: Icon, title, text, action }) {
  return (
    <div className="text-center py-12 px-4">
      {Icon && <Icon className="w-10 h-10 mx-auto text-gray-600 mb-3" />}
      <p className="font-semibold text-gray-300">{title}</p>
      {text && <p className="text-sm text-gray-500 mt-1">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorNote({ children }) {
  if (!children) return null;
  return <div className="p-3 bg-red-500/10 border border-red-500/40 rounded-lg text-red-300 text-sm">{children}</div>;
}

export function SuccessNote({ children }) {
  if (!children) return null;
  return <div className="p-3 bg-green-500/10 border border-green-500/40 rounded-lg text-green-300 text-sm">{children}</div>;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function exportCsv(rows, filename, columns) {
  if (!rows || rows.length === 0) {
    alert('No data to export');
    return;
  }
  const escape = (v) => {
    if (v === null || v === undefined) v = '';
    v = String(v);
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const header = columns.map((c) => c.label).join(',');
  const body = rows.map((r) => columns.map((c) => escape(c.get(r))).join(',')).join('\n');
  const blob = new Blob([`${header}\n${body}`], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${filename}-${new Date().toISOString().split('T')[0]}.csv`;
  a.click();
}

export const MACHINE_TYPES = [
  { value: 'combo', label: 'Combo (Snack + Drink)' },
  { value: 'snack', label: 'Snack' },
  { value: 'drink', label: 'Drink' },
  { value: 'coffee', label: 'Coffee Machine' },
  { value: 'healthy', label: 'Healthy Snacks' },
  { value: 'outdoor', label: 'Outdoor' },
];

export const MACHINE_STATUSES = ['pending-install', 'active', 'maintenance', 'inactive', 'removed'];

export const FACILITY_LOCATIONS = ['Front Entrance', 'Lobby', 'Cafeteria', 'Break Room', 'Waiting Area', 'Hallway', 'Reception', 'Employee Lounge'];

export const BUSINESS_TYPES = [
  { value: 'office', label: 'Office' },
  { value: 'gym', label: 'Gym / fitness' },
  { value: 'salon', label: 'Salon / spa' },
  { value: 'laundromat', label: 'Laundromat' },
  { value: 'apartment', label: 'Apartment / HOA' },
  { value: 'school', label: 'School' },
  { value: 'medical', label: 'Medical' },
  { value: 'auto', label: 'Auto shop / dealership' },
  { value: 'retail', label: 'Retail' },
  { value: 'warehouse', label: 'Warehouse / industrial' },
  { value: 'other', label: 'Other' },
];

// One password rule for every set/reset flow (the server checks the same thing).
export const passwordRules = (pw = '') => [
  { ok: pw.length >= 10, label: 'At least 10 characters' },
  { ok: /[A-Za-z]/.test(pw), label: 'A letter' },
  { ok: /\d/.test(pw), label: 'A number' },
  { ok: /[^A-Za-z0-9]/.test(pw), label: 'A special character (! @ # $ ...)' },
];
export const isStrongPassword = (pw) => passwordRules(pw).every((r) => r.ok);
export const PASSWORD_RULE_TEXT = 'Use at least 10 characters with a letter, a number and a special character (like ! @ # $).';

export function PasswordChecklist({ password }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-xs" data-testid="password-checklist">
      {passwordRules(password).map((c) => <span key={c.label} className={c.ok ? 'text-green-400' : 'text-gray-500'}>{c.ok ? '✓' : '○'} {c.label}</span>)}
    </div>
  );
}

// Machine IDs: "VM" + 3 digits (VM101). Grows to 4 or 5 digits only after VM999.
export const MACHINE_ID_RE = /^VM\d{3,5}$/;
export const nextMachineId = (ids = []) => {
  const nums = ids.map((id) => /^VM(\d{3,5})$/.exec(id || '')).filter(Boolean).map((m) => Number(m[1]));
  const n = Math.max(100, ...nums) + 1;
  return `VM${String(n).padStart(3, '0')}`;
};
// "VM123 (Entrance)" everywhere a machine is named.
export const machineLabel = (m) => (m ? `${m.machineId || m.id}${m.facilityLocation ? ` (${m.facilityLocation})` : ''}` : '');
