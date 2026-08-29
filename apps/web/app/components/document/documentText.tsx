import { MemoBodyText } from "@/components/timeline/memoText";

/**
 * The light Markdown a document body is *read* with.
 *
 * A document is structured text the domain never parses — it stores
 * exactly what was written — so this is a rendering, applied nowhere near
 * storage. It is the memo renderer plus the one thing a document has that a
 * memo does not: `##` headings, which `spec/design/pages/document.html`
 * draws and a memo has no place for. They render as `<h4>` — one step
 * under the document's own title, which `DocumentBoard`'s JSDoc explains
 * is an `<h3>` — and carry the mock's size in their classes.
 *
 * **Nothing is ever handed to `dangerouslySetInnerHTML`.** The output is
 * React nodes, so a body containing markup is text, not markup.
 */

const HEADING = /^\s*##\s+(.*)$/;

const FENCE = /^\s*```/;

export type DocumentBlock = Readonly<
  | { kind: "heading"; id: string; text: string }
  | { kind: "text"; id: string; text: string }
>;

/**
 * Splits a body into headings and the runs of text between them.
 *
 * Fences are tracked so that a `##` inside a code block stays code: the
 * memo renderer that receives each run does the same, and the two
 * disagreeing would let a fenced heading be lifted out of its block.
 */
export function splitDocumentBody(body: string): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];
  let lines: string[] = [];
  let fenced = false;

  const flush = () => {
    const text = lines.join("\n");
    lines = [];
    if (text.trim().length === 0) return;
    blocks.push({ kind: "text", id: `b${blocks.length}`, text });
  };

  for (const line of body.split("\n")) {
    if (FENCE.test(line)) {
      fenced = !fenced;
      lines.push(line);
      continue;
    }
    const heading = fenced ? null : HEADING.exec(line);
    if (heading === null) {
      lines.push(line);
      continue;
    }
    flush();
    blocks.push({
      kind: "heading",
      id: `b${blocks.length}`,
      text: heading[1] ?? "",
    });
  }
  flush();
  return blocks;
}

export function DocumentBodyText({ body }: { body: string }) {
  const blocks = splitDocumentBody(body);
  return (
    <>
      {blocks.map((block) =>
        block.kind === "heading" ? (
          <h4
            key={block.id}
            className="mt-xl mb-md text-lg font-bold leading-tight text-neutral-900 first:mt-0"
          >
            {block.text}
          </h4>
        ) : (
          <div key={block.id} className="mt-md first:mt-0">
            <MemoBodyText body={block.text} />
          </div>
        ),
      )}
    </>
  );
}
