import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon.tsx";
import styles from "./Toast.module.css";

export type ToastInput = {
  /** What just happened: "Kappabashi moved to Thu 23". */
  message: string;
  icon?: string;
  /** Usually Undo. Running it dismisses the toast. */
  action?: { label: string; onAction: () => void };
  /** Milliseconds before it goes; 6 s by default, `Infinity` to stay. Hover and focus pause it. */
  duration?: number;
};

type ToastEntry = ToastInput & { id: number };

type ToastApi = {
  show: (toast: ToastInput) => number;
  /** Shorthand for the common case: say what changed and offer Undo. */
  undoable: (message: string, onUndo: () => void) => number;
  dismiss: (id: number) => void;
};

const ToastContext = createContext<ToastApi | null>(null);
type Hosts = (change: (open: HTMLElement[]) => HTMLElement[]) => void;
const ToastHostContext = createContext<Hosts | null>(null);

/**
 * While a modal dialog is open, everything outside it is covered and can't be used. The toasts move
 * into it, so that Undo can be reached.
 */
export function useToastHost(dialog: RefObject<HTMLElement | null>, open: boolean) {
  const setHosts = useContext(ToastHostContext);
  useEffect(() => {
    const element = dialog.current;
    if (!open || !element || !setHosts) return;
    setHosts((hosts) => [...hosts, element]);
    return () => setHosts((hosts) => hosts.filter((host) => host !== element));
  }, [dialog, open, setHosts]);
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error("useToast() needs a <ToastProvider> above it");
  return api;
}

/** Holds the toasts: bottom of the screen on the phone (above the tab bar), bottom-left on the desktop. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const nextId = useRef(1);
  const [hosts, setHosts] = useState<HTMLElement[]>([]);
  const host = hosts.at(-1);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const show = useCallback((toast: ToastInput) => {
    const id = nextId.current++;
    setToasts((list) => [...list.slice(-2), { ...toast, id }]);
    return id;
  }, []);
  const api = useMemo<ToastApi>(
    () => ({
      show,
      dismiss,
      undoable: (message, onUndo) =>
        show({ message, icon: "check", action: { label: "Undo", onAction: onUndo } }),
    }),
    [show, dismiss],
  );

  const region = (
    <section className={styles.region} aria-label="Notifications" aria-live="polite">
      {toasts.map((toast) => (
        <ToastView key={toast.id} toast={toast} onDismiss={() => dismiss(toast.id)} />
      ))}
    </section>
  );

  return (
    <ToastContext.Provider value={api}>
      <ToastHostContext.Provider value={setHosts}>{children}</ToastHostContext.Provider>
      {host ? createPortal(region, host) : region}
    </ToastContext.Provider>
  );
}

function ToastView({ toast, onDismiss }: { toast: ToastEntry; onDismiss: () => void }) {
  const [paused, setPaused] = useState(false);
  const element = useRef<HTMLOutputElement>(null);
  const expire = useEffectEvent(onDismiss);
  useEffect(() => {
    if (paused || toast.duration === Infinity) return;
    const timer = setTimeout(() => expire(), toast.duration ?? 6000);
    return () => clearTimeout(timer);
  }, [paused, toast.duration]);
  // Hover and focus pause the timer, so there is time to read it and reach Undo.
  useEffect(() => {
    const node = element.current;
    if (!node) return;
    const pause = () => setPaused(true);
    const resume = () => setPaused(false);
    const events = [
      ["pointerenter", pause],
      ["pointerleave", resume],
      ["focusin", pause],
      ["focusout", resume],
    ] as const;
    for (const [name, listener] of events) node.addEventListener(name, listener);
    return () => {
      for (const [name, listener] of events) node.removeEventListener(name, listener);
    };
  }, []);

  return (
    <output ref={element} className={styles.toast}>
      <Icon name={toast.icon ?? "check"} size={20} />
      <span className={styles.message}>{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            toast.action?.onAction();
            onDismiss();
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" className={styles.close} aria-label="Dismiss" onClick={onDismiss}>
        <Icon name="close" size={18} />
      </button>
    </output>
  );
}
