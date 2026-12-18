import {
  useId,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Icon } from "./Icon.tsx";
import styles from "./Button.module.css";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

type CommonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "disabled"> & {
  ref?: Ref<HTMLButtonElement>;
  /** Says why the button can't be used. Shown next to it; the button stays focusable so it can be read. */
  disabledReason?: string;
  disabled?: boolean;
  busy?: boolean;
};

export type ButtonProps = CommonProps & {
  variant?: ButtonVariant;
  /** `large` is the 48 px phone primary; the default is 44 px. */
  size?: "default" | "large";
  icon?: string;
  fullWidth?: boolean;
  children: ReactNode;
};

/** Primary (sign blue, one per view), secondary (ink outline), quiet (blue text) or danger (red outline). */
export function Button({
  variant = "secondary",
  size = "default",
  icon,
  fullWidth,
  busy,
  disabled,
  disabledReason,
  className,
  children,
  onClick,
  type = "button",
  ...rest
}: ButtonProps) {
  const reasonId = useId();
  const inactive = disabled || !!disabledReason || busy;
  const classes = [styles.button, styles[variant], size === "large" && styles.large, fullWidth && styles.full]
    .filter(Boolean)
    .join(" ");
  const button = (
    <button
      {...rest}
      type={type}
      className={className ? `${classes} ${className}` : classes}
      aria-disabled={inactive || undefined}
      aria-busy={busy || undefined}
      aria-describedby={disabledReason ? reasonId : rest["aria-describedby"]}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (inactive) return event.preventDefault();
        onClick?.(event);
      }}
    >
      {busy ? (
        <Icon name="progress_activity" size={20} className={styles.spinner} />
      ) : (
        icon && <Icon name={icon} size={20} />
      )}
      <span>{children}</span>
    </button>
  );
  if (!disabledReason) return button;
  return (
    <span className={fullWidth ? `${styles.withReason} ${styles.full}` : styles.withReason}>
      {button}
      <span id={reasonId} className={styles.reason}>
        {disabledReason}
      </span>
    </span>
  );
}

export type LinkButtonProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  variant?: ButtonVariant;
  size?: "default" | "large";
  icon?: string;
  fullWidth?: boolean;
  children: ReactNode;
};

/** A link that looks like a Button, for actions that open another app or page: Navigate, Open in Google Maps. */
export function LinkButton({
  variant = "secondary",
  size = "default",
  icon,
  fullWidth,
  className,
  children,
  ...rest
}: LinkButtonProps) {
  const classes = [styles.button, styles[variant], size === "large" && styles.large, fullWidth && styles.full]
    .filter(Boolean)
    .join(" ");
  return (
    <a {...rest} className={className ? `${classes} ${className}` : classes}>
      {icon && <Icon name={icon} size={20} />}
      <span>{children}</span>
    </a>
  );
}

export type IconButtonProps = CommonProps & {
  icon: string;
  /** Required: an icon button has no visible text. Also shown as a tooltip on hover and focus. */
  label: string;
  filled?: boolean;
  /** Pressed state for toggles such as the map layers switch. */
  pressed?: boolean;
  tooltip?: boolean;
  /** A count in the corner, such as open Inbox items; hidden at 0. */
  badge?: number;
};

/** A 44 px square ink-outlined button with one icon. */
export function IconButton({
  icon,
  label,
  filled,
  pressed,
  tooltip = true,
  badge,
  busy,
  disabled,
  disabledReason,
  className,
  onClick,
  type = "button",
  ...rest
}: IconButtonProps) {
  const counted = badge ? `${label}, ${badge} new` : label;
  const inactive = disabled || !!disabledReason || busy;
  const classes = [styles.iconButton, tooltip && styles.hasTip].filter(Boolean).join(" ");
  return (
    <button
      {...rest}
      type={type}
      className={className ? `${classes} ${className}` : classes}
      aria-label={disabledReason ? `${counted} (${disabledReason})` : counted}
      aria-pressed={pressed}
      aria-disabled={inactive || undefined}
      onClick={(event) => {
        if (inactive) return event.preventDefault();
        onClick?.(event);
      }}
    >
      <Icon
        name={busy ? "progress_activity" : icon}
        filled={filled || pressed}
        size={20}
        className={busy ? styles.spinner : undefined}
      />
      {!!badge && (
        <span className={styles.badge} aria-hidden="true">
          {badge}
        </span>
      )}
      {tooltip && (
        <span className={styles.tip} aria-hidden="true">
          {disabledReason ? `${label}: ${disabledReason}` : label}
        </span>
      )}
    </button>
  );
}
