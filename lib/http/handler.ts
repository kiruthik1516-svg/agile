import { randomUUID, timingSafeEqual } from 'node:crypto';
import { ZodError } from 'zod';
import { activeRoles, type ActiveRole } from '../auth/permissions.js';
import { ApiError, errorResponse } from './errors.js';
import { BreakdownServiceError } from '../../modules/breakdown/service.js';
import { LlmFailure } from '../../modules/breakdown/llm.js';

export interface ApiContext {
  request: Request;
  requestId: string;
}

interface ApiRouteOptions {
  roles: readonly ActiveRole[];
  handler: (context: ApiContext) => Promise<unknown | Response>;
}

function authorize(request: Request, roles: readonly ActiveRole[]): void {
  const expected = process.env.SERVICE_API_KEY;
  if (!expected) throw new ApiError('SERVICE_NOT_CONFIGURED', 'The service API key is not configured.', 503);
  const supplied = request.headers.get('x-api-key') || '';
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  if (suppliedBytes.length !== expectedBytes.length || !timingSafeEqual(suppliedBytes, expectedBytes)) {
    throw new ApiError('UNAUTHORIZED', 'A valid service API key is required.', 401);
  }
  const role = request.headers.get('x-caller-role') || 'mentor';
  if (!roles.includes(role as ActiveRole)) throw new ApiError('FORBIDDEN', 'This service role cannot perform the requested operation.', 403);
}

function mapError(error: unknown): ApiError | unknown {
  if (error instanceof ApiError) return error;
  if (error instanceof ZodError) return new ApiError('VALIDATION_ERROR', 'The request does not match the expected schema.', 400, error.issues.map(({ path, message, code }) => ({ path: path.join('.'), message, code })));
  if (error instanceof BreakdownServiceError) return new ApiError(error.code, error.message, error.status);
  if (error instanceof LlmFailure) {
    const status = error.kind === 'rate_limit' ? 429 : error.kind === 'timeout' || error.kind === 'unavailable' ? 503 : 502;
    const code = error.kind === 'rate_limit' ? 'AI_RATE_LIMITED' : error.kind === 'timeout' ? 'AI_TIMEOUT' : error.kind === 'unavailable' ? 'AI_UNAVAILABLE' : 'AI_INVALID_RESPONSE';
    return new ApiError(code, error.message, status);
  }
  if (error instanceof SyntaxError) return new ApiError('INVALID_JSON', 'Request body must be valid JSON.', 400);
  return error;
}

export function withApi({ roles, handler }: ApiRouteOptions): (request: Request) => Promise<Response> {
  return async (request) => {
    const requestId = request.headers.get('x-request-id')?.slice(0, 120) || randomUUID();
    try {
      authorize(request, roles);
      const result = await handler({ request, requestId });
      if (result instanceof Response) {
        const headers = new Headers(result.headers);
        headers.set('x-request-id', requestId);
        return new Response(result.body, { status: result.status, statusText: result.statusText, headers });
      }
      return Response.json({ data: result }, { headers: { 'x-request-id': requestId } });
    } catch (error) {
      return errorResponse(mapError(error), requestId);
    }
  };
}

export { activeRoles };