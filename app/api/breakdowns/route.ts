import { GenerationInputSchema } from '@/modules/breakdown/types.js';
import { getBreakdownService } from '@/modules/breakdown/runtime.js';
import { activeRoles, withApi } from '@/lib/http/handler.js';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const POST = withApi({
  roles: activeRoles,
  handler: async ({ request }) => getBreakdownService().generate(GenerationInputSchema.parse(await request.json())),
});