import { apiHandler } from '@/lib/api/handler';
import { printJobs, rateSchema } from '@/lib/print-jobs';

// POST — customer rates a completed job (once)
export const POST = apiHandler({ body: rateSchema }, async ({ params, session, body }) =>
  printJobs.rateJob(params.id, session, body.rating, body.ratingComment),
);
