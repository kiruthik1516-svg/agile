import { z } from 'zod';
import { BreakdownSchema, QualityResultSchema } from '@/modules/breakdown/types.js';
import { toJson, toMarkdown } from '@/modules/breakdown/export.js';
import { ApiError } from '@/lib/http/errors.js';
import { activeRoles, withApi } from '@/lib/http/handler.js';

const ExportRequestSchema = z.object({
  breakdown: BreakdownSchema,
  quality: QualityResultSchema.nullable(),
});

const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'breakdown';

export const runtime = 'nodejs';
export const maxDuration = 10;

export const POST = withApi({
  roles: activeRoles,
  handler: async ({ request }) => {
    const format = new URL(request.url).searchParams.get('format') || 'markdown';
    if (format !== 'markdown' && format !== 'json') throw new ApiError('INVALID_EXPORT_FORMAT', 'Export format must be markdown or json.', 400);
    const { breakdown, quality } = ExportRequestSchema.parse(await request.json());
    const filename = `${slug(breakdown.projectName)}.${format === 'json' ? 'json' : 'md'}`;
    const content = format === 'json' ? toJson(breakdown, quality ?? undefined) : toMarkdown(breakdown, quality ?? undefined);
    return new Response(content, {
      headers: {
        'content-type': format === 'json' ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8',
        'content-disposition': `attachment; filename="${filename}"`,
      },
    });
  },
});