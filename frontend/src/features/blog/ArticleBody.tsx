import type { ReactNode } from "react";
import { parseInline, type Block, type Inline } from "./markdown";

/**
 * Renders the safe markdown subset of `markdown.ts` as semantic HTML.
 *
 * Server Component only: the parser already guaranteed that links are
 * internal/https and images are our own blog media, and raw HTML arrived
 * as plain text nodes — React escapes text, so nothing here needs (or
 * gets) `dangerouslySetInnerHTML`. Wide blocks (code, tables) scroll
 * inside a labelled region instead of stretching the reading column at
 * the 300px floor.
 */

const LINK_CLASS =
  "text-ember-700 dark:text-ember-200 underline underline-offset-4 decoration-ember-300 dark:decoration-ember-500/50 hover:text-ember-600 dark:hover:text-ember-100 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-sm break-words";

export function InlineContent({ inline }: { inline: Inline[] }): ReactNode {
  return inline.map((node, index) => {
    const key = `${node.type}-${index}`;
    switch (node.type) {
      case "bold":
        return (
          <strong
            key={key}
            className="font-bold text-stone-900 dark:text-white"
          >
            <InlineContent inline={node.children} />
          </strong>
        );
      case "italic":
        return (
          <em key={key}>
            <InlineContent inline={node.children} />
          </em>
        );
      case "code":
        return (
          <code
            key={key}
            className="rounded-lg bg-stone-100 dark:bg-white/10 px-1.5 py-0.5 text-sm text-ember-700 dark:text-ember-200 break-words"
          >
            {node.value}
          </code>
        );
      case "link":
        return node.href.startsWith("https://") ? (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            className={LINK_CLASS}
          >
            {node.text}
          </a>
        ) : (
          <a key={key} href={node.href} className={LINK_CLASS}>
            {node.text}
          </a>
        );
      case "image":
        return (
          // Plain <img>: inline images carry no known dimensions, so
          // next/image (which needs width/height) does not apply here.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={key}
            src={node.src}
            alt={node.alt}
            loading="lazy"
            className="block w-full h-auto rounded-2xl my-4"
          />
        );
      default:
        return <span key={key}>{node.value}</span>;
    }
  });
}

const HEADING_CLASSES: Record<number, string> = {
  2: "text-3xl leading-relaxed",
  3: "text-xl leading-relaxed",
  4: "text-lg leading-relaxed",
  5: "text-base leading-relaxed",
  6: "text-base leading-relaxed",
};

function HeadingBlock({
  block,
}: {
  block: Extract<Block, { type: "heading" }>;
}) {
  // A `#` in the body would become a second <h1> next to the article title;
  // demote it one level and keep the original hierarchy below that.
  const level = block.level === 1 ? 2 : block.level;
  const className = `scroll-mt-24 font-bold text-stone-900 dark:text-white ${HEADING_CLASSES[level]}`;
  // Heading text is inline source — rendered through the same inline
  // renderer paragraphs use.
  const content = <InlineContent inline={parseInline(block.text)} />;
  const { id } = block;
  switch (level) {
    case 2:
      return (
        <h2 id={id} className={className}>
          {content}
        </h2>
      );
    case 3:
      return (
        <h3 id={id} className={className}>
          {content}
        </h3>
      );
    case 4:
      return (
        <h4 id={id} className={className}>
          {content}
        </h4>
      );
    case 5:
      return (
        <h5 id={id} className={className}>
          {content}
        </h5>
      );
    default:
      return (
        <h6 id={id} className={className}>
          {content}
        </h6>
      );
  }
}

export default function ArticleBody({ blocks }: { blocks: Block[] }) {
  return (
    <div className="space-y-6 min-w-0">
      {blocks.map((block, index) => {
        const key = `${block.type}-${index}`;
        switch (block.type) {
          case "heading":
            return <HeadingBlock key={key} block={block} />;
          case "paragraph":
            return (
              <p
                key={key}
                className="text-stone-700 dark:text-stone-300 text-base leading-8 min-w-0 break-words"
              >
                <InlineContent inline={block.inline} />
              </p>
            );
          case "list":
            return block.ordered ? (
              <ol
                key={key}
                className="list-decimal ps-6 space-y-2 text-stone-700 dark:text-stone-300 leading-relaxed min-w-0"
              >
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex} className="min-w-0 break-words">
                    <InlineContent inline={item} />
                  </li>
                ))}
              </ol>
            ) : (
              <ul
                key={key}
                className="list-disc ps-6 space-y-2 text-stone-700 dark:text-stone-300 leading-relaxed min-w-0"
              >
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex} className="min-w-0 break-words">
                    <InlineContent inline={item} />
                  </li>
                ))}
              </ul>
            );
          case "blockquote":
            return (
              <blockquote
                key={key}
                className="border-s-4 border-ember-200 dark:border-ember-500/50 bg-ember-50 dark:bg-white/5 rounded-2xl ps-5 pe-4 py-3 text-stone-700 dark:text-stone-200 leading-relaxed min-w-0 break-words"
              >
                <InlineContent inline={block.inline} />
              </blockquote>
            );
          case "code":
            return (
              <div
                key={key}
                role="region"
                aria-label="بلوک کد"
                className="overflow-x-auto rounded-2xl border border-stone-200 dark:border-white/10 bg-stone-100 dark:bg-night-900 shadow-sm"
              >
                <pre
                  dir="ltr"
                  className="text-left p-4 text-sm leading-relaxed text-stone-800 dark:text-stone-100"
                >
                  <code>{block.text}</code>
                </pre>
              </div>
            );
          case "hr":
            return (
              <hr key={key} className="border-stone-200 dark:border-white/10" />
            );
          case "table":
            return (
              <div
                key={key}
                role="region"
                aria-label="جدول"
                tabIndex={0}
                className="overflow-x-auto rounded-2xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500"
              >
                <table className="w-full text-sm text-right">
                  <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                    {block.head.map((headRow, rowIndex) => (
                      <tr key={rowIndex}>
                        {headRow.map((cell, cellIndex) => (
                          <th
                            key={cellIndex}
                            scope="col"
                            className="px-4 py-3 font-semibold whitespace-nowrap"
                          >
                            <InlineContent inline={parseInline(cell)} />
                          </th>
                        ))}
                      </tr>
                    ))}
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIndex) => (
                      <tr
                        key={rowIndex}
                        className="border-b border-stone-100 dark:border-white/5 last:border-b-0"
                      >
                        {row.map((cell, cellIndex) => (
                          <td
                            key={cellIndex}
                            className="px-4 py-3 text-stone-700 dark:text-stone-300 align-top min-w-0 break-words"
                          >
                            <InlineContent inline={parseInline(cell)} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}
