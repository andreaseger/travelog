import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { ideasQuery } from "../../data/board.ts";
import { useIsOnline } from "../../data/connectivity.ts";
import { documentsToKeep, syncKeptFiles } from "../../data/documentFiles.ts";
import { useDocumentAccess, useDocuments } from "../../data/documents.ts";
import { tripsQuery, useOverview } from "../../data/trip.ts";
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import { tripClock } from "../tripClock.ts";

/** Keeps the Documents of the next days on the phone while a Trip is open, and lets go of old ones. */
export function useKeepDocuments(tripId: string) {
  const { enabled } = useDocumentAccess();
  const wanted = useIsPhone() && enabled;
  const online = useIsOnline();
  const overview = useOverview(tripId, wanted).data;
  const documents = useDocuments(tripId);
  const ideas = useQuery({ ...ideasQuery(tripId), enabled: wanted }).data;
  const trips = useQuery({ ...tripsQuery, enabled: wanted }).data;
  const today = tripClock(overview).date;
  const list = documents.isSuccess ? documents.data.documents : undefined;
  useEffect(() => {
    if (!wanted || !online || !overview || !list || !ideas) return;
    const needed = documentsToKeep(list, overview, ideas, today);
    void syncKeptFiles(
      tripId,
      list,
      needed,
      trips?.map((t) => t.id),
    );
  }, [wanted, online, tripId, overview, list, ideas, trips, today]);
}
