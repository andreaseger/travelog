import type { LatLng } from "@travelog/domain/rules";
import { onlineManager } from "@tanstack/react-query";
import { useState } from "react";
import { Sheet, useToast } from "../../components/index.ts";
import { useCreateInboxItem, useSaveIdea, type IdeaInput } from "../../data/board.ts";
import { useIdeaFromPlace, type IdeaFromPlaceInput } from "../../data/places.ts";
import { mapLinks } from "../../lib/mapApp.ts";
import { IdeaForm } from "../board/IdeaForm.tsx";

/**
 * Recording a find on the way: search it or just name it, pinned where you stand, and put it on the
 * day in the same go. Offline it goes to the Inbox with a map link, so nothing is lost and it can
 * become an Idea later.
 */
export function NewFind({
  tripId,
  destination,
  start,
  day,
  here,
  near,
  onClose,
  onAdded,
}: {
  tripId: string;
  destination: { id: string; name: string; lang: string | null } | undefined;
  /** What was typed before. */
  start: string;
  /** The day it can go on, in words. */
  day: string;
  here: LatLng | null;
  near: LatLng | null;
  onClose: () => void;
  onAdded: (idea: { id: string; name: string }, ideaOnly: boolean) => void;
}) {
  const toast = useToast();
  const [pin, setPin] = useState(here);
  const saveIdea = useSaveIdea(tripId);
  const fromPlace = useIdeaFromPlace(tripId);
  const inbox = useCreateInboxItem(tripId);

  const save = (input: IdeaInput, ideaOnly: boolean) => {
    const id = crypto.randomUUID();
    if (!onlineManager.isOnline()) {
      const at = pin && { name: input.name, ...pin };
      inbox.mutate({
        id,
        title: input.name,
        text: input.notes || null,
        url: at ? mapLinks("google").place(at).href : null,
        destinationHintId: destination?.id ?? null,
      });
      toast.show({ message: `${input.name} saved to the Inbox while offline` });
      onClose();
      return;
    }
    // Only one without a spot on the map needs a Destination to be found again.
    const kept = pin || !destination ? input : { ...input, destinationId: destination.id };
    saveIdea.mutate(
      { id, input: kept, isNew: true },
      { onSuccess: () => onAdded({ id, name: input.name }, ideaOnly) },
    );
  };
  const saveFromPlace = (input: IdeaFromPlaceInput, ideaOnly: boolean) => {
    const id = crypto.randomUUID();
    fromPlace.mutate({ ...input, id }, { onSuccess: (idea) => onAdded({ id, name: idea.name }, ideaOnly) });
  };
  const failure = fromPlace.error ?? saveIdea.error;

  return (
    <Sheet open title="New find" onClose={onClose}>
      <IdeaForm
        quick
        start={start}
        day={day}
        pin={pin}
        onClearPin={() => setPin(null)}
        busy={saveIdea.isPending || fromPlace.isPending}
        error={failure ? `The Idea wasn't added: ${failure.message}` : undefined}
        onSave={save}
        placeContext={{ near, lang: destination?.lang ?? null }}
        onSaveFromPlace={saveFromPlace}
        onPin={setPin}
        onCancel={onClose}
      />
    </Sheet>
  );
}
