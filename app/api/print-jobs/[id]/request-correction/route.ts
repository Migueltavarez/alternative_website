import { apiHandler } from '@/lib/api/handler';
import { printJobs } from '@/lib/print-jobs';

// POST — customer pays CORRECTION_COST_CREDITS for the maker to fix the model
export const POST = apiHandler({}, async ({ params, session }) => printJobs.requestCorrection(params.id, session));
