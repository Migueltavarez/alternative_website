import { apiHandler } from '@/lib/api/handler';
import { printJobs, paymentProofSchema } from '@/lib/print-jobs';

// POST — customer uploads a bank-transfer receipt
export const POST = apiHandler({ body: paymentProofSchema }, async ({ params, session, body }) =>
  printJobs.uploadPaymentProof(params.id, session, body.paymentProofUrl, body.paymentMethod),
);
