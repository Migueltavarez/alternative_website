import { apiHandler } from '@/lib/api/handler';
import { printJobs, reportIssueSchema } from '@/lib/print-jobs';

// POST — maker reports a problem with the model (job → needs_revision)
export const POST = apiHandler({ body: reportIssueSchema }, async ({ params, session, body }) =>
  printJobs.reportIssue(params.id, session, body),
);
