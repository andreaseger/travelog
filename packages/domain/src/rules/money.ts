// Money is an integer in the currency's minor units. Rates are units of a currency per euro.

/** Fraction digits of a currency (JPY and KRW 0, EUR 2); null for an unknown code. */
export function minorDigits(currency: string): number | null {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits!;
  } catch {
    return null;
  }
}

/**
 * An amount in another currency, in that one's minor units and not rounded; null without a rate for
 * either of them.
 */
export function convertMoney(
  amount: number,
  from: string,
  to: string,
  perEuro: (currency: string) => number | null | undefined,
): number | null {
  if (from === to) return amount;
  const rate = (currency: string) => (currency === "EUR" ? 1 : perEuro(currency));
  const fromRate = rate(from);
  const toRate = rate(to);
  const fromDigits = minorDigits(from);
  const toDigits = minorDigits(to);
  if (!fromRate || !toRate || fromDigits === null || toDigits === null) return null;
  return (amount / 10 ** fromDigits / fromRate) * toRate * 10 ** toDigits;
}

// Which currency a country uses (ISO 3166-1 alpha-2 → ISO 4217).
const COUNTRIES: Record<string, string> = {
  EUR: "AD AT AX BE BG BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA XK YT",
  USD: "AS BQ EC FM GU IO MH MP PR PW SV TC TL UM US VG VI",
  AUD: "AU CC CX HM KI NF NR TV",
  NZD: "CK NU NZ PN TK",
  XOF: "BF BJ CI GW ML NE SN TG",
  XAF: "CF CG CM GA GQ TD",
  XCD: "AG AI DM GD KN LC MS VC",
  XPF: "NC PF WF",
  GBP: "GB GG IM JE GS",
  DKK: "DK FO GL",
  NOK: "BV NO SJ",
  CHF: "CH LI",
  MAD: "EH MA",
  ILS: "IL PS",
  XCG: "CW SX",
};
const OWN =
  "AED:AE AFN:AF ALL:AL AMD:AM AOA:AO ARS:AR AWG:AW AZN:AZ BAM:BA BBD:BB BDT:BD BHD:BH BIF:BI BMD:BM BND:BN " +
  "BOB:BO BRL:BR BSD:BS BTN:BT BWP:BW BYN:BY BZD:BZ CAD:CA CDF:CD CLP:CL CNY:CN COP:CO CRC:CR CUP:CU CVE:CV " +
  "CZK:CZ DJF:DJ DOP:DO DZD:DZ EGP:EG ERN:ER ETB:ET FJD:FJ FKP:FK GEL:GE GHS:GH GIP:GI GMD:GM GNF:GN GTQ:GT " +
  "GYD:GY HKD:HK HNL:HN HTG:HT HUF:HU IDR:ID INR:IN IQD:IQ IRR:IR ISK:IS JMD:JM JOD:JO JPY:JP KES:KE KGS:KG " +
  "KHR:KH KMF:KM KPW:KP KRW:KR KWD:KW KYD:KY KZT:KZ LAK:LA LBP:LB LKR:LK LRD:LR LSL:LS LYD:LY MDL:MD MGA:MG " +
  "MKD:MK MMK:MM MNT:MN MOP:MO MRU:MR MUR:MU MVR:MV MWK:MW MXN:MX MYR:MY MZN:MZ NAD:NA NGN:NG NIO:NI NPR:NP " +
  "OMR:OM PAB:PA PEN:PE PGK:PG PHP:PH PKR:PK PLN:PL PYG:PY QAR:QA RON:RO RSD:RS RUB:RU RWF:RW SAR:SA SBD:SB " +
  "SCR:SC SDG:SD SEK:SE SGD:SG SHP:SH SLE:SL SOS:SO SRD:SR SSP:SS STN:ST SYP:SY SZL:SZ THB:TH TJS:TJ TMT:TM " +
  "TND:TN TOP:TO TRY:TR TTD:TT TWD:TW TZS:TZ UAH:UA UGX:UG UYU:UY UZS:UZ VES:VE VND:VN VUV:VU WST:WS YER:YE " +
  "ZAR:ZA ZMW:ZM ZWG:ZW";
const currencies = new Map<string, string>([
  ...Object.entries(COUNTRIES).flatMap(([currency, list]) =>
    list.split(" ").map((country): [string, string] => [country, currency]),
  ),
  ...OWN.split(" ").map((pair): [string, string] => {
    const [currency = "", country = ""] = pair.split(":");
    return [country, currency];
  }),
]);

/** Every currency some country pays with (ISO 4217). */
export const CURRENCIES: readonly string[] = [...new Set(currencies.values())].sort();

/** What you pay with in a country, or null when that isn't known. */
export const currencyOfCountry = (countryCode: string): string | null =>
  currencies.get(countryCode.toUpperCase()) ?? null;
