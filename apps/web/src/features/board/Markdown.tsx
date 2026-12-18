import { Fragment } from "react";
import { parseMarkdown, type Inline } from "./markdown.ts";
import styles from "./Board.module.css";

function Inlines({ inlines }: { inlines: Inline[] }) {
  return inlines.map((inline, i) =>
    inline.kind === "bold" ? (
      <strong key={i}>{inline.text}</strong>
    ) : inline.kind === "link" ? (
      <a key={i} href={inline.href} target="_blank" rel="noreferrer">
        {inline.text}
      </a>
    ) : (
      <Fragment key={i}>{inline.text}</Fragment>
    ),
  );
}

/** Notes as Markdown. Headings start one level below the pane's own title. */
export function Markdown({ source }: { source: string }) {
  return (
    <div className={styles.markdown}>
      {parseMarkdown(source).map((block, i) => {
        if (block.kind === "heading") {
          const Tag = block.level === 1 ? "h3" : "h4";
          return (
            <Tag key={i}>
              <Inlines inlines={block.inlines} />
            </Tag>
          );
        }
        if (block.kind === "list")
          return (
            <ul key={i}>
              {block.items.map((item, j) => (
                <li key={j}>
                  <Inlines inlines={item} />
                </li>
              ))}
            </ul>
          );
        return (
          <p key={i}>
            <Inlines inlines={block.inlines} />
          </p>
        );
      })}
    </div>
  );
}
