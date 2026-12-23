import styles from "./Logo.module.css";

/**
 * The luggage tag in one colour: an ink tile with the tag in ground, so it follows light and dark.
 * The shape is that of assets/logo/logo-mono.svg. The browser tab and the home screen icon are
 * files of their own and keep their colours.
 */
export function Logo({
  size,
  label,
}: {
  size: number;
  /** Left out where the name stands beside it. */ label?: string;
}) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={styles.logo}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <g transform="translate(50 50) scale(0.8998) translate(-53.962 -53.341)">
        <path d="M14 12 C 22 30, 34 30, 42 34" className={styles.string} />
        <g transform="translate(58 56) rotate(-38)">
          <path d="M-20 -24 L-8 -36 H8 L20 -24 V36 H-20 Z" className={styles.tag} />
          <circle cx="0" cy="-23" r="5.5" />
          {/* A little past the tag, or its edge shows as a hairline. */}
          <rect x="-21" y="-6" width="42" height="13" />
          <rect x="-11" y="15" width="22" height="5" />
          <rect x="-11" y="24" width="14" height="5" />
        </g>
      </g>
    </svg>
  );
}
