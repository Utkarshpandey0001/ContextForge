import { GoogleGenAI } from "@google/genai";
import { getConfig } from "@rag/config";

let geminiClient: GoogleGenAI | undefined;

export function getGeminiClient(): GoogleGenAI {
  geminiClient ??= new GoogleGenAI({ apiKey: getConfig().GEMINI_API_KEY });
  return geminiClient;
}
