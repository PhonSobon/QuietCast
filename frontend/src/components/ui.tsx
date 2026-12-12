"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { XIcon } from "./icons";

export function Toggle({
  checked,
  onChange,
  label,
  icon,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  icon?: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-start justify-between gap-3 ${disabled ? "opacity-50" : "cursor-pointer"}`}>
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-sm text-gray-100">
          {icon}
          {label}
        </span>
        {hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition ${checked ? "bg-brand" : "bg-white/15"}`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${checked ? "left-4.5" : "left-0.5"}`}
        />
      </button>
    </label>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  disabled,
  label,
}: {
  value: T;
  options: { value: T; label: ReactNode; disabled?: boolean; title?: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          data-active={o.value === value}
          disabled={disabled || o.disabled}
          title={o.title}
          onClick={() => onChange(o.value)}
          className="disabled:opacity-40"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Compact one-line setting: label on the left, control on the right. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="shrink-0 text-sm text-gray-300">{label}</span>
      <div className="w-full max-w-[200px]">{children}</div>
    </div>
  );
}

/** A titled group of settings, separated from the previous one by a line. */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="space-y-3 border-t border-line pt-4 first:border-t-0 first:pt-0">
      {title && <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">{title}</h3>}
      {children}
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  tabs,
  onChange,
}: {
  value: T;
  tabs: { id: T; label: string; badge?: boolean }[];
  onChange: (id: T) => void;
}) {
  return (
    <div role="tablist" className="flex gap-1 border-b border-line px-2">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          type="button"
          aria-selected={t.id === value}
          onClick={() => onChange(t.id)}
          className={`relative -mb-px flex-1 border-b-2 px-2 py-3 text-sm font-medium transition ${
            t.id === value ? "border-brand text-white" : "border-transparent text-muted hover:text-gray-200"
          }`}
        >
          {t.label}
          {t.badge && <span className="absolute right-1 top-2.5 h-1.5 w-1.5 rounded-full bg-emerald-400" />}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
    </div>
  );
}

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 animate-spin rounded-full border-2 border-white/25 border-t-white ${className}`}
    />
  );
}

export function Alert({
  tone = "error",
  children,
  onClose,
}: {
  tone?: "error" | "success" | "warning" | "info";
  children: ReactNode;
  onClose?: () => void;
}) {
  const styles = {
    error: "border-red-500/30 bg-red-500/10 text-red-200",
    success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
    warning: "border-amber-500/30 bg-amber-500/10 text-amber-200",
    info: "border-line bg-white/[0.04] text-gray-300",
  }[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex items-start gap-3 rounded-xl border px-3.5 py-2.5 text-sm ${styles}`}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {onClose && (
        <button type="button" onClick={onClose} className="-mr-1 shrink-0 opacity-70 hover:opacity-100" aria-label="Close">
          <XIcon className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/** Centered dialog; closes on Escape or a click outside. */
export function Modal({
  onClose,
  children,
  className = "max-w-4xl",
  label,
}: {
  onClose: () => void;
  children: ReactNode;
  className?: string;
  label: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/75 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <div ref={panel} tabIndex={-1} className={`card animate-pop w-full overflow-hidden outline-none ${className}`}>
        {children}
      </div>
    </div>
  );
}

/** Text box that turns comma / Enter separated words into removable chips. */
export function TagInput({
  value,
  onChange,
  placeholder,
  suggestions = [],
  removeLabel,
  disabled,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  placeholder: string;
  suggestions?: string[];
  removeLabel: (tag: string) => string;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const next = [...value];
    for (const part of raw.split(",")) {
      const t = part.trim().toLowerCase().slice(0, 30);
      if (t && !next.includes(t)) next.push(t);
    }
    onChange(next.slice(0, 20));
    setDraft("");
  };
  const unused = suggestions.filter((s) => !value.includes(s)).slice(0, 8);
  return (
    <div className="space-y-2">
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2 py-1.5 focus-within:border-white/30">
        {value.map((t) => (
          <span key={t} className="chip bg-white/10 py-1">
            #{t}
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(value.filter((x) => x !== t))}
              className="text-gray-400 hover:text-white"
              aria-label={removeLabel(t)}
            >
              <XIcon className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          className="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-gray-500"
          value={draft}
          disabled={disabled}
          placeholder={value.length ? "" : placeholder}
          onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && draft.trim()) {
              e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && !draft && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => draft.trim() && add(draft)}
        />
      </div>
      {unused.length > 0 && !disabled && (
        <div className="flex flex-wrap gap-1.5">
          {unused.map((s) => (
            <button key={s} type="button" className="chip hover:bg-white/15 hover:text-white" onClick={() => add(s)}>
              + #{s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Folder picker: pick an existing folder or type a new name. */
export function FolderInput({
  value,
  onChange,
  folders,
  placeholder,
  id,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  folders: string[];
  placeholder: string;
  id?: string;
  disabled?: boolean;
}) {
  const listId = `${id ?? "folder"}-list`;
  return (
    <>
      <input
        id={id}
        className="select"
        list={listId}
        value={value}
        maxLength={60}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      <datalist id={listId}>
        {folders.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
    </>
  );
}
