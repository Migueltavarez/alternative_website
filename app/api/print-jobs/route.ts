import { apiHandler } from '@/lib/api/handler';
import { printJobs, createJobSchema } from '@/lib/print-jobs';
import { NextResponse } from 'next/server';

// GET /api/print-jobs — the signed-in customer's jobs
export const GET = apiHandler({}, async ({ session }) => printJobs.listCustomerJobs(session.id));

// POST /api/print-jobs — create a job
export const POST = apiHandler({ body: createJobSchema }, async ({ session, body }) =>
  NextResponse.json(await printJobs.createJob(session.id, body), { status: 201 }),
);
