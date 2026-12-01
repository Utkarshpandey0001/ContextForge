export interface ParsedSection {
  text: string;
  pageNumber?: number;
  section?: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface ParsedDocument {
  sections: ParsedSection[];
  metadata: Record<string, string | number | boolean>;
}

export interface DocumentParser {
  supports(mimeType: string): boolean;
  parse(file: ArrayBuffer): Promise<ParsedDocument>;
}
