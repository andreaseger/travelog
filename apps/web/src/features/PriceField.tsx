import { CURRENCIES } from "@travelog/domain/rules";
import { useId, useState, type FocusEvent } from "react";
import { separated, TextField } from "../components/index.ts";
import { useAbout } from "./price.ts";
import { formatMoney, moneyInput, parseMoney } from "./route/format.ts";
import { currencyWords } from "./settings/settingText.ts";
import styles from "./Price.module.css";

export type Price = { price: number | null; currency: string | null };

/** A price, and quietly about how much it is in the currency of the Trip's totals. */
export function PriceText({ price, currency }: { price: number; currency: string }) {
  const about = useAbout()(price, currency);
  return <>{separated([formatMoney(price, currency), about])}</>;
}

/**
 * Reads the two inputs of a PriceField from its form. A price that isn't a number gives an error to
 * show; without a price there is no currency either.
 */
export function readPrice(data: FormData, fallback: string): Price | { error: string } {
  const value = (name: string) => {
    const v = data.get(name);
    return typeof v === "string" ? v.trim() : "";
  };
  return parsePrice(value("price"), value("currency"), fallback);
}

export function parsePrice(text: string, code: string, fallback: string): Price | { error: string } {
  if (!text.trim()) return { price: null, currency: null };
  const currency = code.trim().toUpperCase() || fallback;
  if (!/^[A-Z]{3}$/.test(currency))
    return { error: "The currency must be a code of three letters, like EUR." };
  const price = parseMoney(text, currency);
  return price === null ? { error: "The price must be a number." } : { price, currency };
}

/**
 * The amount and the currency of a price, two fields side by side, with about how much it is in the
 * totals' currency while typing. A new price starts in `newCurrency`; one there already keeps its own.
 */
export function PriceField({
  price,
  currency,
  newCurrency,
  onCommit,
}: Price & {
  newCurrency: string;
  /** Called when a field is left or Enter is pressed, for fields that save by themselves. */
  onCommit?: (price: Price) => void;
}) {
  const listId = useId();
  const about = useAbout();
  const own = price === null ? newCurrency : (currency ?? newCurrency);
  const saved = `${price} ${own}`;
  const start = { saved, text: moneyInput(price, own), code: own };
  const [state, setDraft] = useState(start);
  // A value saved meanwhile replaces what was typed.
  const draft = state.saved === saved ? state : start;
  if (draft !== state) setDraft(draft);
  const { text, code } = draft;
  const [checked, setChecked] = useState(false);
  const typed = parsePrice(text, code, own);
  const error = "error" in typed ? typed.error : undefined;
  const commit = () => {
    setChecked(true);
    if ("error" in typed || !onCommit) return;
    if (typed.price !== price || (typed.price !== null && typed.currency !== currency)) onCommit(typed);
  };
  const keys = onCommit && {
    // Going on to the other of the two is not done yet.
    onBlur: ({ currentTarget, relatedTarget }: FocusEvent<HTMLInputElement>) => {
      const other = relatedTarget instanceof HTMLInputElement ? relatedTarget.name : "";
      const isPair = other !== currentTarget.name && ["price", "currency"].includes(other);
      if (!isPair) commit();
    },
    onKeyDown: (event: { key: string }) => event.key === "Enter" && commit(),
  };
  return (
    <>
      <TextField
        label="Price"
        name="price"
        inputMode="decimal"
        autoComplete="off"
        mono
        value={text}
        hint={error ? undefined : ("price" in typed && about(typed.price, typed.currency)) || undefined}
        error={checked ? error : undefined}
        onChange={(event) => setDraft({ ...draft, text: event.target.value })}
        {...keys}
      />
      <TextField
        label="Currency"
        name="currency"
        className={styles.currency}
        mono
        maxLength={3}
        autoComplete="off"
        autoCapitalize="characters"
        list={listId}
        value={code}
        onChange={(event) => setDraft({ ...draft, code: event.target.value })}
        {...keys}
      />
      <datalist id={listId}>
        {CURRENCIES.map((c) => (
          <option key={c} value={c}>
            {currencyWords(c)}
          </option>
        ))}
      </datalist>
    </>
  );
}
