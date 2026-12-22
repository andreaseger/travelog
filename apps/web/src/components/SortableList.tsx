import { Accessibility, PointerActivationConstraints, PointerSensor } from "@dnd-kit/dom";
import { DragDropProvider, DragOverlay } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon.tsx";
import { dropLineIndex, moveId } from "./reorder.ts";
import styles from "./SortableList.module.css";

type DragState = { id: string; from: number; to: number; via: "pointer" | "keyboard" };

export type SortableItemContext = {
  /** The drag handle button; put it at the end of the row. */
  handle: ReactNode;
  /** True while this item is the one being moved. */
  lifted: boolean;
  /** True for the copy that follows the finger or cursor. */
  overlay: boolean;
};

export type SortableListProps<T> = {
  items: readonly T[];
  getId: (item: T) => string;
  /** The item's name, for the handle's label and screen-reader announcements. */
  getLabel: (item: T) => string;
  /** Called once on drop with the new order and the moved id. The list is controlled: pass the items back reordered. */
  onReorder: (ids: string[], movedId: string) => void;
  /** Called while dragging with the order a drop would give (or null when the drag ends), to preview times. */
  onPreview?: (ids: string[] | null) => void;
  renderItem: (item: T, context: SortableItemContext) => ReactNode;
  /** Names the list: "Day Plan, Tue 21 Apr". */
  label: string;
  /** Items that stay put (they get no handle) but can still be dropped around. All can move by default. */
  canDrag?: (item: T) => boolean;
  /**
   * A pointer drop away from the list, at viewport coordinates, e.g. onto a day in a Stop's scope row.
   * Return true when it was handled; the list order then stays as it was.
   */
  onDropOutside?: (id: string, point: { x: number; y: number }) => boolean;
  /** A row lifted by pointer (a long-press on touch) and let go without moving: open its move sheet. */
  onDropInPlace?: (id: string) => void;
};

/**
 * A drag-to-reorder list. Drag by the handle, or long-press anywhere on a row on touch. The old
 * slot stays as a dashed gap and a 4 px sign-blue line shows where the row will land.
 * Keyboard: Space on a handle lifts, arrows move, Space drops, Esc cancels.
 */
export function SortableList<T>({
  items,
  getId,
  getLabel,
  onReorder,
  onPreview,
  renderItem,
  label,
  canDrag = () => true,
  onDropOutside,
  onDropInPlace,
}: SortableListProps<T>) {
  const ids = items.map(getId);
  const [drag, setDragState] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const setDrag = (next: DragState | null) => {
    dragRef.current = next;
    setDragState(next);
  };
  const [announcement, setAnnouncement] = useState("");
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const registerHandle = useCallback((id: string, element: HTMLButtonElement | null) => {
    if (element) handles.current.set(id, element);
    else handles.current.delete(id);
  }, []);
  const refocus = useRef<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const instructionsId = useId();
  const nameOf = (id: string) => {
    const item = items.find((x) => getId(x) === id);
    return item ? getLabel(item) : id;
  };
  const position = (index: number) => `position ${index + 1} of ${ids.length}`;

  const previewKey = drag ? `${drag.id}:${drag.to}` : "";
  const emitPreview = useEffectEvent(() => {
    const current = dragRef.current;
    onPreview?.(current ? moveId(ids, current.id, current.to) : null);
  });
  useEffect(() => emitPreview(), [previewKey]);
  const idsKey = ids.join("|");

  // Moving a focused button in the DOM drops focus; put it back on the moved row's handle.
  useLayoutEffect(() => {
    if (!refocus.current) return;
    handles.current.get(refocus.current)?.focus();
    refocus.current = null;
  }, [idsKey]);

  const fixed = new Set(items.filter((item) => !canDrag(item)).map(getId));

  const finish = (commit: boolean, point?: { x: number; y: number }) => {
    const state = dragRef.current;
    setDrag(null);
    if (!state) return;
    const name = nameOf(state.id);
    if (commit && point && onDropOutside && !listRef.current?.contains(pointTarget(point))) {
      if (onDropOutside(state.id, point)) {
        setAnnouncement(`${name} dropped outside the list.`);
        return;
      }
    }
    if (commit && state.via === "pointer" && state.to === state.from && onDropInPlace) {
      onDropInPlace(state.id);
      return;
    }
    if (!commit || state.to === state.from) {
      setAnnouncement(
        commit
          ? `${name} dropped, ${position(state.from)}.`
          : `Move cancelled. ${name} is back at ${position(state.from)}.`,
      );
      return;
    }
    setAnnouncement(`${name} dropped, ${position(state.to)}.`);
    refocus.current = state.via === "keyboard" ? state.id : null;
    onReorder(moveId(ids, state.id, state.to), state.id);
  };

  const onHandleKeyDown = (id: string, index: number) => (event: KeyboardEvent<HTMLButtonElement>) => {
    const state = dragRef.current;
    const lifted = state?.via === "keyboard" && state.id === id;
    if (!lifted) {
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault();
      setDrag({ id, from: index, to: index, via: "keyboard" });
      setAnnouncement(
        `${nameOf(id)} lifted, ${position(index)}. Arrow keys move it, Space drops it, Escape cancels.`,
      );
      return;
    }
    let to = state.to;
    switch (event.key) {
      case "ArrowUp":
        to = Math.max(0, to - 1);
        break;
      case "ArrowDown":
        to = Math.min(ids.length - 1, to + 1);
        break;
      case "Home":
        to = 0;
        break;
      case "End":
        to = ids.length - 1;
        break;
      case " ":
      case "Enter":
        event.preventDefault();
        finish(true);
        return;
      case "Escape":
        event.preventDefault();
        finish(false);
        return;
      default:
        return;
    }
    event.preventDefault();
    setDrag({ ...state, to });
    setAnnouncement(`${nameOf(id)}, ${position(to)}.`);
  };

  const line = drag ? dropLineIndex(drag.from, drag.to) : null;
  const active = drag ? items.find((item) => getId(item) === drag.id) : undefined;

  return (
    <DragDropProvider
      sensors={[
        PointerSensor.configure({
          // The row is an activator too, so a long-press anywhere on it lifts it on touch.
          activatorElements: (source) => [source.element, source.handle],
          preventActivation: (event, source) => {
            if (fixed.has(String(source.id))) return true;
            const target = event.target as Element;
            const onHandle = !!source.handle?.contains(target);
            if (onHandle) return false;
            if (event.pointerType !== "touch") return true;
            return !!target.closest("[data-no-drag]");
          },
          activationConstraints: (event, source) =>
            source.handle?.contains(event.target as Element)
              ? [new PointerActivationConstraints.Distance({ value: 4 })]
              : [new PointerActivationConstraints.Delay({ value: 400, tolerance: 8 })],
        }),
      ]}
      // Our own announcements and keyboard handling replace dnd-kit's.
      plugins={(defaults) => defaults.filter((plugin) => plugin !== Accessibility)}
      onDragStart={(event) => {
        const id = String(event.operation.source?.id);
        const from = ids.indexOf(id);
        if (from < 0) return;
        setDrag({ id, from, to: from, via: "pointer" });
        navigator.vibrate?.(10);
        setAnnouncement(`${nameOf(id)} lifted, ${position(from)}.`);
      }}
      onDragOver={(event) => {
        const state = dragRef.current;
        const target = event.operation.target;
        if (!state || !target) return;
        const to = ids.indexOf(String(target.id));
        if (to >= 0 && to !== state.to) setDrag({ ...state, to });
      }}
      onDragEnd={(event) => finish(!event.canceled, event.operation.position.current)}
    >
      <ul ref={listRef} className={styles.list} aria-label={label}>
        {items.map((item, index) => {
          const id = getId(item);
          const isSource = drag?.id === id;
          return (
            <SortableRow
              key={id}
              id={id}
              index={index}
              gap={isSource && drag?.via === "pointer"}
              lifted={isSource && drag?.via === "keyboard"}
              line={
                line === index
                  ? "before"
                  : line === ids.length && index === ids.length - 1
                    ? "after"
                    : undefined
              }
              handleLabel={fixed.has(id) ? null : `Move ${getLabel(item)}, ${position(index)}`}
              instructionsId={instructionsId}
              onHandleKeyDown={onHandleKeyDown(id, index)}
              onHandleBlur={() => {
                if (dragRef.current?.via === "keyboard" && dragRef.current.id === id) finish(false);
              }}
              registerHandle={registerHandle}
              render={(handle) => renderItem(item, { handle, lifted: isSource, overlay: false })}
            />
          );
        })}
      </ul>
      {/* In <body>, so the row can follow the pointer out of a scrolling or contained pane (onto the scope row). */}
      {createPortal(
        <DragOverlay dropAnimation={null}>
          {active ? (
            <div className={styles.overlay} data-sortable-overlay="">
              {renderItem(active, {
                handle: (
                  <span className={styles.handle} aria-hidden="true">
                    <Icon name="drag_indicator" size={22} />
                  </span>
                ),
                lifted: true,
                overlay: true,
              })}
            </div>
          ) : null}
        </DragOverlay>,
        document.body,
      )}
      <p id={instructionsId} hidden>
        Press Space to lift, arrow keys to move, Space to drop, Escape to cancel.
      </p>
      <div className={styles.live} aria-live="assertive" aria-atomic="true">
        {announcement}
      </div>
    </DragDropProvider>
  );
}

/** The element under a viewport point, ignoring the drag overlay that follows the pointer. */
function pointTarget(point: { x: number; y: number }): Element | null {
  const under = document
    .elementsFromPoint(point.x, point.y)
    .find((el) => !el.closest("[data-sortable-overlay]") && !el.querySelector("[data-sortable-overlay]"));
  return under ?? null;
}

function SortableRow({
  id,
  index,
  gap,
  lifted,
  line,
  handleLabel,
  instructionsId,
  onHandleKeyDown,
  onHandleBlur,
  registerHandle,
  render,
}: {
  id: string;
  index: number;
  gap: boolean;
  lifted: boolean;
  line: "before" | "after" | undefined;
  /** null for an item that stays put: no handle. */
  handleLabel: string | null;
  instructionsId: string;
  onHandleKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onHandleBlur: () => void;
  registerHandle: (id: string, element: HTMLButtonElement | null) => void;
  render: (handle: ReactNode) => ReactNode;
}) {
  // No optimistic sorting: rows stay put while dragging and the drop line shows the result.
  const { ref, handleRef } = useSortable({ id, index, plugins: [] });
  const setHandle = useCallback(
    (element: HTMLButtonElement | null) => {
      handleRef(element);
      registerHandle(id, element);
    },
    [handleRef, registerHandle, id],
  );
  const handle = handleLabel !== null && (
    <button
      ref={setHandle}
      type="button"
      className={styles.handle}
      aria-label={handleLabel}
      aria-describedby={instructionsId}
      aria-pressed={lifted}
      onKeyDown={onHandleKeyDown}
      onBlur={onHandleBlur}
    >
      <Icon name="drag_indicator" size={22} />
    </button>
  );
  return (
    <li
      ref={ref}
      className={styles.item}
      data-gap={gap || undefined}
      data-lifted={lifted || undefined}
      data-line={line}
    >
      {render(handle)}
    </li>
  );
}
