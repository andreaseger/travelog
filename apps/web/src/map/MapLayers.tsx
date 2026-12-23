import { useEffect, useId, useRef, useState } from "react";
import { IconButton } from "../components/Button.tsx";
import { LayerChoices } from "./LayerChoices.tsx";
import styles from "./MapLayers.module.css";

/** Where the lines of the layer "Public transport" are; left out while there is nothing to say. */
export type LinesState = "loading" | "failed";

const hints: Record<LinesState, string> = {
  loading: "Loading the lines…",
  failed: "Lines aren't available right now",
};

/** The first of the map's buttons: a small popover with what the map shows besides the trip. */
export function MapLayers({
  mapStyle,
  transport,
  state,
}: {
  mapStyle?: boolean;
  transport?: string;
  state?: LinesState;
}) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLFieldSetElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const inputs = popover.current?.querySelectorAll("input") ?? [];
    ([...inputs].find((input) => input.checked) ?? inputs[0])?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    // Captured: a map keeps what happens on it to itself.
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);
  return (
    // The keys and the focus of the controls in it.
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      ref={wrapper}
      className={styles.wrapper}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }}
      onBlur={(event) => {
        // Tabbing on closes it; a press on its own words moves the focus nowhere.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <IconButton
        ref={trigger}
        icon="layers"
        label="Map layers"
        tooltip={!open}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((value) => !value)}
      />
      {open && (
        <fieldset ref={popover} id={id} aria-label="Map layers" className={styles.popover}>
          <LayerChoices mapStyle={mapStyle} transport={transport}>
            {state && <output className={styles.hint}>{hints[state]}</output>}
          </LayerChoices>
        </fieldset>
      )}
    </div>
  );
}
