import { expect, test } from "vite-plus/test";
import { parseMarkdown } from "./markdown.ts";

test("notes keep their headings, lists, paragraphs and links", () => {
  const blocks = parseMarkdown(
    "## Money\nSuica works on\nevery line.\n\n- **Cash** for markets\n- See https://example.com/a\n\n[Tips](https://example.com/tips)",
  );
  expect(blocks).toEqual([
    { kind: "heading", level: 2, inlines: [{ kind: "text", text: "Money" }] },
    { kind: "paragraph", inlines: [{ kind: "text", text: "Suica works on every line." }] },
    {
      kind: "list",
      items: [
        [
          { kind: "bold", text: "Cash" },
          { kind: "text", text: " for markets" },
        ],
        [
          { kind: "text", text: "See " },
          { kind: "link", text: "https://example.com/a", href: "https://example.com/a" },
        ],
      ],
    },
    { kind: "paragraph", inlines: [{ kind: "link", text: "Tips", href: "https://example.com/tips" }] },
  ]);
});

test("only http links become links, so a note can't carry a script URL", () => {
  expect(parseMarkdown("[x](javascript:alert(1))")).toEqual([
    { kind: "paragraph", inlines: [{ kind: "text", text: "[x](javascript:alert(1))" }] },
  ]);
});
