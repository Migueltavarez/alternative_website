import { apiHandler } from '@/lib/api/handler';
import { printJobs, completeSchema } from '@/lib/print-jobs';

export const POST = apiHandler({ body: completeSchema }, async ({ params, session, body }) =>
  printJobs.completeJob(params.id, session, body.completionPhotoUrl),
);
