import { apiHandler } from '@/lib/api/handler';
import { printJobs } from '@/lib/print-jobs';

// POST — customer pays the validated price with credits
export const POST = apiHandler({}, async ({ params, session }) => printJobs.payWithCredits(params.id, session));
