export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(
    code: string,
    message: string,
    status: number,
    details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function errorResponse(error: unknown, requestId: string): Response {
  if (error instanceof ApiError) {
    return Response.json({ error: { code: error.code, message: error.message, ...(error.details === undefined ? {} : { details: error.details }), requestId } }, { status: error.status, headers: { 'x-request-id': requestId } });
  }
  return Response.json({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.', requestId } }, { status: 500, headers: { 'x-request-id': requestId } });
}