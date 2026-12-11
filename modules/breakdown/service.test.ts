import { describe, expect, it } from 'vitest';
import { BreakdownService } from './service.js';
import { auditBreakdown, auditRules } from './quality.js';
import type { LlmClient } from './llm.js';
import type { Breakdown, GenerationInput, PlanningDraft, StoryDraft } from './types.js';

const criteria = [
  { given: 'A mentor is signed in', when: 'they create a project', then: 'the draft is available for editing' },
  { given: 'the project brief is empty', when: 'generation is requested', then: 'a validation error is returned' },
];

const goodStory = (title: string, dependency: string[] = []): StoryDraft => ({
  title,
  who: 'a mentor',
  what: 'review the proposed work',
  why: 'the intern can start with clear outcomes',
  acceptanceCriteria: structuredClone(criteria),
  storyPoints: 3,
  targetWeek: 1,
  dependencies: dependency,
  tasks: [
    { title: 'Review the brief', description: 'Confirm audience and scope.', estimatedHours: 2, targetWeek: 1 },
    { title: 'Check the outcome', description: 'Verify the agreed user result.', estimatedHours: 2, targetWeek: 1 },
  ],
});

const plan: PlanningDraft = {
  projectName: 'Media lab reservations',
  assumptions: ['The media lab maintains its available equipment list.'],
  openQuestions: ['Who approves overdue equipment returns?'],
  epics: [
    { title: 'Find available equipment', goal: 'Help students choose available equipment.', storyTitles: ['View the equipment list', 'Check availability'] },
    { title: 'Complete equipment handoff', goal: 'Make reservation pickup and return clear.', storyTitles: ['Confirm a return', 'Inspect returned equipment'] },
  ],
};

class FakeLlm implements LlmClient {
  reviewCalls = 0;
  planCalls = 0;
  expandCalls = 0;
  regenerated: StoryDraft = goodStory('As a student, I can reserve equipment');
  failReview = false;

  async plan(_input: GenerationInput): Promise<PlanningDraft> { this.planCalls += 1; return structuredClone(plan); }
  async expand(): Promise<{ projectName: string; epics: Array<{ title: string; goal: string; stories: StoryDraft[] }> }> {
    this.expandCalls += 1;
    return { projectName: plan.projectName, epics: [
      { title: 'Find available equipment', goal: 'Show equipment that can be reserved.', stories: [goodStory('As a student, I can see equipment'), goodStory('As a mentor, I can approve reservations', ['As a student, I can see equipment'])] },
      { title: 'Complete equipment handoff', goal: 'Make pickup and return clear.', stories: [goodStory('As a student, I can confirm equipment return', ['As a student, I can see equipment']), goodStory('As a lab assistant, I can inspect returned equipment')] },
    ] };
  }
  async review() {
    this.reviewCalls += 1;
    if (this.failReview) throw new Error('simulated provider outage');
    return { flags: [{ storyTitle: 'As a student, I can see equipment', criterionIndex: null, principle: 'Negotiable' as const, severity: 'warning' as const, message: 'Implementation may be over-prescribed.', suggestion: 'Keep implementation choices open.' }] };
  }
  async regenerate(): Promise<StoryDraft> { return structuredClone(this.regenerated); }
}

describe('BreakdownService', () => {
  it('uses the two planning passes and assigns all public IDs on the server', async () => {
    const llm = new FakeLlm();
    const service = new BreakdownService(llm);
    const result = await service.generate({
      brief: 'Build a university equipment reservation workflow for the campus media lab.',
      durationWeeks: 4,
      techStack: ['Next.js', 'Postgres'],
      skillLevel: 'beginner',
      includeAiReview: false,
    });

    expect(llm.planCalls).toBe(1);
    expect(llm.expandCalls).toBe(1);
    expect(llm.reviewCalls).toBe(0);
    expect(result.breakdown.epics[0].id).toBe('E1');
    expect(result.breakdown.epics[0].stories[0].id).toBe('E1-S1');
    expect(result.breakdown.epics[0].stories[0].acceptanceCriteria[0].id).toBe('E1-S1-AC1');
    expect(result.breakdown.epics[0].stories[1].dependencies).toEqual(['E1-S1']);
    expect(result.breakdown.epics[0].stories[0].tasks[0].id).toBe('E1-S1-T1');
    expect(result.breakdown.epics[1].stories[0].dependencies).toEqual(['E1-S1']);
    expect(result.breakdown.techStack).toEqual(['Next.js', 'Postgres']);
    expect(result.quality.aiReview).toBe('not_requested');
  });

  it('regenerates one story while preserving other stories and the selected story ID', async () => {
    const llm = new FakeLlm();
    const service = new BreakdownService(llm);
    const generated = await service.generate({ brief: 'Build a university equipment reservation workflow for the campus media lab.', includeAiReview: false });
    const before = structuredClone(generated.breakdown);
    llm.regenerated = goodStory('As a student, I can reserve equipment', ['As a mentor, I can approve reservations']);

    const result = await service.regenerate({
      brief: 'Build a university equipment reservation workflow for the campus media lab.',
      breakdown: before,
      storyId: 'E1-S1',
      instructions: 'Keep it within the first week.',
    });

    expect(result.storyId).toBe('E1-S1');
    expect(result.breakdown.epics[0].stories[0].id).toBe('E1-S1');
    expect(result.breakdown.epics[0].stories[0].title).toBe(llm.regenerated.title);
    expect(result.breakdown.epics[0].stories[0].dependencies).toEqual(['E1-S2']);
    expect(result.breakdown.epics[0].stories[1]).toEqual(before.epics[0].stories[1]);
    expect(result.breakdown.epics[0].stories[0].tasks[0].id).toBe('E1-S1-T1');
  });
});

describe('INVEST checks', () => {
  it('flags missing value, dependencies, oversized work, vague criteria, and timebox violations', () => {
    const breakdown: Breakdown = {
      projectName: 'Test project', durationWeeks: 4, techStack: [], skillLevel: 'beginner', assumptions: [], openQuestions: [],
      epics: [{ id: 'E1', title: 'Epic', goal: 'Goal', stories: [{
        id: 'E1-S1', title: 'As a user, I can do something', who: 'a user', what: 'do something', why: 'it is good and easy',
        acceptanceCriteria: [{ id: 'E1-S1-AC1', given: 'things are good', when: 'I use it', then: 'it works properly' }],
        storyPoints: 0, targetWeek: 5, dependencies: ['E1-S2'],
        tasks: [{ id: 'E1-S1-T1', title: 'Build it', description: 'Build the feature.', estimatedHours: 8, targetWeek: 5 }],
      }] }],
    };
    const flags = auditRules(breakdown);
    expect(flags.map((item) => item.principle)).toEqual(expect.arrayContaining(['Valuable', 'Independent', 'Estimable', 'Small', 'Testable']));
    expect(flags.some((item) => item.severity === 'error')).toBe(true);
  });

  it('keeps deterministic findings when the optional AI audit is unavailable', async () => {
    const llm = new FakeLlm();
    llm.failReview = true;
    const service = new BreakdownService(llm);
    const generated = await service.generate({ brief: 'Build a university equipment reservation workflow for the campus media lab.', includeAiReview: false });
    const result = await auditBreakdown(generated.breakdown, llm, true);
    expect(result.aiReview).toBe('unavailable');
  });

  it('runs rule-based review without OpenAI credentials', async () => {
    const llm = new FakeLlm();
    const generated = await new BreakdownService(llm).generate({ brief: 'Build a university equipment reservation workflow for the campus media lab.', includeAiReview: false });
    const result = await new BreakdownService().review(generated.breakdown);
    expect(result.aiReview).toBe('unavailable');
    expect(result.flags.length).toBeGreaterThan(0);
    expect(result.flags.every((item) => item.principle === 'Independent')).toBe(true);
  });

  it('returns a clear configuration error when generation has no AI client', async () => {
    await expect(new BreakdownService().generate({ brief: 'Build a university equipment reservation workflow for the campus media lab.' }))
      .rejects.toMatchObject({ code: 'AI_NOT_CONFIGURED', status: 503 });
  });
});