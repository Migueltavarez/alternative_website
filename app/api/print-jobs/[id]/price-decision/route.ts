import { apiHandler } from '@/lib/api/handler';
import { printJobs, priceDecisionSchema } from '@/lib/print-jobs';

// POST — customer accepts or appeals the quoted price
export const POST = apiHandler({ body: priceDecisionSchema }, async ({ params, session, body }) =>
  printJobs.decidePrice(params.id, session, body.action, body.appealNote),
);
