/**
 * Error with an HTTP status, thrown from route handlers or domain code
 * (e.g. lib/print-jobs) and turned into a JSON response by `apiHandler`.
 */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string, extra?: Record<string, unknown>) => new HttpError(400, message, extra);
export const unauthorized = (message = 'No autorizado') => new HttpError(401, message);
export const forbidden = (message = 'No autorizado') => new HttpError(403, message);
export const notFound = (message = 'No encontrado') => new HttpError(404, message);
export const conflict = (message: string) => new HttpError(409, message);
export const gone = (message: string) => new HttpError(410, message);
