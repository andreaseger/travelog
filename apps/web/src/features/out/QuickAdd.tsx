import type { LatLng } from "@travelog/domain/rules";
import { onlineManager } from "@tanstack/react-query";
import { useState } from "react";
import { Sheet, useToast } from "../../components/index.ts";
import { useCreateInboxItem, useSaveIdea, type IdeaInput } from "../../data/board.ts";
import { useIdeaFromPlace, type IdeaFromPlaceInput } from "../../data/places.ts";
import { mapLinks } from "../../lib/mapApp.ts";
import { IdeaForm } from "../board/IdeaForm.tsx";

/**
 * Recording a find on the way: search it or just name it, pinned where you stand. Offline it goes
 * to the Inbox with a map link, so nothing is lost and it can become an Idea later.
 */
export function QuickAdd({
  tripId,
  destination,
  here,
  near,
  onClose,
  onAdded,
}: {
  tripId: string;
  destination: { id: string; name: string; lang: string | null };
  here: LatLng | null;
  near: LatLng | null;
  onClose: () => void;
  onAdded: (ideaId: string) => void;
}) {
  const toast = useToast();
  const [pin, setPin] = useState(here);
  const saveIdea = useSaveIdea(tripId);
  const fromPlace = useIdeaFromPlace(tripId);
  const inbox = useCreateInboxItem(tripId);
  const added = (id: string, name: string) => {
    toast.show({ message: `${name} added to the Ideas`, icon: "check" });
    onAdded(id);
  };

  const save = (input: IdeaInput) => {
    const id = crypto.randomUUID();
    if (!onlineManager.isOnline()) {
      const at = pin && { name: input.name, ...pin };
      inbox.mutate({
        id,
        title: input.name,
        text: input.notes || null,
        url: at ? mapLinks("google").place(at).href : null,
        destinationHintId: destination.id,
      });
      toast.show({ message: `${input.name} saved to the Inbox while offline`, icon: "inbox" });
      onClose();
      return;
    }
    // Only one without a spot on the map needs a Destination to be found again.
    const kept = pin ? input : { ...input, destinationId: destination.id };
    saveIdea.mutate({ id, input: kept, isNew: true }, { onSuccess: () => added(id, input.name) });
  };
  const saveFromPlace = (input: IdeaFromPlaceInput) => {
    const id = crypto.randomUUID();
    fromPlace.mutate({ ...input, id }, { onSuccess: (idea) => added(id, idea.name) });
  };
  const failure = fromPlace.error ?? saveIdea.error;

  return (
    <Sheet open title="New find" onClose={onClose}>
      <IdeaForm
        quick
        pin={pin}
        onClearPin={() => setPin(null)}
        busy={saveIdea.isPending || fromPlace.isPending}
        error={failure ? `The Idea wasn't added: ${failure.message}` : undefined}
        onSave={save}
        placeContext={{ near, lang: destination.lang }}
        onSaveFromPlace={saveFromPlace}
        onPin={setPin}
        onCancel={onClose}
      />
    </Sheet>
  );
}
