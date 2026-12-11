import type { Breakdown, QualityResult } from './types.js';

export function toJson(breakdown: Breakdown, quality?: QualityResult): string {
  return JSON.stringify(quality ? { breakdown, quality } : breakdown, null, 2);
}

export function toMarkdown(breakdown: Breakdown, quality?: QualityResult): string {
  const lines = [
    `# ${breakdown.projectName}`,
    '',
    `Duration: ${breakdown.durationWeeks} weeks`,
    `Skill level: ${breakdown.skillLevel}`,
    `Tech stack: ${breakdown.techStack.join(', ') || 'Not specified'}`,
    '',
  ];
  if (breakdown.assumptions.length) lines.push('## Assumptions', '', ...breakdown.assumptions.map((item) => `- ${item}`), '');
  if (breakdown.openQuestions.length) lines.push('## Open questions', '', ...breakdown.openQuestions.map((item) => `- ${item}`), '');
  for (const epic of breakdown.epics) {
    lines.push(`## ${epic.id}: ${epic.title}`, '', epic.goal, '');
    for (const story of epic.stories) {
      lines.push(`### ${story.id}: ${story.title}`, '', `As ${story.who}, I want ${story.what}, so that ${story.why}.`, '', `Story points: ${story.storyPoints} · Target week: ${story.targetWeek}`, '', 'Acceptance criteria:');
      for (const criterion of story.acceptanceCriteria) lines.push(`- **${criterion.id}** Given ${criterion.given}, when ${criterion.when}, then ${criterion.then}.`);
      if (story.dependencies.length) lines.push('', `Dependencies: ${story.dependencies.join(', ')}`);
      lines.push('', 'Tasks:');
      for (const task of story.tasks) lines.push(`- [ ] **${task.id}** ${task.title} — ${task.description} (${task.estimatedHours}h, week ${task.targetWeek})`);
      lines.push('');
    }
  }
  if (quality) {
    lines.push('## INVEST review', '', `AI review: ${quality.aiReview}`, '');
    if (!quality.flags.length) lines.push('No issues found.', '');
    for (const item of quality.flags) lines.push(`- **${item.principle} / ${item.severity}** (${item.storyId}${item.criterionId ? `, ${item.criterionId}` : ''}): ${item.message} Suggestion: ${item.suggestion}`);
  }
  return lines.join('\n');
}