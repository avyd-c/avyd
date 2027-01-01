import {
  parseBlocks,
  parseInline,
  type InlineNode,
} from "@/features/assistant/markdown";

function Inline({ nodes }: { nodes: InlineNode[] }) {
  return (
    <>
      {nodes.map((node, index) => {
        if (node.kind === "bold") return <strong key={index}>{node.value}</strong>;
        if (node.kind === "italic") return <em key={index}>{node.value}</em>;
        return <span key={index}>{node.value}</span>;
      })}
    </>
  );
}

/**
 * The assistant's own answers, rendered: `**bold**`, `*italic*`, `- item` and
 * `* item` lists, paragraphs split on blank lines.
 *
 * The parser lives in `features/assistant/markdown.ts` (pure, spec'd); this
 * component only renders its nodes as React text, so raw HTML in an answer
 * stays inert text and an unrecognised marker stays visible exactly as the
 * model wrote it.
 */
export default function AssistantMarkdown({ text }: { text: string }) {
  const blocks = parseBlocks(text);

  if (blocks.length === 0) return null;

  return (
    <div className="text-base leading-relaxed text-stone-700 dark:text-stone-200 break-words space-y-2">
      {blocks.map((block, index) => {
        if (block.kind === "list") {
          return (
            <ul key={index} className="space-y-1 ps-5 list-disc">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Inline nodes={parseInline(item)} />
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={index} className="whitespace-pre-line">
            <Inline nodes={parseInline(block.lines.join("\n"))} />
          </p>
        );
      })}
    </div>
  );
}
