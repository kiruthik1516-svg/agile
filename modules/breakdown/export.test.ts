import { describe, expect, it } from 'vitest';
import { toJson, toMarkdown } from './export.js';
import type { Breakdown } from './types.js';

const breakdown: Breakdown = {
  projectName: 'Media lab reservations', durationWeeks: 4, techStack: ['Next.js'], skillLevel: 'beginner',
  assumptions: ['The lab owns the inventory.'], openQuestions: ['Who approves returns?'],
  epics: [{ id: 'E1', title: 'Reserve equipment', goal: 'Let students reserve available gear.', stories: [{
    id: 'E1-S1', title: 'As a student, I can reserve equipment', who: 'a student', what: 'reserve equipment', why: 'I can prepare for a production',
    acceptanceCriteria: [{ id: 'E1-S1-AC1', given: 'a camera is available', when: 'I reserve it', then: 'it appears in my reservations' }],
    storyPoints: 3, targetWeek: 1, dependencies: [], tasks: [{ id: 'E1-S1-T1', title: 'Add reservation action', description: 'Allow an eligible student to reserve a camera.', estimatedHours: 3, targetWeek: 1 }],
  }] }],
};

describe('breakdown exports', () => {
  it('exports the full breakdown to JSON', () => {
    const json = JSON.parse(toJson(breakdown));
    expect(json.epics[0].stories[0].acceptanceCriteria[0].then).toBe('it appears in my reservations');
    expect(json.epics[0].stories[0].tasks[0].id).toBe('E1-S1-T1');
  });

  it('exports nested work and optional quality notes to Markdown', () => {
    const markdown = toMarkdown(breakdown, { aiReview: 'available', flags: [] });
    expect(markdown).toContain('# Media lab reservations');
    expect(markdown).toContain('Given a camera is available, when I reserve it');
    expect(markdown).toContain('**E1-S1-T1** Add reservation action');
    expect(markdown).toContain('AI review: available');
  });
});