import { OpenAiLlmClient } from './llm.js';
import { BreakdownService } from './service.js';

let singleton: BreakdownService | undefined;

export function getBreakdownService(): BreakdownService {
  singleton ??= new BreakdownService(process.env.OPENAI_API_KEY ? new OpenAiLlmClient() : undefined);
  return singleton;
}