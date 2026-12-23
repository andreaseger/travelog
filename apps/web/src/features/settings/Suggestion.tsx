import { Banner, Button } from "../../components/index.ts";
import { useAnswerSuggestion } from "../../data/settings.ts";
import type { Overview } from "../../data/trip.ts";
import { suggestionText } from "./settingText.ts";
import styles from "./Settings.module.css";

/**
 * Offers local names and a currency once for a country new to the Trip. One click accepts; turned
 * down, it doesn't come back for that country.
 */
export function Suggestion({ tripId, overview }: { tripId: string; overview: Overview }) {
  const answer = useAnswerSuggestion(tripId);
  const { suggestion } = overview;
  if (!suggestion) return null;
  const reply = (accept: boolean) => answer.mutate({ countryCode: suggestion.countryCode, accept });
  return (
    <Banner
      icon={suggestion.language ? "translate" : "payments"}
      action={
        <span className={styles.answers}>
          <Button onClick={() => reply(true)}>Yes</Button>
          <Button variant="quiet" onClick={() => reply(false)}>
            No thanks
          </Button>
        </span>
      }
    >
      {suggestionText(suggestion, overview.trip.name)}
    </Banner>
  );
}
