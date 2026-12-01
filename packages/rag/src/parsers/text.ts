import type { DocumentParser, ParsedDocument } from "../types";

export class TextParser implements DocumentParser {
  supports(mimeType: string): boolean {
    return mimeType === "text/plain";
  }

  async parse(file: ArrayBuffer): Promise<ParsedDocument> {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(file);
    return {
      sections: text.split(/\n\s*\n/).map((paragraph) => ({ text: paragraph })),
      metadata: { format: "text" },
    };
  }
}
