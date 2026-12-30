import type { Picture } from "@travelog/domain/rules";
import { useState, type ReactNode } from "react";
import { IconButton, useToast, type MenuItem } from "../../components/index.ts";
import { usePicturesEnabled, useSetPicture, type PictureTarget } from "../../data/pictures.ts";
import { Cover, type Shown } from "./Picture.tsx";
import { PicturePicker } from "./PicturePicker.tsx";

/**
 * The picture of a Trip, a Destination, a day or an Idea: its cover, and the ways to look for one.
 * `cover` belongs in the page in any case, as it also holds the picker.
 */
export function usePicture({
  target,
  name,
  picture: given,
  searches,
  onOpen,
  size,
  rounded,
}: {
  target: PictureTarget;
  name: string;
  /** Its own or a borrowed one. */
  picture: Shown | null | undefined;
  searches: readonly string[];
  /** The picker opens: load what `searches` need. */
  onOpen?: () => void;
  size?: "low";
  rounded?: boolean;
}) {
  const picture = given ?? null;
  const own = picture && !picture.from ? picture : null;
  const enabled = usePicturesEnabled();
  const toast = useToast();
  const set = useSetPicture(target);
  const [open, setOpen] = useState(false);

  const save = (photoId: string | null) => {
    const before = own?.id ?? null;
    if (photoId === before) return setOpen(false);
    set.mutate(photoId, {
      onSuccess: () => {
        setOpen(false);
        toast.undoable(photoId ? "Picture saved" : "Picture removed", () => set.mutate(before));
      },
      onError: (error) => toast.show({ message: `The picture didn't change: ${error.message}` }),
    });
  };
  const show = () => {
    onOpen?.();
    setOpen(true);
  };
  const label = picture ? "Change the picture" : "Find a picture";
  const button = enabled && <IconButton icon="image" label={label} onClick={show} />;
  const item: MenuItem[] = enabled ? [{ id: "picture", label, icon: "image", onSelect: show }] : [];
  const picker = open && (
    <PicturePicker
      name={name}
      searches={searches}
      picture={picture}
      saving={set.isPending ? set.variables : undefined}
      onPick={(photo: Picture | null) => save(photo?.id ?? null)}
      onClose={() => setOpen(false)}
    />
  );
  const cover: ReactNode = (
    <>
      {picture && (
        <Cover picture={picture} size={size} rounded={rounded}>
          {button}
        </Cover>
      )}
      {picker}
    </>
  );
  return {
    cover,
    /** Only the picker, where the picture is shown another way. */
    picker,
    /** For where nothing shows a cover to change yet. */
    find: picture ? null : button || null,
    button: button || null,
    /** The same for a menu; empty where the server can't look for pictures. */
    item,
    open: enabled ? show : null,
  };
}
