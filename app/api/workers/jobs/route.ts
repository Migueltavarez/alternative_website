import { apiHandler } from '@/lib/api/handler';
import { printJobs } from '@/lib/print-jobs';
import { reassignStaleJobs } from '@/lib/queue';

// GET /api/workers/jobs — jobs assigned to the signed-in maker/designer
export const GET = apiHandler({}, async ({ session }) => {
  // Release expired assignments on every dashboard load
  await reassignStaleJobs().catch((e) => console.error('Stale job check error:', e));
  return printJobs.listWorkerJobs(session.id);
});
