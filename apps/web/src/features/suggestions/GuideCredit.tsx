/** Where a text comes from and its licence, as CC BY-SA asks: shown wherever Wikivoyage's words are. */
export function GuideCredit({ url }: { url: string }) {
  return (
    <>
      <a href={url} target="_blank" rel="noreferrer">
        Wikivoyage
      </a>
      ,{" "}
      <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
        CC BY-SA 4.0
      </a>
    </>
  );
}
