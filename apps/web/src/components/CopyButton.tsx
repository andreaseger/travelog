import { copyText } from "../lib/clipboard.ts";
import { IconButton } from "./Button.tsx";
import { useToast } from "./Toast.tsx";

/** Copies a value and says so. `what` names it: "booking reference". */
export function CopyButton({ what, value }: { what: string; value: string }) {
  const toast = useToast();
  const copy = async () =>
    toast.show({
      message: (await copyText(value))
        ? `${what[0]!.toUpperCase()}${what.slice(1)} copied`
        : `Couldn't copy: select the ${what} and copy it by hand`,
    });
  return <IconButton icon="content_copy" label={`Copy the ${what}`} onClick={() => void copy()} />;
}
