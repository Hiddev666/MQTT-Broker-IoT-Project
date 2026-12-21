export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const Errors = {
  badRequest: (message: string, details?: unknown) => new ApiError(400, 'BAD_REQUEST', message, details),
  unauthorized: (message = 'Authentication required') => new ApiError(401, 'UNAUTHORIZED', message),
  forbidden: (message = 'Not allowed') => new ApiError(403, 'FORBIDDEN', message),
  notFound: (message = 'Resource not found') => new ApiError(404, 'NOT_FOUND', message),
  conflict: (code: string, message: string, details?: unknown) => new ApiError(409, code, message, details),
  tooMany: (message = 'Too many requests') => new ApiError(429, 'RATE_LIMITED', message),
  internal: (message = 'Internal server error') => new ApiError(500, 'INTERNAL_ERROR', message),
  unavailable: (message = 'Dependency unavailable') => new ApiError(503, 'UNAVAILABLE', message),
} as const;
