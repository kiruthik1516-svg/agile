import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { z } from 'zod';
import {
  AiReviewDraftSchema,
  PlanningDraftSchema,
  ProjectDraftSchema,
  StoryDraftSchema,
  type AiReviewDraft,
  type Breakdown,
  type GenerationInput,
  type PlanningDraft,
  type Story,
  type StoryDraft,
} from './types.js';
import { breakdownPrompt, planningPrompt, regeneratePrompt, reviewPrompt } from './prompts.js';

export interface LlmClient {
  plan(input: GenerationInput): Promise<PlanningDraft>;
  expand(input: GenerationInput, plan: PlanningDraft): Promise<z.infer<typeof ProjectDraftSchema>>;
  review(breakdown: Breakdown): Promise<AiReviewDraft>;
  regenerate(input: { brief: string; breakdown: Breakdown; epic: Breakdown['epics'][number]; story: Story; siblingStoryTitles: string[]; instructions: string }): Promise<StoryDraft>;
}

export class LlmFailure extends Error {
  readonly kind: 'rate_limit' | 'timeout' | 'unavailable' | 'refusal' | 'incomplete';

  constructor(kind: 'rate_limit' | 'timeout' | 'unavailable' | 'refusal' | 'incomplete', message: string) {
    super(message);
    this.name = 'LlmFailure';
    this.kind = kind;
  }
}

export class OpenAiLlmClient implements LlmClient {
  private readonly client: OpenAI;
  private readonly model: string;

  constructor(options: { apiKey?: string; model?: string; client?: OpenAI } = {}) {
    const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
    if (!options.client && !apiKey) throw new LlmFailure('unavailable', 'OPENAI_API_KEY is not configured.');
    this.client = options.client ?? new OpenAI({ apiKey, timeout: 18_000, maxRetries: 0 });
    this.model = options.model ?? process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
  }

  async plan(input: GenerationInput): Promise<PlanningDraft> {
    return this.parse(PlanningDraftSchema, 'internship_project_plan', 'Create the project plan, assumptions, and open questions.', planningPrompt(input));
  }

  async expand(input: GenerationInput, plan: PlanningDraft): Promise<z.infer<typeof ProjectDraftSchema>> {
    return this.parse(ProjectDraftSchema, 'internship_breakdown', 'Expand the approved plan into epics, stories, criteria, and tasks.', breakdownPrompt(input, plan));
  }

  async review(breakdown: Breakdown): Promise<AiReviewDraft> {
    return this.parse(AiReviewDraftSchema, 'invest_review', 'Review the edited breakdown and return only additional INVEST findings.', reviewPrompt(breakdown));
  }

  async regenerate(input: { brief: string; breakdown: Breakdown; epic: Breakdown['epics'][number]; story: Story; siblingStoryTitles: string[]; instructions: string }): Promise<StoryDraft> {
    return this.parse(StoryDraftSchema, 'regenerated_story', 'Regenerate one story and its tasks.', regeneratePrompt(input.brief, input.breakdown, input.epic, input.story, input.siblingStoryTitles, input.instructions));
  }

  private async parse<T extends z.ZodType>(schema: T, name: string, system: string, user: string): Promise<z.output<T>> {
    try {
      const response = await this.client.responses.parse({
        model: this.model,
        max_output_tokens: 10_000,
        input: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        text: { format: zodTextFormat(schema, name) },
      });
      if (response.status !== 'completed') throw new LlmFailure('incomplete', 'The model response was incomplete.');
      if (!response.output_parsed) throw new LlmFailure('refusal', 'The model did not return a usable structured response.');
      return schema.parse(response.output_parsed);
    } catch (error) {
      if (error instanceof LlmFailure) throw error;
      if (error instanceof OpenAI.RateLimitError) throw new LlmFailure('rate_limit', 'The AI provider rate limit was reached.');
      if (error instanceof OpenAI.APIConnectionTimeoutError) throw new LlmFailure('timeout', 'The AI provider timed out.');
      if (error instanceof OpenAI.APIError) throw new LlmFailure('unavailable', 'The AI provider could not complete the request.');
      throw new LlmFailure('unavailable', 'The AI provider returned an invalid structured response.');
    }
  }
}