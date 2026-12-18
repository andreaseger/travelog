import { useState, type ReactNode } from "react";
import { Button, Dialog } from "../components/index.ts";
import { signOut, unsentWrites } from "../data/session.ts";

/**
 * Sign out (see data/signOut.ts), with a warning first when writes made on this device haven't
 * been sent yet. Render `dialog` next to the page's own button, which calls `signOut`.
 */
export function useSignOut(): { signOut: () => void; busy: boolean; dialog: ReactNode } {
  const [unsent, setUnsent] = useState(0);
  const [busy, setBusy] = useState(false);
  const go = () => {
    setUnsent(0);
    setBusy(true);
    void signOut();
  };
  const dialog = (
    <Dialog
      open={unsent > 0}
      onClose={() => setUnsent(0)}
      label="Sign out"
      title={unsent === 1 ? "A change hasn't been sent yet" : `${unsent} changes haven't been sent yet`}
      actions={
        <>
          <Button onClick={() => setUnsent(0)}>Cancel</Button>
          <Button variant="danger" icon="logout" onClick={go}>
            Sign out anyway
          </Button>
        </>
      }
    >
      <p>Sign out anyway? {unsent === 1 ? "It is" : "They are"} lost when you sign out.</p>
    </Dialog>
  );
  return {
    signOut: () => {
      const count = unsentWrites();
      if (count > 0) setUnsent(count);
      else go();
    },
    busy,
    dialog,
  };
}
