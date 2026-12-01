import type { DocumentParser } from "../types";
import { DocxParser } from "./docx";
import { MarkdownParser } from "./markdown";
import { PdfParser } from "./pdf";
import { TextParser } from "./text";

const parsers: DocumentParser[] = [
  new PdfParser(),
  new DocxParser(),
  new MarkdownParser(),
  new TextParser(),
];

export function getParser(mimeType: string): DocumentParser {
  const parser = parsers.find((candidate) => candidate.supports(mimeType));
  if (!parser) throw new Error(`Unsupported document type: ${mimeType}`);
  return parser;
}
