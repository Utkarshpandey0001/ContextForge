import type { DocumentParser, ParsedDocument, ParsedSection } from "../types";

export class MarkdownParser implements DocumentParser {
  supports(mimeType: string): boolean {
    return mimeType === "text/markdown";
  }

  async parse(file: ArrayBuffer): Promise<ParsedDocument> {
    const markdown = new TextDecoder("utf-8", { fatal: false }).decode(file);
    const sections: ParsedSection[] = [];
    const headingPath: string[] = [];
    let currentLines: string[] = [];
    let inFence = false;

    const flush = () => {
      const body = currentLines.join("\n").trim();
      if (body) {
        const section = headingPath.filter(Boolean).join(" > ") || undefined;
        sections.push({
          text: section ? `${headingPath.at(-1)}\n${body}` : body,
          ...(section ? { section } : {}),
        });
      }
      currentLines = [];
    };

    for (const line of markdown.split(/\r?\n/)) {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      const heading = inFence ? undefined : /^(#{1,6})\s+(.+?)\s*$/.exec(line);
      if (!heading) {
        currentLines.push(line);
        continue;
      }

      flush();
      const level = heading[1]?.length ?? 1;
      headingPath.length = level;
      headingPath[level - 1] = heading[2] ?? "";
    }
    flush();

    return { sections, metadata: { format: "markdown" } };
  }
}
