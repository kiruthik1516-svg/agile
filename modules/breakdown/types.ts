import { z } from 'zod';

const cleanText = z.string().trim().min(1);

export const GenerationInputSchema = z.object({
  brief: z.string().trim().min(20).max(20_000),
  durationWeeks: z.number().int().min(1).max(12).default(4),
  techStack: z.array(cleanText).max(20).default([]),
  skillLevel: z.enum(['beginner', 'intermediate']).default('beginner'),
  milestones: z.array(cleanText).max(20).default([]),
  includeAiReview: z.boolean().default(true),
});

export const AcceptanceCriterionDraftSchema = z.object({
  given: cleanText,
  when: cleanText,
  then: cleanText,
});

export const TaskDraftSchema = z.object({
  title: cleanText,
  description: cleanText,
  estimatedHours: z.number().min(0.5).max(40),
  targetWeek: z.number().int().min(1).max(12),
});

export const StoryDraftSchema = z.object({
  title: cleanText,
  who: cleanText,
  what: cleanText,
  why: cleanText,
  acceptanceCriteria: z.array(AcceptanceCriterionDraftSchema).min(2).max(8),
  storyPoints: z.number().int().min(1).max(13),
  targetWeek: z.number().int().min(1).max(12),
  dependencies: z.array(cleanText),
  tasks: z.array(TaskDraftSchema).min(2).max(4),
});

export const EpicDraftSchema = z.object({
  title: cleanText,
  goal: cleanText,
  stories: z.array(StoryDraftSchema).min(2).max(4),
});

export const ProjectDraftSchema = z.object({
  projectName: cleanText,
  epics: z.array(EpicDraftSchema).min(2).max(4),
});

export const PlanningDraftSchema = z.object({
  projectName: cleanText,
  assumptions: z.array(cleanText),
  openQuestions: z.array(cleanText),
  epics: z.array(z.object({
    title: cleanText,
    goal: cleanText,
    storyTitles: z.array(cleanText).min(2).max(4),
  })).min(2).max(4),
});

export const RegenerateStorySchema = z.object({
  brief: z.string().trim().min(20).max(20_000),
  breakdown: z.object({
    projectName: cleanText,
    durationWeeks: z.number().int().min(1).max(12),
    techStack: z.array(cleanText),
    skillLevel: z.enum(['beginner', 'intermediate']),
    assumptions: z.array(z.string()),
    openQuestions: z.array(z.string()),
    epics: z.array(z.object({
      id: cleanText,
      title: cleanText,
      goal: cleanText,
      stories: z.array(z.object({
        id: cleanText,
        title: cleanText,
        who: z.string(),
        what: z.string(),
        why: z.string(),
        acceptanceCriteria: z.array(z.object({ id: cleanText, given: z.string(), when: z.string(), then: z.string() })),
        storyPoints: z.number().int(),
        targetWeek: z.number().int(),
        dependencies: z.array(z.string()),
        tasks: z.array(z.object({ id: cleanText, title: z.string(), description: z.string(), estimatedHours: z.number(), targetWeek: z.number().int() })),
      })),
    })),
  }),
  storyId: cleanText,
  instructions: z.string().trim().max(2_000).default(''),
});

export const BreakdownSchema = z.object({
  projectName: z.string(),
  durationWeeks: z.number().int().min(1).max(12),
  techStack: z.array(z.string()),
  skillLevel: z.enum(['beginner', 'intermediate']),
  assumptions: z.array(z.string()),
  openQuestions: z.array(z.string()),
  epics: z.array(z.object({
    id: z.string(),
    title: z.string(),
    goal: z.string(),
    stories: z.array(z.object({
      id: z.string(),
      title: z.string(),
      who: z.string(),
      what: z.string(),
      why: z.string(),
      acceptanceCriteria: z.array(z.object({ id: z.string(), given: z.string(), when: z.string(), then: z.string() })),
      storyPoints: z.number().int(),
      targetWeek: z.number().int(),
      dependencies: z.array(z.string()),
      tasks: z.array(z.object({ id: z.string(), title: z.string(), description: z.string(), estimatedHours: z.number(), targetWeek: z.number().int() })),
    })),
  })),
});

export const QualityFlagSchema = z.object({
  storyId: z.string(),
  criterionId: z.string().nullable(),
  principle: z.enum(['Independent', 'Negotiable', 'Valuable', 'Estimable', 'Small', 'Testable']),
  severity: z.enum(['warning', 'error']),
  source: z.enum(['rule', 'ai']),
  message: z.string(),
  suggestion: z.string(),
});

export const AiReviewDraftSchema = z.object({
  flags: z.array(z.object({
    storyTitle: z.string(),
    criterionIndex: z.number().int().nullable(),
    principle: z.enum(['Independent', 'Negotiable', 'Valuable', 'Estimable', 'Small', 'Testable']),
    severity: z.enum(['warning', 'error']),
    message: cleanText,
    suggestion: cleanText,
  })),
});

export const QualityResultSchema = z.object({
  flags: z.array(QualityFlagSchema),
  aiReview: z.enum(['available', 'unavailable', 'not_requested']),
});

export type GenerationInput = z.infer<typeof GenerationInputSchema>;
export type Breakdown = z.infer<typeof BreakdownSchema>;
export type Story = Breakdown['epics'][number]['stories'][number];
export type StoryDraft = z.infer<typeof StoryDraftSchema>;
export type PlanningDraft = z.infer<typeof PlanningDraftSchema>;
export type QualityFlag = z.infer<typeof QualityFlagSchema>;
export type QualityResult = z.infer<typeof QualityResultSchema>;
export type AiReviewDraft = z.infer<typeof AiReviewDraftSchema>;