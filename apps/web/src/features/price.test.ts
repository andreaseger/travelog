import { describe, expect, it } from "vite-plus/test";
import { aboutText } from "./price.ts";
import { parsePrice } from "./PriceField.tsx";

const perEuro = { JPY: 160, CHF: 0.94, KRW: 1600 };

describe("about how much a price is", () => {
  it("is in whole units from 10 on, and exact enough below", () => {
    expect(aboutText(26_400, "JPY", "EUR", perEuro)).toBe("≈\u00a0€165");
    expect(aboutText(600, "JPY", "EUR", perEuro)).toBe("≈\u00a0€3.75");
    expect(aboutText(3_200, "KRW", "JPY", perEuro)).toBe("≈\u00a0¥320");
    expect(aboutText(10_000, "EUR", "CHF", perEuro)).toBe("≈\u00a0CHF\u00a094");
  });
  it("says nothing in the same currency, without a rate, or when it rounds to nothing", () => {
    expect(aboutText(500, "EUR", "EUR", perEuro)).toBeNull();
    expect(aboutText(500, "THB", "EUR", perEuro)).toBeNull();
    expect(aboutText(1, "KRW", "EUR", perEuro)).toBeNull();
  });
});

describe("a typed price", () => {
  it("is in the currency typed, in its own minor units", () => {
    expect(parsePrice("1,280", "jpy", "EUR")).toEqual({ price: 1280, currency: "JPY" });
    expect(parsePrice("41.5", "", "EUR")).toEqual({ price: 4150, currency: "EUR" });
    expect(parsePrice(" ", "JPY", "EUR")).toEqual({ price: null, currency: null });
  });
  it("names what is wrong", () => {
    expect(parsePrice("about 5", "EUR", "EUR")).toHaveProperty("error");
    expect(parsePrice("5", "euro", "EUR")).toHaveProperty("error");
  });
});
