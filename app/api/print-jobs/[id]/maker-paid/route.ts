import { apiHandler } from '@/lib/api/handler';
import { printJobs } from '@/lib/print-jobs';

// POST — admin marks the maker as paid
export const POST = apiHandler({ roles: ['ADMIN'] }, async ({ params }) => printJobs.markMakerPaid(params.id));
