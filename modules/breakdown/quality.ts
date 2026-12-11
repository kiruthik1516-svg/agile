import type { Breakdown, QualityFlag, QualityResult, Story } from './types.js';
import type { LlmClient } from './llm.js';
import { reviewPrompt } from './prompts.js';

const vagueWords = /\b(fast|quick|easy|intuitive|user-friendly|nice|good|seamless|robust|etc\.?|as needed|properly)\b/i;
const normalized = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');

function flag(story: Story, principle: QualityFlag['principle'], message: string, suggestion: string, criterionId: string | null = null, severity: QualityFlag['severity'] = 'warning'): QualityFlag {
  return { storyId: story.id, criterionId, principle, severity, source: 'rule', message, suggestion };
}

export function auditRules(breakdown: Breakdown): QualityFlag[] {
  const findings: QualityFlag[] = [];
  for (const epic of breakdown.epics) {
    for (const story of epic.stories) {
      if (story.why.trim().length < 18 || vagueWords.test(story.why)) {
        findings.push(flag(story, 'Valuable', 'The user benefit is vague or too brief.', 'Name the concrete user outcome this story enables.'));
      }
      if (story.dependencies.length > 0) {
        findings.push(flag(story, 'Independent', 'This story depends on other stories.', 'Confirm the dependency is essential, or split the work to make progress independently.'));
      }
      if (story.storyPoints < 1 || story.storyPoints > 13) {
        findings.push(flag(story, 'Estimable', 'The story point estimate is outside the expected 1–13 range.', 'Estimate the relative effort, or split the story if it is too large.'));
      }
      if (story.storyPoints > 8 || story.tasks.some((task) => task.estimatedHours > 6)) {
        findings.push(flag(story, 'Small', 'The story or one of its tasks may be too large for a short internship iteration.', 'Split the work into independently reviewable outcomes and keep tasks within a working day.'));
      }
      if (story.targetWeek > breakdown.durationWeeks || story.tasks.some((task) => task.targetWeek > breakdown.durationWeeks)) {
        findings.push(flag(story, 'Small', 'The story or task is scheduled beyond the internship timebox.', `Move it into weeks 1–${breakdown.durationWeeks} or reduce the scope.`, null, 'error'));
      }
      if (story.acceptanceCriteria.length < 2) {
        findings.push(flag(story, 'Testable', 'The story has fewer than two acceptance scenarios.', 'Add observable Given/When/Then examples, including an important edge case.'));
      }
      for (const criterion of story.acceptanceCriteria) {
        if ([criterion.given, criterion.when, criterion.then].some((part) => part.trim().length < 8 || vagueWords.test(part))) {
          findings.push(flag(story, 'Testable', 'An acceptance scenario is vague or not observable.', 'Describe a concrete starting condition, action, and verifiable result.', criterion.id));
        }
      }
      if (story.tasks.length === 0) {
        findings.push(flag(story, 'Estimable', 'The story has no implementation tasks.', 'Add a small set of checkable tasks that lead to the accepted outcome.'));
      }
    }
  }
  return findings;
}

function mapAiFlags(breakdown: Breakdown, aiFlags: Awaited<ReturnType<LlmClient['review']>>['flags']): QualityFlag[] {
  const stories = breakdown.epics.flatMap((epic) => epic.stories);
  const output: QualityFlag[] = [];
  for (const item of aiFlags) {
    const story = stories.find((candidate) => normalized(candidate.title) === normalized(item.storyTitle));
    if (!story) continue;
    const criterion = item.criterionIndex === null ? null : story.acceptanceCriteria[item.criterionIndex];
    if (item.criterionIndex !== null && !criterion) continue;
    output.push({
      storyId: story.id,
      criterionId: criterion?.id ?? null,
      principle: item.principle,
      severity: item.severity,
      source: 'ai',
      message: item.message,
      suggestion: item.suggestion,
    });
  }
  return output;
}

export async function auditBreakdown(breakdown: Breakdown, llm?: LlmClient, includeAiReview = true): Promise<QualityResult> {
  const flags = auditRules(breakdown);
  if (!includeAiReview) return { flags, aiReview: 'not_requested' };
  if (!llm) return { flags, aiReview: 'unavailable' };
  try {
    const ai = await llm.review(breakdown);
    return { flags: [...flags, ...mapAiFlags(breakdown, ai.flags)], aiReview: 'available' };
  } catch {
    return { flags, aiReview: 'unavailable' };
  }
}

export { reviewPrompt };