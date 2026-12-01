import type { ParsedDocument, ParsedSection } from "./types";

export class EmptyDocumentError extends Error {
  constructor(message = "Document contains no meaningful extractable text") {
    super(message);
    this.name = "EmptyDocumentError";
  }
}

export function normalizeText(text: string): string {
  return text
    .replaceAll("\0", "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[\t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function normalizeParsedDocument(document: ParsedDocument): ParsedDocument {
  const sections: ParsedSection[] = document.sections.flatMap((section) => {
    const text = normalizeText(section.text);
    return text ? [{ ...section, text }] : [];
  });

  if (!sections.some((section) => /[\p{L}\p{N}]/u.test(section.text))) {
    throw new EmptyDocumentError();
  }

  return { ...document, sections };
}
