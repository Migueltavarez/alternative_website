import { apiHandler } from '@/lib/api/handler';
import { printJobs } from '@/lib/print-jobs';

export const POST = apiHandler({}, async ({ params, session }) => printJobs.acceptJob(params.id, session));
