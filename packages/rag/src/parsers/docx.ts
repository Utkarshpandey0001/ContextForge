import mammoth from "mammoth";
import type { DocumentParser, ParsedDocument, ParsedSection } from "../types";

function decodeHtml(text: string): string {
  return text
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'");
}

export class DocxParser implements DocumentParser {
  supports(mimeType: string): boolean {
    return mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }

  async parse(file: ArrayBuffer): Promise<ParsedDocument> {
    const result = await mammoth.convertToHtml({ arrayBuffer: file });
    const sections: ParsedSection[] = [];
    const headingPath: string[] = [];
    const blocks = result.value.matchAll(/<(h[1-6]|p|li)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi);

    for (const match of blocks) {
      const tag = match[1]?.toLowerCase();
      const text = decodeHtml(match[2] ?? "").trim();
      if (!tag || !text) continue;
      if (tag.startsWith("h")) {
        const level = Number(tag.slice(1));
        headingPath.length = level;
        headingPath[level - 1] = text;
        continue;
      }
      const section = headingPath.filter(Boolean).join(" > ");
      sections.push({
        text: headingPath.at(-1) ? `${headingPath.at(-1)}\n${text}` : text,
        ...(section ? { section } : {}),
      });
    }

    return {
      sections,
      metadata: { format: "docx", parserWarnings: result.messages.length },
    };
  }
}
