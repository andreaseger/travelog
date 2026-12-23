import { Link, type LinkProps } from "@tanstack/react-router";
import { Icon } from "./Icon.tsx";
import styles from "./ActionRow.module.css";

/** On the phone, one of a few things to do or places to go: an icon, a word and what it means. */
export function ActionRow({
  icon,
  label,
  text,
  chevron,
  disabled,
  ...does
}: {
  icon: string;
  label: string;
  /** What it means or holds, below. */
  text?: string;
  /** It goes on to something else. */
  chevron?: boolean;
  disabled?: boolean;
} & (
  | { onClick: () => void }
  | { link: LinkProps }
  /** Another app or page. */
  | { opens: { href: string; target?: string; rel?: string } }
)) {
  const content = (
    <>
      <Icon name={icon} size={22} />
      <span className={styles.words}>
        {label}
        {text && <small className={styles.text}>{text}</small>}
      </span>
      {chevron && <Icon name="chevron_right" size={22} className={styles.chevron} />}
    </>
  );
  if ("opens" in does)
    return (
      <a {...does.opens} className={styles.action}>
        {content}
      </a>
    );
  return "link" in does ? (
    <Link {...does.link} className={styles.action}>
      {content}
    </Link>
  ) : (
    <button type="button" className={styles.action} disabled={disabled} onClick={does.onClick}>
      {content}
    </button>
  );
}
