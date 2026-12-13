import { apiHandler } from '@/lib/api/handler';
import { printJobs, designerEarningsSchema } from '@/lib/print-jobs';

// POST — admin sets the designer's earnings for a design job. Body: { amount: number }
export const POST = apiHandler({ roles: ['ADMIN'], body: designerEarningsSchema }, async ({ params, body }) =>
  printJobs.setDesignerEarnings(params.id, body.amount),
);
