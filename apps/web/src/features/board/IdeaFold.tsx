import { useState, type ReactNode } from "react";
import { Icon, StopNumber } from "../../components/index.ts";
import styles from "./IdeaFold.module.css";

/** Names shown on a closed fold, so it says what is in it. */
const PREVIEW = 3;

/**
 * Ideas under one name, folded away: "Nara · 30 km · 3". Closed it names a few of them, and its
 * rows aren't rendered, so hundreds of Ideas cost nothing until they are looked at.
 */
export function IdeaFold({
  title,
  stop,
  meta,
  ideas,
  defaultOpen = false,
  actions,
  menu,
  children,
}: {
  title: string;
  /** The Stop whose own city it is. */
  stop?: number;
  meta?: ReactNode;
  /** What is in it; suggested ones too. */
  ideas: readonly { name: string }[];
  defaultOpen?: boolean;
  /** What to do with all of it, below the name whether open or not. */
  actions?: ReactNode;
  /** The ··· menu at the right end of the name, for what is done rarely. */
  menu?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const names = ideas.slice(0, PREVIEW).map((i) => i.name);
  const rest = ideas.length - names.length;
  const preview = names.join(", ") + (rest > 0 ? ` and ${rest} more` : "");
  return (
    <section className={styles.fold} aria-label={title} data-menu={menu ? "" : undefined}>
      <button type="button" className={styles.head} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name={open ? "expand_more" : "chevron_right"} size={20} className={styles.arrow} />
        <span className={styles.text}>
          <span className={styles.title}>
            {stop !== undefined && <StopNumber stop={stop} />}
            {title}
            <span className={styles.count}>{ideas.length}</span>
          </span>
          {meta && <span className={styles.meta}>{meta}</span>}
          {!open && preview !== title && preview && <span className={styles.preview}>{preview}</span>}
        </span>
      </button>
      {menu && <div className={styles.menu}>{menu}</div>}
      {actions && <div className={styles.actions}>{actions}</div>}
      {open && <div>{children}</div>}
    </section>
  );
}
