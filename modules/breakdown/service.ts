import { BreakdownSchema, GenerationInputSchema, RegenerateStorySchema, type Breakdown, type GenerationInput, type QualityResult, type Story, type StoryDraft } from './types.js';
import type { LlmClient } from './llm.js';
import { auditBreakdown } from './quality.js';

export class BreakdownService {
  private readonly llm?: LlmClient;

  constructor(llm?: LlmClient) {
    this.llm = llm;
  }

  async generate(rawInput: unknown): Promise<{ breakdown: Breakdown; quality: QualityResult }> {
    const input = GenerationInputSchema.parse(rawInput);
    const llm = this.llm;
    if (!llm) throw new BreakdownServiceError('AI_NOT_CONFIGURED', 'OpenAI is not configured for generation.', 503);
    const plan = await llm.plan(input);
    const draft = await llm.expand(input, plan);
    const breakdown = materializeBreakdown(input, plan, draft);
    const quality = await auditBreakdown(breakdown, llm, input.includeAiReview);
    return { breakdown, quality };
  }

  async review(rawBreakdown: unknown): Promise<QualityResult> {
    const breakdown = BreakdownSchema.parse(rawBreakdown);
    return auditBreakdown(breakdown, this.llm, true);
  }

  async regenerate(rawInput: unknown): Promise<{ breakdown: Breakdown; storyId: string; quality: QualityResult }> {
    const input = RegenerateStorySchema.parse(rawInput);
    const breakdown = BreakdownSchema.parse(input.breakdown);
    const llm = this.llm;
    if (!llm) throw new BreakdownServiceError('AI_NOT_CONFIGURED', 'OpenAI is not configured for regeneration.', 503);
    let parentEpic: Breakdown['epics'][number] | undefined;
    let currentStory: Story | undefined;
    for (const epic of breakdown.epics) {
      const story = epic.stories.find((candidate) => candidate.id === input.storyId);
      if (story) { parentEpic = epic; currentStory = story; break; }
    }
    if (!parentEpic || !currentStory) throw new BreakdownServiceError('STORY_NOT_FOUND', 'The requested story was not found in this breakdown.', 404);

    const siblingStoryTitles = parentEpic.stories.filter((story) => story.id !== currentStory?.id).map((story) => story.title);
    const replacementDraft = await llm.regenerate({
      brief: input.brief,
      breakdown,
      epic: parentEpic,
      story: currentStory,
      siblingStoryTitles,
      instructions: input.instructions,
    });
    const knownStories = breakdown.epics.flatMap((epic) => epic.stories);
    const replacement = materializeStory(replacementDraft, currentStory.id, knownStories);
    const updated: Breakdown = {
      ...breakdown,
      epics: breakdown.epics.map((epic) => epic.id !== parentEpic?.id ? epic : {
        ...epic,
        stories: epic.stories.map((story) => story.id === currentStory?.id ? replacement : story),
      }),
    };
    const quality = await auditBreakdown(updated, llm, true);
    return { breakdown: updated, storyId: currentStory.id, quality };
  }
}

export class BreakdownServiceError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'BreakdownServiceError';
    this.code = code;
    this.status = status;
  }
}

function materializeBreakdown(input: GenerationInput, plan: Awaited<ReturnType<LlmClient['plan']>>, draft: Awaited<ReturnType<LlmClient['expand']>>): Breakdown {
  const storyReferences = draft.epics.flatMap((epic, epicIndex) => epic.stories.map((story, storyIndex) => ({
    id: `E${epicIndex + 1}-S${storyIndex + 1}`,
    title: story.title,
  })));
  const epics = draft.epics.map((epic, epicIndex) => ({
    id: `E${epicIndex + 1}`,
    title: epic.title,
    goal: epic.goal,
    stories: epic.stories.map((story, storyIndex) => materializeStory(story, `E${epicIndex + 1}-S${storyIndex + 1}`, storyReferences)),
  }));
  const breakdown: Breakdown = {
    projectName: draft.projectName || plan.projectName,
    durationWeeks: input.durationWeeks,
    techStack: input.techStack,
    skillLevel: input.skillLevel,
    assumptions: plan.assumptions,
    openQuestions: plan.openQuestions,
    epics,
  };
  return BreakdownSchema.parse(breakdown);
}

function materializeStory(draft: StoryDraft, storyId: string, knownStories: Array<{ id: string; title: string }>): Story {
  const idByTitle = new Map(knownStories.map((story) => [story.title.trim().toLowerCase(), story.id]));
  const dependencies = draft.dependencies
    .map((dependency) => idByTitle.get(dependency.trim().toLowerCase()))
    .filter((id): id is string => Boolean(id) && id !== storyId);
  return {
    id: storyId,
    title: draft.title,
    who: draft.who,
    what: draft.what,
    why: draft.why,
    acceptanceCriteria: draft.acceptanceCriteria.map((criterion, index) => ({ id: `${storyId}-AC${index + 1}`, ...criterion })),
    storyPoints: draft.storyPoints,
    targetWeek: draft.targetWeek,
    dependencies: [...new Set(dependencies)],
    tasks: draft.tasks.map((task, index) => ({
      id: `${storyId}-T${index + 1}`,
      title: task.title,
      description: task.description,
      estimatedHours: task.estimatedHours,
      targetWeek: task.targetWeek,
    })),
  };
}

export function parseGenerationInput(input: unknown): GenerationInput {
  return GenerationInputSchema.parse(input);
}