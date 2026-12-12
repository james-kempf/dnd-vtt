// Small presentational primitives shared across pages. Styling lives in index.css classes.
import type { ReactNode } from 'react';
import { X } from 'lucide-react';

export function Panel({ children, className = '', as: Tag = 'div' }: { children: ReactNode; className?: string; as?: 'div' | 'section' | 'article' }) {
  return <Tag className={`panel ${className}`}>{children}</Tag>;
}

export function PageHeader({ title, kicker, actions }: { title: string; kicker?: string; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line-soft pb-4 mb-6 enter">
      <div>
        {kicker && <p className="label mb-1">{kicker}</p>}
        <h1 className="text-2xl md:text-3xl text-parch font-semibold">{title}</h1>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5 min-w-0">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="panel p-8 text-center flex flex-col items-center gap-3 enter">
      <div className="text-gold-deep">{icon}</div>
      <h3 className="text-lg text-parch">{title}</h3>
      {children && <div className="text-sm text-muted max-w-md">{children}</div>}
    </div>
  );
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className={`panel w-full ${wide ? 'max-w-3xl' : 'max-w-md'} max-h-[88vh] overflow-auto shadow-2xl enter`} onMouseDown={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-line-soft">
          <h2 className="text-lg text-parch">{title}</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function NumberStepper({ value, onChange, min = 0, max = 999, label, size = 'md' }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string; size?: 'sm' | 'md' }) {
  const clamp = (n: number) => Math.max(min, Math.min(max, n));
  const h = size === 'sm' ? 'h-7 w-7' : 'h-9 w-9';
  return (
    <div className="inline-flex items-center gap-1" role="group" aria-label={label}>
      <button className={`btn btn-sm ${h} !p-0`} onClick={() => onChange(clamp(value - 1))} aria-label={`Decrease ${label}`}>−</button>
      <input
        className={`input text-center stat-num ${size === 'sm' ? 'w-14' : 'w-16'}`}
        type="number" value={value} aria-label={label}
        onChange={e => onChange(clamp(Number(e.target.value) || 0))}
      />
      <button className={`btn btn-sm ${h} !p-0`} onClick={() => onChange(clamp(value + 1))} aria-label={`Increase ${label}`}>+</button>
    </div>
  );
}

export function modStr(n: number) {
  return n >= 0 ? `+${n}` : `${n}`;
}

export function Chip({ children, tone }: { children: ReactNode; tone?: 'gold' | 'ally' | 'enemy' | 'muted' }) {
  const color = tone === 'gold' ? 'text-gold border-gold-deep' : tone === 'ally' ? 'text-ally border-[#2e5a44]' : tone === 'enemy' ? 'text-enemy border-[#5a2c28]' : 'text-muted';
  return <span className={`chip ${color}`}>{children}</span>;
}

export function RollButton({ onRoll, label, className = '' }: { onRoll: () => void; label: string; className?: string }) {
  return (
    <button className={`btn btn-sm btn-ghost ${className}`} onClick={onRoll} aria-label={`Roll ${label}`} title={`Roll ${label}`}>
      <span className="text-gold">d20</span>
    </button>
  );
}
