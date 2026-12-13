import { apiHandler } from '@/lib/api/handler';
import { printJobs } from '@/lib/print-jobs';

// POST — admin marks the designer as paid
export const POST = apiHandler({ roles: ['ADMIN'] }, async ({ params }) => printJobs.markDesignerPaid(params.id));
