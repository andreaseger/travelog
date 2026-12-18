// Which tabs of the app are open, through the Web Locks API: each tab holds a lock named after
// it for as long as it lives, and the browser releases it when the tab closes or crashes. See
// queryClient.ts for what it is used for (each tab's queued writes).

const PREFIX = "travelog-tab:";

const locks = (): LockManager | undefined =>
  typeof navigator !== "undefined" && "locks" in navigator ? navigator.locks : undefined;

/** Whether tabs can be told apart; without Web Locks every tab is "main", as before. */
export const tabsKnown = () => locks() !== undefined;

/** This tab's id, with its lock held until the tab goes. */
export async function claimTab(): Promise<string> {
  const manager = locks();
  if (!manager) return "main";
  const id = crypto.randomUUID();
  await new Promise<void>((granted) => {
    void manager.request(PREFIX + id, () => {
      granted();
      return new Promise<never>(() => {});
    });
  });
  return id;
}

/** Tabs watched with `whenClosed`. */
const watched = new Set<string>();
/** Closed tabs whose lock this tab holds while it runs `onClosed`: not open. */
const closing = new Set<string>();

/** The ids of the tabs open right now. */
export async function openTabs(): Promise<Set<string>> {
  const manager = locks();
  if (!manager) return new Set();
  const { held = [] } = await manager.query();
  return new Set(
    held.flatMap((lock) => {
      const id = lock.name?.startsWith(PREFIX) ? lock.name.slice(PREFIX.length) : undefined;
      return id && !closing.has(id) ? [id] : [];
    }),
  );
}

/** Calls `onClosed` once the tab `id` has closed (at once if it already has). */
export function whenClosed(id: string, onClosed: () => Promise<unknown>) {
  const manager = locks();
  if (!manager || watched.has(id)) return;
  watched.add(id);
  void manager.request(PREFIX + id, async () => {
    closing.add(id);
    try {
      await onClosed();
    } finally {
      closing.delete(id);
      watched.delete(id);
    }
  });
}

/** Runs `task` while no other tab runs one under the same name. */
export function exclusively<T>(name: string, task: () => Promise<T>): Promise<T> {
  const manager = locks();
  return manager ? manager.request(name, task) : task();
}
