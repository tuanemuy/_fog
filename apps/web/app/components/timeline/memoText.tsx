import { type ReactNode, useMemo } from "react";

/**
 * The light Markdown a memo body is *read* with.
 *
 * A memo is unstructured plain text — the domain stores exactly what was
 * typed and interprets nothing — so this is a rendering, and it is applied
 * nowhere near storage. It covers what the design shows and no more:
 * paragraphs, dash lists, bold, links, fenced code blocks and inline code.
 *
 * **Nothing is ever handed to `dangerouslySetInnerHTML`.** The output is
 * React nodes, so a body containing markup is text, not markup.
 */

type Inline = Readonly<
  | { kind: "text"; id: string; text: string }
  | { kind: "bold"; id: string; text: string }
  | { kind: "code"; id: string; text: string }
  | { kind: "link"; id: string; text: string; href: string }
>;

type Block = Readonly<
  | { kind: "paragraph"; id: string; spans: readonly Inline[] }
  | { kind: "code"; id: string; text: string }
  | {
      kind: "list";
      id: string;
      items: readonly Readonly<{ id: string; spans: readonly Inline[] }>[];
    }
>;

// `` `code` ``, `**bold**`, `[label](href)`, and a bare http(s) URL. Other
// schemes are left as text: a link is only worth making when following it
// is safe.
const INLINE =
  /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"']+)/g;

const LIST_ITEM = /^\s*[-*]\s+(.*)$/;

const FENCE = /^\s*```/;

function parseInline(text: string, prefix: string): Inline[] {
  const spans: Inline[] = [];
  let cursor = 0;
  let index = 0;
  INLINE.lastIndex = 0;

  for (
    let match = INLINE.exec(text);
    match !== null;
    match = INLINE.exec(text)
  ) {
    if (match.index > cursor) {
      spans.push({
        kind: "text",
        id: `${prefix}-t${index}`,
        text: text.slice(cursor, match.index),
      });
      index += 1;
    }
    const [whole, code, bold, label, href, bareUrl] = match;
    if (code !== undefined) {
      spans.push({ kind: "code", id: `${prefix}-c${index}`, text: code });
    } else if (bold !== undefined) {
      spans.push({ kind: "bold", id: `${prefix}-b${index}`, text: bold });
    } else if (label !== undefined && href !== undefined) {
      spans.push({
        kind: "link",
        id: `${prefix}-l${index}`,
        text: label,
        href,
      });
    } else if (bareUrl !== undefined) {
      spans.push({
        kind: "link",
        id: `${prefix}-u${index}`,
        text: bareUrl,
        href: bareUrl,
      });
    }
    index += 1;
    cursor = match.index + whole.length;
  }

  if (cursor < text.length) {
    spans.push({
      kind: "text",
      id: `${prefix}-t${index}`,
      text: text.slice(cursor),
    });
  }
  return spans;
}

type Segment = Readonly<{ fenced: boolean; text: string }>;

// Fences are found before anything else splits the body, so a blank line
// inside a fence never starts a new block and the fenced text reaches the
// caller untouched.
function splitFences(body: string): Segment[] {
  const segments: Segment[] = [];
  let lines: string[] = [];
  let fenced = false;

  for (const line of body.split("\n")) {
    if (FENCE.test(line)) {
      segments.push({ fenced, text: lines.join("\n") });
      lines = [];
      fenced = !fenced;
      continue;
    }
    lines.push(line);
  }
  // An unclosed fence runs to the end of the body, the way CommonMark
  // reads it — otherwise a half-typed block would flash its backticks.
  segments.push({ fenced, text: lines.join("\n") });
  return segments;
}

export function parseMemoBody(body: string): Block[] {
  const blocks: Block[] = [];

  for (const segment of splitFences(body)) {
    if (segment.fenced) {
      if (segment.text.trim().length === 0) continue;
      blocks.push({
        kind: "code",
        id: `b${blocks.length}`,
        text: segment.text,
      });
      continue;
    }

    for (const chunk of segment.text.split(/\n{2,}/)) {
      const lines = chunk.split("\n").filter((line) => line.trim().length > 0);
      if (lines.length === 0) continue;
      const id = `b${blocks.length}`;

      const items = lines.map((line) => LIST_ITEM.exec(line));
      if (items.every((item) => item !== null)) {
        blocks.push({
          kind: "list",
          id,
          items: items.map((item, itemIndex) => ({
            id: `${id}-i${itemIndex}`,
            spans: parseInline(item?.[1] ?? "", `${id}-i${itemIndex}`),
          })),
        });
        continue;
      }

      blocks.push({
        kind: "paragraph",
        id,
        spans: parseInline(lines.join("\n"), id),
      });
    }
  }

  return blocks;
}

const LINK =
  "text-primary-dark underline transition-colors hover:text-primary-darker focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus focus-visible:rounded-sm";

const CODE = "rounded-sm bg-neutral-100 px-xs font-mono text-sm";

function renderSpans(spans: readonly Inline[]): ReactNode[] {
  return spans.map((span) => {
    switch (span.kind) {
      case "bold":
        return (
          <strong key={span.id} className="font-semibold">
            {span.text}
          </strong>
        );
      case "code":
        return (
          <code key={span.id} className={CODE}>
            {span.text}
          </code>
        );
      case "link":
        return (
          <a
            key={span.id}
            href={span.href}
            target="_blank"
            rel="noreferrer noopener"
            className={LINK}
          >
            {span.text}
          </a>
        );
      default:
        return <span key={span.id}>{span.text}</span>;
    }
  });
}

/**
 * Renders a memo body.
 *
 * Paragraphs keep their single newlines (`whitespace-pre-wrap`): a memo is
 * typed as it is meant to be read, and collapsing its line breaks would
 * rewrite it.
 *
 * The parse is memoized because it runs a regular expression over the
 * whole body, and a timeline that has scrolled a long way holds hundreds
 * of these while the composer above it re-renders on every keystroke.
 */
export function MemoBodyText({ body }: { body: string }) {
  const blocks = useMemo(() => parseMemoBody(body), [body]);
  return (
    <>
      {blocks.map((block) => {
        switch (block.kind) {
          case "list":
            return (
              <ul key={block.id} className="mt-sm list-none first:mt-0">
                {block.items.map((item) => (
                  <li
                    key={item.id}
                    className="relative pl-lg text-base leading-normal before:absolute before:left-0 before:text-neutral-400 before:content-['–']"
                  >
                    {renderSpans(item.spans)}
                  </li>
                ))}
              </ul>
            );
          case "code":
            return (
              <pre
                key={block.id}
                className="mt-md overflow-x-auto rounded-md bg-neutral-100 p-md first:mt-0"
              >
                <code className="font-mono text-sm leading-normal">
                  {block.text}
                </code>
              </pre>
            );
          default:
            return (
              <p
                key={block.id}
                className="mt-md whitespace-pre-wrap wrap-break-word text-base leading-normal first:mt-0"
              >
                {renderSpans(block.spans)}
              </p>
            );
        }
      })}
    </>
  );
}
