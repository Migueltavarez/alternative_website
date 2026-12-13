import { apiHandler } from '@/lib/api/handler';
import { printJobs, adminUpdateSchema } from '@/lib/print-jobs';

// GET /api/print-jobs/[id] — owner or admin
export const GET = apiHandler({}, async ({ params, session }) => printJobs.getJobForViewer(params.id, session));

// PATCH /api/print-jobs/[id] — admin: credits, status, notes, assignment, price, payment
export const PATCH = apiHandler({ roles: ['ADMIN'], body: adminUpdateSchema }, async ({ params, session, body }) =>
  printJobs.adminUpdateJob(params.id, session, body),
);

// DELETE /api/print-jobs/[id] — admin
export const DELETE = apiHandler({ roles: ['ADMIN'] }, async ({ params }) => printJobs.deleteJob(params.id));
