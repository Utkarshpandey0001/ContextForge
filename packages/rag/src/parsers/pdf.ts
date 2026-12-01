import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { EmptyDocumentError } from "../normalization";
import type { DocumentParser, ParsedDocument } from "../types";

function textItemValue(item: unknown): string {
  if (typeof item !== "object" || item === null || !("str" in item)) return "";
  const value = typeof item.str === "string" ? item.str : "";
  return "hasEOL" in item && item.hasEOL ? `${value}\n` : value;
}

export class PdfParser implements DocumentParser {
  supports(mimeType: string): boolean {
    return mimeType === "application/pdf";
  }

  async parse(file: ArrayBuffer): Promise<ParsedDocument> {
    const loadingTask = getDocument({
      data: new Uint8Array(file),
      useSystemFonts: true,
    });
    const pdf = await loadingTask.promise;
    const sections = [];

    try {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        const text = content.items.map(textItemValue).join(" ");
        sections.push({ text, pageNumber, metadata: { page: pageNumber } });
        page.cleanup();
      }
    } finally {
      await pdf.destroy();
    }

    const meaningfulCharacters = sections
      .map((section) => section.text)
      .join("")
      .match(/[\p{L}\p{N}]/gu)?.length ?? 0;
    if (meaningfulCharacters < 20) {
      throw new EmptyDocumentError(
        "PDF has no meaningful extractable text; scanned PDFs require OCR, which is not supported yet",
      );
    }

    return { sections, metadata: { format: "pdf", pageCount: pdf.numPages } };
  }
}
