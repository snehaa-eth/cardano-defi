"use client";

import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import s from "./Select.module.css";

export interface SelectOption {
  value: string;
  label: string;
  /** A second, quieter line: a role, an address, a count. */
  sub?: string;
  /** One or two characters in the square mark; defaults to the label's first letter. */
  mark?: string;
  /** Drawn dashed: an option that leads somewhere else (a pasted address) rather than a contact. */
  owed?: boolean;
  /** Shown but not pickable. */
  disabled?: boolean;
  /** Anything on the right of the row: a token chip, a status. */
  end?: ReactNode;
}

interface Props {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  /** A tighter trigger for table rows. */
  compact?: boolean;
}

/**
 * The picker: a trigger showing the chosen option (mark, name, subline) and a listbox under it. Keyboard: arrows move,
 * Enter or Space picks, Escape closes, Home/End jump, typing a letter jumps to the next option starting with it.
 * Opens upward when there's no room below.
 */
export function Select({ value, options, onChange, label, placeholder = "Choose…", compact }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [up, setUp] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const r = trigger.current.getBoundingClientRect();
    const need = Math.min(options.length * 56 + 24, 420);
    setUp(window.innerHeight - r.bottom < need && r.top > need);
    list.current?.focus();
  }, [open, options.length]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    onChange(o.value);
    setOpen(false);
    trigger.current?.focus();
  };

  const onListKey = (e: React.KeyboardEvent) => {
    const last = options.length - 1;
    if (e.key === "ArrowDown") setActive((a) => Math.min(last, a + 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(last);
    else if (e.key === "Enter" || e.key === " ") pick(active);
    else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
      if (e.key === "Escape") trigger.current?.focus();
      return;
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      const k = e.key.toLowerCase();
      const order = [...options.keys()].map((n) => (active + 1 + n) % options.length);
      const hit = order.find((n) => options[n]!.label.toLowerCase().startsWith(k));
      if (hit !== undefined) setActive(hit);
    } else return;
    e.preventDefault();
  };

  return (
    <div ref={root} className={`${s.root} ${compact ? s.compact : ""}`} data-open={open || undefined}>
      <button
        ref={trigger}
        type="button"
        className={s.trigger}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${label}: ${current?.label ?? placeholder}`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show();
          }
        }}
      >
        {current ? <Row o={current} /> : <span className={s.placeholder}>{placeholder}</span>}
        <span className={s.chevron} aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 12 12">
            <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>

      {open && (
        <ul
          ref={list}
          id={id}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={`${id}-${active}`}
          className={`${s.list} ${up ? s.up : ""}`}
          onKeyDown={onListKey}
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-${i}`}
              data-i={i}
              role="option"
              aria-selected={o.value === value}
              aria-disabled={o.disabled || undefined}
              className={s.option}
              data-active={i === active || undefined}
              onPointerMove={() => setActive(i)}
              onClick={() => pick(i)}
            >
              <Row o={o} />
              <span className={s.check} aria-hidden="true">
                {o.value === value && (
                  <svg width="14" height="14" viewBox="0 0 14 14">
                    <path d="M3 7.2 5.8 10 11 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Row({ o }: { o: SelectOption }) {
  return (
    <span className={s.row}>
      <span className={`${s.mark} ${o.owed ? s.markOwed : ""}`} aria-hidden="true">
        {o.mark ?? o.label[0]}
      </span>
      <span className={s.text}>
        <span className={s.label}>{o.label}</span>
        {o.sub && <span className={s.sub}>{o.sub}</span>}
      </span>
      {o.end && <span className={s.end}>{o.end}</span>}
    </span>
  );
}
