import type { LlmProvider } from "../types";
import { OllamaProvider } from "./ollama";

export function createProvider(): LlmProvider {
  return new OllamaProvider();
}
