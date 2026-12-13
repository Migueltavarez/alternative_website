import { apiHandler } from '@/lib/api/handler';
import { printJobs, startSchema } from '@/lib/print-jobs';

export const POST = apiHandler({ body: startSchema }, async ({ params, session, body }) =>
  printJobs.startJob(params.id, session, body.cameraUrl),
);
