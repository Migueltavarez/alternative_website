import { apiHandler } from '@/lib/api/handler';
import { printJobs, confirmDeliverySchema } from '@/lib/print-jobs';

// POST — customer confirms pickup/delivery for a completed job
export const POST = apiHandler({ body: confirmDeliverySchema }, async ({ params, session, body }) =>
  printJobs.confirmDelivery(params.id, session, body),
);
