import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Button, IconButton } from "./Button.tsx";
import { Icon } from "./Icon.tsx";
import styles from "./Menu.module.css";

export type MenuItem = {
  id: string;
  label: string;
  icon?: string;
  /** A keyboard shortcut hint shown on the right, e.g. "M". */
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Draws a hairline above this item. */
  separated?: boolean;
  onSelect: () => void;
};

export type MenuProps = {
  /** Names the trigger for screen readers and the tooltip: "Actions for Kappabashi". */
  label: string;
  icon?: string;
  /** Shown on the trigger, which is then a button with words instead of an icon button. */
  text?: string;
  items: MenuItem[];
  align?: "start" | "end";
};

/** A list of choices from a button: the row "…" menu and others. Arrow keys move, Esc closes. */
export function Menu({ label, icon = "more_horiz", text, items, align = "end" }: MenuProps) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const first = list.current?.querySelector<HTMLButtonElement>("[role=menuitem]:not([aria-disabled])");
    first?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const entries = [
      ...(list.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not([aria-disabled])") ?? []),
    ];
    const index = entries.indexOf(document.activeElement as HTMLButtonElement);
    const focus = (i: number) => entries[(i + entries.length) % entries.length]?.focus();
    if (event.key === "ArrowDown") focus(index + 1);
    else if (event.key === "ArrowUp") focus(index - 1);
    else if (event.key === "Home") focus(0);
    else if (event.key === "End") focus(entries.length - 1);
    else if (event.key === "Escape") close();
    else if (event.key === "Tab") setOpen(false);
    else {
      const match = items.find(
        (item) => !item.disabled && item.shortcut?.toLowerCase() === event.key.toLowerCase(),
      );
      if (!match) return;
      close();
      match.onSelect();
    }
    if (event.key !== "Tab") event.preventDefault();
  };

  const triggerProps = {
    ref: trigger,
    "aria-haspopup": "menu",
    "aria-expanded": open,
    "aria-controls": open ? menuId : undefined,
    onClick: () => setOpen((value) => !value),
  } as const;

  return (
    <div ref={wrapper} className={styles.wrapper}>
      {text === undefined ? (
        <IconButton {...triggerProps} icon={icon} label={label} tooltip={!open} />
      ) : (
        <Button {...triggerProps} icon={icon} aria-label={label}>
          {text}
        </Button>
      )}
      {open && (
        <div
          ref={list}
          id={menuId}
          role="menu"
          tabIndex={-1}
          aria-label={label}
          className={`${styles.menu} ${align === "start" ? styles.start : ""}`}
          onKeyDown={onKeyDown}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-disabled={item.disabled || undefined}
              className={[styles.item, item.danger && styles.danger, item.separated && styles.separated]
                .filter(Boolean)
                .join(" ")}
              onClick={() => {
                if (item.disabled) return;
                close();
                item.onSelect();
              }}
            >
              {item.icon ? <Icon name={item.icon} size={20} /> : <span className={styles.noIcon} />}
              <span className={styles.label}>{item.label}</span>
              {item.shortcut && <kbd className={styles.shortcut}>{item.shortcut}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
