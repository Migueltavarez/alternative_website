import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import { printJobs, JOB_STATUS, PRICE_STATUS } from '@/lib/print-jobs';
import { HttpError } from '@/lib/api/errors';
import type { ApiSession } from '@/lib/api-auth';

// Runs against prisma/test.db (see vitest.config.ts / tests/setup/global-db.ts)

let seq = 0;
async function makeUser(data: { credits?: number; role?: string; workerApproved?: boolean } = {}) {
  seq++;
  return prisma.user.create({
    data: {
      email: `u${seq}-${Date.now()}@test.local`,
      password: 'x',
      referralCode: `R${seq}${Date.now()}`.slice(0, 12),
      credits: data.credits ?? 0,
      role: data.role ?? 'USER',
      workerApproved: data.workerApproved ?? true,
    },
  });
}

const sessionOf = (u: { id: string; email: string; role: string }): ApiSession => ({
  id: u.id, email: u.email, name: null, role: u.role, isStudent: false, profileComplete: true,
});

async function makeJob(userId: string, data: Record<string, unknown> = {}) {
  return prisma.printJob.create({ data: { userId, fileName: 'model.stl', fileUrl: '/uploads/model.stl', ...data } });
}

async function expectHttp(promise: Promise<unknown>, status: number) {
  const err = await promise.then(() => null, (e) => e);
  expect(err).toBeInstanceOf(HttpError);
  expect((err as HttpError).status).toBe(status);
}

beforeEach(async () => {
  await prisma.qualityInspection.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.printJob.deleteMany();
  await prisma.printerMachine.deleteMany();
  await prisma.workerProfile.deleteMany();
  await prisma.user.deleteMany();
});

afterAll(() => prisma.$disconnect());

describe('payWithCredits', () => {
  it('charges once even when two payments race', async () => {
    const user = await makeUser({ credits: 1000 });
    const job = await makeJob(user.id, { price: 150, priceStatus: PRICE_STATUS.VALIDATED }); // 10 credits
    const results = await Promise.allSettled([
      printJobs.payWithCredits(job.id, sessionOf(user)),
      printJobs.payWithCredits(job.id, sessionOf(user)),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.credits).toBe(990);
    const paid = await prisma.printJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(paid.priceStatus).toBe(PRICE_STATUS.CONFIRMED);
    expect(paid.paymentMethod).toBe('Créditos');
  });

  it('rejects when the balance is short and changes nothing', async () => {
    const user = await makeUser({ credits: 5 });
    const job = await makeJob(user.id, { price: 150, priceStatus: PRICE_STATUS.VALIDATED });
    await expectHttp(printJobs.payWithCredits(job.id, sessionOf(user)), 400);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits).toBe(5);
    expect((await prisma.printJob.findUniqueOrThrow({ where: { id: job.id } })).priceStatus).toBe(PRICE_STATUS.VALIDATED);
  });

  it("refuses another customer's job", async () => {
    const owner = await makeUser({ credits: 1000 });
    const other = await makeUser({ credits: 1000 });
    const job = await makeJob(owner.id, { price: 150, priceStatus: PRICE_STATUS.VALIDATED });
    await expectHttp(printJobs.payWithCredits(job.id, sessionOf(other)), 403);
  });
});

describe('requestCorrection', () => {
  it('rolls back the status change when credits are insufficient', async () => {
    const user = await makeUser({ credits: 10 });
    const job = await makeJob(user.id, { status: JOB_STATUS.NEEDS_REVISION });
    await expectHttp(printJobs.requestCorrection(job.id, sessionOf(user)), 400);
    expect((await prisma.printJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe(JOB_STATUS.NEEDS_REVISION);
  });

  it('charges 50 credits and moves to correction_requested', async () => {
    const user = await makeUser({ credits: 60 });
    const job = await makeJob(user.id, { status: JOB_STATUS.NEEDS_REVISION });
    const res = await printJobs.requestCorrection(job.id, sessionOf(user));
    expect(res.job.status).toBe(JOB_STATUS.CORRECTION_REQUESTED);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits).toBe(10);
  });
});

describe('adminUpdateJob credit deduction', () => {
  it('deducts once when the cost is first set, even if requests race', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const user = await makeUser({ credits: 100 });
    const job = await makeJob(user.id);
    const results = await Promise.allSettled([
      printJobs.adminUpdateJob(job.id, sessionOf(admin), { creditsCost: 40 }),
      printJobs.adminUpdateJob(job.id, sessionOf(admin), { deductCredits: true, creditsCost: 40 }),
    ]);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits).toBe(60);
    expect((await prisma.printJob.findUniqueOrThrow({ where: { id: job.id } })).creditsDeducted).toBe(true);
  });

  it('refuses to overdraw and leaves the job untouched', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const user = await makeUser({ credits: 10 });
    const job = await makeJob(user.id);
    await expectHttp(printJobs.adminUpdateJob(job.id, sessionOf(admin), { creditsCost: 40 }), 400);
    const after = await prisma.printJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(after.creditsDeducted).toBe(false);
    expect(after.creditsCost).toBe(0);
  });

  it('confirms payment → pending_assignment', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const user = await makeUser();
    const job = await makeJob(user.id, { price: 500, priceStatus: PRICE_STATUS.PAYMENT_UPLOADED });
    const updated = await printJobs.adminUpdateJob(job.id, sessionOf(admin), { confirmPayment: true });
    expect(updated.priceStatus).toBe(PRICE_STATUS.CONFIRMED);
    expect(updated.status).toBe(JOB_STATUS.PENDING_ASSIGNMENT);
  });
});

describe('maker flow', () => {
  it('accept → start → complete, counting completed jobs', async () => {
    const customer = await makeUser();
    const maker = await makeUser({ role: 'WORKER' });
    const profile = await prisma.workerProfile.create({ data: { userId: maker.id } });
    const machine = await prisma.printerMachine.create({
      data: { workerProfileId: profile.id, name: 'P1', supportedColors: '[]', supportedFilaments: '[]', supportedNozzles: '[]' },
    });
    const job = await makeJob(customer.id, {
      status: JOB_STATUS.ASSIGNED, assignedWorkerId: maker.id, assignedMachineId: machine.id, assignedAt: new Date(),
    });
    const s = sessionOf(maker);
    await expectHttp(printJobs.startJob(job.id, s), 400); // must accept first
    await printJobs.acceptJob(job.id, s);
    await printJobs.startJob(job.id, s, 'http://cam');
    const done = await printJobs.completeJob(job.id, s);
    expect(done.status).toBe(JOB_STATUS.COMPLETED);
    expect((await prisma.workerProfile.findUniqueOrThrow({ where: { id: profile.id } })).completedJobs).toBe(1);
    expect((await prisma.printerMachine.findUniqueOrThrow({ where: { id: machine.id } })).completedJobs).toBe(1);
  });

  it('blocks makers who are not assigned or not approved', async () => {
    const customer = await makeUser();
    const maker = await makeUser({ role: 'WORKER' });
    const stranger = await makeUser({ role: 'WORKER' });
    const pending = await makeUser({ role: 'WORKER', workerApproved: false });
    const job = await makeJob(customer.id, { status: JOB_STATUS.ASSIGNED, assignedWorkerId: maker.id, assignedAt: new Date() });
    await expectHttp(printJobs.acceptJob(job.id, sessionOf(stranger)), 403);
    await expectHttp(printJobs.acceptJob(job.id, sessionOf(pending)), 403);
  });

  it('expires the accept window after 10 minutes', async () => {
    const customer = await makeUser();
    const maker = await makeUser({ role: 'WORKER' });
    const job = await makeJob(customer.id, {
      status: JOB_STATUS.ASSIGNED, assignedWorkerId: maker.id, assignedAt: new Date(Date.now() - 11 * 60 * 1000),
    });
    await expectHttp(printJobs.acceptJob(job.id, sessionOf(maker)), 410);
  });
});

describe('createJob', () => {
  it('requires a file unless the service needs none', async () => {
    const user = await makeUser();
    await expectHttp(printJobs.createJob(user.id, { fileName: 'x.stl' }), 400);
    const design = await printJobs.createJob(user.id, { fileName: 'solicitud', serviceType: 'design', designDescription: 'Un soporte' });
    expect(design.fileUrl).toBe('');
    expect(design.status).toBe(JOB_STATUS.PENDING);
    expect(design.priceStatus).toBe(PRICE_STATUS.UNPAID);
  });
});
