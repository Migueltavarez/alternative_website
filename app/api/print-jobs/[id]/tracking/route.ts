import { apiHandler } from '@/lib/api/handler';
import { printJobs, trackingSchema } from '@/lib/print-jobs';

// POST — assigned maker sets the delivery tracking link (job becomes "shipped")
export const POST = apiHandler({ body: trackingSchema }, async ({ params, session, body }) =>
  printJobs.setTracking(params.id, session, body.trackingUrl),
);
