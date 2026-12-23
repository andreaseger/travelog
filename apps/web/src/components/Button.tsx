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

export type ButtonVariant = "primary" | "secondary" | "text" | "danger";

type CommonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "disabled"> & {
  ref?: Ref<HTMLButtonElement>;
  /** Says why the button can't be used. Shown next to it; the button stays focusable so it can be read. */
  disabledReason?: string;
  disabled?: boolean;
  busy?: boolean;
};

export type ButtonProps = CommonProps & {
  variant?: ButtonVariant;
  /** `large` is the 48 px main button of a phone; the default is 36 px, and 44 px for fingers. */
  size?: "default" | "large";
  icon?: string;
  fullWidth?: boolean;
  children: ReactNode;
};

/**
 * Primary (ink fill, at most one per screen), secondary (panel fill), text, or danger (red fill, only in
 * the step that confirms deleting).
 */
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
      data-filled={variant === "text" ? undefined : true}
      aria-describedby={disabledReason ? reasonId : rest["aria-describedby"]}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (inactive) return event.preventDefault();
        onClick?.(event);
      }}
    >
      {busy ? (
        <Icon name="progress_activity" size={18} className={styles.spinner} />
      ) : (
        icon && <Icon name={icon} size={18} />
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
      {icon && <Icon name={icon} size={18} />}
      <span>{children}</span>
    </a>
  );
}

export type IconButtonProps = CommonProps & {
  icon: string;
  /** Required: an icon button has no visible text. Also shown as a tooltip on hover and focus. */
  label: string;
  /** Pressed state for toggles such as the filter of a list. */
  pressed?: boolean;
  tooltip?: boolean;
  /** 20 px; 22 for the main ones, such as the + beside a heading. */
  size?: number;
};

/** An icon that does something: nothing but the icon until you point at it. */
export function IconButton({
  icon,
  label,
  pressed,
  tooltip = true,
  size = 20,
  busy,
  disabled,
  disabledReason,
  className,
  onClick,
  type = "button",
  ...rest
}: IconButtonProps) {
  const name = disabledReason ? `${label} (${disabledReason})` : label;
  const inactive = disabled || !!disabledReason || busy;
  return (
    <button
      {...rest}
      type={type}
      className={className ? `${styles.iconButton} ${className}` : styles.iconButton}
      aria-label={name}
      data-tip={tooltip ? name : undefined}
      aria-pressed={pressed}
      aria-disabled={inactive || undefined}
      onClick={(event) => {
        if (inactive) return event.preventDefault();
        onClick?.(event);
      }}
    >
      <Icon
        name={busy ? "progress_activity" : icon}
        size={size}
        className={busy ? styles.spinner : undefined}
      />
    </button>
  );
}
