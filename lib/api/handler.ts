import { NextRequest, NextResponse } from 'next/server';
import { z, ZodError } from 'zod';
import { getApiSession, type ApiSession } from '@/lib/api-auth';
import { HttpError } from './errors';

export type Role = 'USER' | 'WORKER' | 'DESIGNER' | 'SELLER' | 'ADMIN';

interface HandlerOptions<S extends z.ZodTypeAny | undefined> {
  /** Roles allowed to call the route. Omit to allow any signed-in user. */
  roles?: Role[];
  /** Zod schema for the JSON body. A missing/invalid JSON body is parsed as `{}`. */
  body?: S;
}

interface HandlerContext<S extends z.ZodTypeAny | undefined, P> {
  req: NextRequest;
  params: P;
  /** Signed-in user: web cookie session or mobile `Authorization: Bearer <jwt>`. */
  session: ApiSession;
  body: S extends z.ZodTypeAny ? z.infer<S> : undefined;
}

/**
 * Wraps an App Router route handler with the checks every authenticated route needs:
 *  - session (web cookie or mobile Bearer token) → 401 if missing
 *  - role check → 403
 *  - body validation with Zod → 400 with the first issue's message
 *  - `HttpError` → its status; anything else → 500 (logged)
 *
 * The handler may return a `Response` or any JSON-serializable value.
 *
 * @example
 * export const POST = apiHandler(
 *   { roles: ['ADMIN'], body: z.object({ amount: z.number() }) },
 *   async ({ params, body }) => setEarnings(params.id, body.amount),
 * );
 */
export function apiHandler<S extends z.ZodTypeAny | undefined = undefined, P = { id: string }>(
  options: HandlerOptions<S>,
  handler: (ctx: HandlerContext<S, P>) => Promise<unknown>,
) {
  return async (req: NextRequest, context: { params: P }): Promise<Response> => {
    try {
      const session = await getApiSession(req);
      if (!session) throw new HttpError(401, 'No autorizado');
      if (options.roles && !options.roles.includes(session.role as Role)) {
        throw new HttpError(403, 'No autorizado');
      }

      let body: unknown = undefined;
      if (options.body) {
        const raw = await req.json().catch(() => ({}));
        body = options.body.parse(raw ?? {});
      }

      const result = await handler({
        req,
        params: context?.params,
        session,
        body: body as HandlerContext<S, P>['body'],
      });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { success: true });
    } catch (error) {
      return errorResponse(error, req);
    }
  };
}

export function errorResponse(error: unknown, req?: NextRequest): Response {
  if (error instanceof HttpError) {
    return NextResponse.json({ error: error.message, ...error.extra }, { status: error.status });
  }
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    const field = issue?.path.join('.');
    const message = issue?.message && !issue.message.startsWith('Expected') && !issue.message.startsWith('Required')
      ? issue.message
      : `Dato inválido${field ? `: ${field}` : ''}`;
    return NextResponse.json({ error: message }, { status: 400 });
  }
  console.error(`API error${req ? ` ${req.method} ${req.nextUrl.pathname}` : ''}:`, error);
  return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
}
