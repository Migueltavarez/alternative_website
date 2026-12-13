import { apiHandler } from '@/lib/api/handler';
import { printJobs, resubmitSchema } from '@/lib/print-jobs';

// POST — customer uploads a fixed file after the maker reported a problem
export const POST = apiHandler({ body: resubmitSchema }, async ({ params, session, body }) =>
  printJobs.resubmitFile(params.id, session, body),
);
