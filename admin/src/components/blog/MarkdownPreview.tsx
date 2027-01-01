import type { ReactNode } from "react";
import {
  parsePreviewBlocks,
  type PreviewBlock,
  type PreviewInline,
} from "@/libs/blog-markdown";

/**
 * Safe preview of the editor's markdown body. Blocks come from
 * `parsePreviewBlocks` (raw HTML stays text, only sanitised links/images
 * become elements), so this component never touches `dangerouslySetInnerHTML`.
 */

export function blogAssetPreviewSrc(assetId: string): string {
  return `/api/admin/blog/assets/${assetId}/preview`;
}

function renderInline(inline: PreviewInline[], keyPrefix: string): ReactNode[] {
  return inline.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case "text":
        return <span key={key}>{node.text}</span>;
      case "bold":
        return (
          <strong key={key} className="font-bold">
            {renderInline(node.children, key)}
          </strong>
        );
      case "italic":
        return <em key={key}>{renderInline(node.children, key)}</em>;
      case "code":
        return (
          <code
            key={key}
            dir="ltr"
            className="rounded bg-stone-100 dark:bg-white/10 px-1 py-0.5 text-xs text-stone-800 dark:text-stone-100"
          >
            {node.text}
          </code>
        );
      case "link": {
        const external = node.href.startsWith("https://");
        return (
          <a
            key={key}
            href={node.href}
            {...(external
              ? { target: "_blank", rel: "noreferrer" }
              : {})}
            className="text-ember-600 dark:text-ember-100 underline break-words"
          >
            {renderInline(node.children, key)}
          </a>
        );
      }
      case "image":
        return (
          <img
            key={key}
            src={blogAssetPreviewSrc(node.assetId)}
            alt={node.alt}
            loading="lazy"
            className="my-2 w-full rounded-xl border border-stone-200 dark:border-white/10 object-cover"
          />
        );
    }
  });
}

function renderBlock(block: PreviewBlock, index: number): ReactNode {
  const key = `block-${index}`;
  switch (block.type) {
    case "heading": {
      // Level 1 must not become a second document-outline <h1> inside the
      // admin page, so it renders as a styled heading div instead.
      if (block.level === 1) {
        return (
          <div
            key={key}
            role="heading"
            aria-level={1}
            className="text-xl font-bold text-stone-900 dark:text-stone-100"
          >
            {renderInline(block.inline, key)}
          </div>
        );
      }
      if (block.level === 2) {
        return (
          <h2
            key={key}
            className="text-lg font-bold text-stone-900 dark:text-stone-100"
          >
            {renderInline(block.inline, key)}
          </h2>
        );
      }
      if (block.level === 3) {
        return (
          <h3
            key={key}
            className="text-base font-semibold text-stone-900 dark:text-stone-100"
          >
            {renderInline(block.inline, key)}
          </h3>
        );
      }
      const className =
        "text-sm font-semibold text-stone-900 dark:text-stone-100";
      if (block.level === 4) {
        return (
          <h4 key={key} className={className}>
            {renderInline(block.inline, key)}
          </h4>
        );
      }
      if (block.level === 5) {
        return (
          <h5 key={key} className={className}>
            {renderInline(block.inline, key)}
          </h5>
        );
      }
      return (
        <h6 key={key} className={className}>
          {renderInline(block.inline, key)}
        </h6>
      );
    }
    case "paragraph":
      return (
        <p
          key={key}
          className="text-sm leading-7 text-stone-700 dark:text-stone-200"
        >
          {renderInline(block.inline, key)}
        </p>
      );
    case "list": {
      const items = block.items.map((item, itemIndex) => (
        <li
          key={`${key}-item-${itemIndex}`}
          className="text-sm leading-7 text-stone-700 dark:text-stone-200"
        >
          {renderInline(item.inline, `${key}-item-${itemIndex}`)}
        </li>
      ));
      return block.ordered ? (
        <ol key={key} className="list-decimal ps-5 space-y-1">
          {items}
        </ol>
      ) : (
        <ul key={key} className="list-disc ps-5 space-y-1">
          {items}
        </ul>
      );
    }
    case "blockquote":
      return (
        <blockquote
          key={key}
          className="border-s-2 border-ember-500 ps-3 text-sm leading-7 text-stone-600 dark:text-stone-300"
        >
          {renderInline(block.inline, key)}
        </blockquote>
      );
    case "code":
      return (
        <pre
          key={key}
          dir="ltr"
          className="overflow-x-auto rounded-xl bg-stone-100 dark:bg-white/10 p-3 text-xs leading-6 text-stone-800 dark:text-stone-100"
        >
          {block.text}
        </pre>
      );
    case "hr":
      return (
        <hr
          key={key}
          className="border-stone-200 dark:border-white/10"
        />
      );
  }
}

interface MarkdownPreviewProps {
  markdown: string;
}

export default function MarkdownPreview({ markdown }: MarkdownPreviewProps) {
  const blocks = parsePreviewBlocks(markdown);
  if (blocks.length === 0) {
    return (
      <p className="text-sm text-stone-500 dark:text-stone-400">
        پیش‌نمایش اینجا نمایش داده می‌شود.
      </p>
    );
  }
  return (
    <div className="space-y-3">{blocks.map(renderBlock)}</div>
  );
}
