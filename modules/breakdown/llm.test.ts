import { describe, expect, it } from 'vitest';
import { zodTextFormat } from 'openai/helpers/zod';
import { ProjectDraftSchema } from './types.js';

describe('OpenAI structured output schema', () => {
  it('converts the Zod 4 project schema to strict JSON Schema', () => {
    const format = zodTextFormat(ProjectDraftSchema, 'internship_breakdown');
    expect(format.type).toBe('json_schema');
    expect(format.name).toBe('internship_breakdown');
    expect(format.strict).toBe(true);
    expect(format.schema).toMatchObject({ type: 'object', additionalProperties: false });
    expect(format.schema.required).toContain('projectName');
    expect(format.schema.required).toContain('epics');
  });
});