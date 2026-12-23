import { useEffect, useRef, type CSSProperties } from "react";
import { IconButton } from "../../components/index.ts";
import { driverEms, driverLine } from "./plan.ts";
import styles from "./day.module.css";

export type DriverPlace = {
  name: string;
  localName?: string | null;
  /** BCP 47 tag of the local script: "ja", "ko", "zh-Hans". */
  lang?: string | null;
  address?: string | null;
};

/**
 * Show driver: the whole screen, the place's name in local script as large as it goes,
 * the address and a polite line for the driver; the English name stays small at the bottom.
 */
export function ShowDriver({ place, onClose }: { place: DriverPlace | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (place && !dialog.open) dialog.showModal();
    if (!place && dialog.open) dialog.close();
  }, [place]);
  const lang = place?.lang ?? undefined;
  const line = driverLine(lang);
  return (
    <dialog
      ref={ref}
      className={styles.driver}
      aria-label={place ? `Show driver: ${place.name}` : "Show driver"}
      onCancel={(event) => {
        event.preventDefault();
        // React passes it on to the sheet this was opened from, which would close too.
        event.stopPropagation();
        onClose();
      }}
    >
      {place && (
        <div className={styles.driverBody}>
          <div className={styles.driverClose}>
            <IconButton icon="close" label="Close" tooltip={false} onClick={onClose} />
          </div>
          <p
            className={styles.driverName}
            style={{ "--ems": driverEms(place.localName ?? place.name) } as CSSProperties}
            lang={place.localName ? lang : "en"}
          >
            {place.localName ?? place.name}
          </p>
          {place.address && (
            <p className={styles.driverAddress} lang={lang}>
              {place.address}
            </p>
          )}
          <p className={styles.driverLine} lang={line.lang}>
            {line.text}
          </p>
          <p className={styles.driverEnglish} lang="en">
            {place.name}
          </p>
        </div>
      )}
    </dialog>
  );
}
