import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { PiWarningCircleDuotone, PiXBold } from "react-icons/pi";

type Tone = "good" | "warn" | "bad" | "accent";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { look?: "primary" | "danger" | "whatsapp"; block?: boolean; busy?: boolean }
export function Button({ look, block, busy, className = "", disabled, type = "button", children, ...rest }: ButtonProps) {
  return (
    <button type={type} className={`btn ${look ? `btn--${look}` : ""} ${block ? "btn--block" : ""} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? "Please wait…" : children}
    </button>
  );
}

export function IconButton({ label, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" className="btn btn--icon" aria-label={label} title={label} {...rest}>{children}</button>;
}

export const Badge = ({ tone, children }: { tone?: Tone; children: ReactNode }) => <span className={`badge ${tone ? `badge--${tone}` : ""}`}>{children}</span>;
export const Notice = ({ tone, children }: { tone?: "good" | "warn" | "bad"; children: ReactNode }) => (
  <div className={`notice ${tone ? `notice--${tone}` : ""}`} role={tone === "bad" ? "alert" : undefined}>{children}</div>
);

export function Card({ title, action, flush, children }: { title?: ReactNode; action?: ReactNode; flush?: boolean; children: ReactNode }) {
  return (
    <section className="card">
      {title !== undefined && <header className="card__head"><h2>{title}</h2>{action}</header>}
      {flush ? children : <div className="card__body">{children}</div>}
    </section>
  );
}

export const PageTitle = ({ title, children }: { title: string; children?: ReactNode }) => (
  <header className="card page__title"><h1>{title}</h1>{children && <div className="row">{children}</div>}</header>
);

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small className="hint">{hint}</small>}</label>;
}

export interface Option<T> { value: T; label: string }
export function Chips<T extends string | number>({ label, options, value, onChange, scroll }: { label: string; options: Option<T>[]; value: T | null; onChange: (value: T) => void; scroll?: boolean }) {
  return (
    <div className={`chips ${scroll ? "chips--scroll" : ""}`} role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" className="chip" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, text, children }: { icon: ReactNode; title: string; text?: string; children?: ReactNode }) {
  return <div className="empty"><span className="empty__icon" aria-hidden>{icon}</span><h2>{title}</h2>{text && <p>{text}</p>}{children}</div>;
}

export const LoadingCard = ({ lines = 4 }: { lines?: number }) => (
  <div className="card card__body stack" role="status" aria-label="Loading">{Array.from({ length: lines }, (_, index) => <div key={index} className="skeleton" style={{ width: `${92 - index * 11}%` }} />)}</div>
);

export const ErrorCard = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <div className="card" role="alert"><EmptyState icon={<PiWarningCircleDuotone />} title="That didn't work" text={message}>{onRetry && <Button onClick={onRetry}>Try again</Button>}</EmptyState></div>
);

/** A bottom sheet on phones, a centred dialog on larger screens. The native dialog traps focus and closes on Escape. */
export function Sheet({ title, onClose, footer, children }: { title: string; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === ref.current) onClose(); }}>
      <header className="sheet__head"><h2 id={titleId}>{title}</h2><IconButton label="Close" onClick={onClose}><PiXBold /></IconButton></header>
      <div className="sheet__body">{children}</div>
      {footer && <footer className="sheet__foot">{footer}</footer>}
    </dialog>
  );
}

type ShowToast = (message: string, tone?: "bad") => void;
const ToastContext = createContext<ShowToast>(() => undefined);
export const useToast = () => useContext(ToastContext);
const TOAST_MS = 3500;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string; tone?: "bad"; key: number } | null>(null);
  const show = useCallback<ShowToast>((message, tone) => setToast({ message, tone, key: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <ToastContext value={show}>
      {children}
      {/* A popover sits above open dialogs. */}
      {toast && <div key={toast.key} ref={(node) => node?.showPopover()} popover="manual" className={`toast ${toast.tone ? "toast--bad" : ""}`} style={{ border: 0 }} role="status">{toast.message}</div>}
    </ToastContext>
  );
}
