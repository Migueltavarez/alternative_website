import type { PrintJob, Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import type { ApiSession } from '@/lib/api-auth';
import { badRequest, conflict, forbidden, gone, notFound } from '@/lib/api/errors';
import { createNotification, type NotifType } from '@/lib/notifications';
import { sendJobAssignedToWorkerEmail, sendJobStatusUpdateEmail } from '@/lib/email';
import { processSellerCommission } from '@/lib/seller-commissions';
import { CORRECTION_COST_CREDITS } from '@/lib/print-constants';
import { JOB_STATUS, PRICE_STATUS, NO_FILE_SERVICES, WORKER_VISIBLE_STATUSES } from './status';
import {
  ruleViolation, ruleWhere, creditsForPrice, acceptWindowExpired, shouldDeductAdminCredits,
  type JobAction,
} from './rules';
import type { AdminUpdateInput, CreateJobInput } from './schemas';

/*
 * All print-job state changes go through this file.
 *
 * Pattern for every action:
 *   1. load the job (404) and check who may act on it (403)
 *   2. check ACTION_RULES for a friendly 400 message
 *   3. update inside a transaction with a conditional `where` (the same rule),
 *      so concurrent requests can't apply an action twice → 409
 *   4. after the commit, fire notifications/emails (failures are logged, never thrown)
 */

type Tx = Prisma.TransactionClient;
const STALE_MESSAGE = 'El trabajo cambió de estado. Recarga la página e intenta de nuevo.';
const DASHBOARD_LINK = '/dashboard?tab=servicios';

// ─── Helpers ───────────────────────────────────────────────────────────────

async function loadJob(id: string): Promise<PrintJob> {
  const job = await prisma.printJob.findUnique({ where: { id } });
  if (!job) throw notFound('Trabajo no encontrado');
  return job;
}

function assertOwner(job: PrintJob, session: ApiSession) {
  if (job.userId !== session.id) throw forbidden();
}

function assertAssignedWorker(job: PrintJob, session: ApiSession, message = 'No autorizado') {
  if (job.assignedWorkerId !== session.id) throw forbidden(message);
}

function assertRule(action: JobAction, job: PrintJob) {
  const violation = ruleViolation(action, job);
  if (violation) throw badRequest(violation);
}

/** Updates the job only if it is still in a state allowed for `action`. */
async function transition(tx: Tx, action: JobAction, id: string, data: Prisma.PrintJobUpdateManyMutationInput): Promise<PrintJob> {
  const { count } = await tx.printJob.updateMany({ where: { id, ...ruleWhere(action) }, data });
  if (count === 0) throw conflict(STALE_MESSAGE);
  return tx.printJob.findUniqueOrThrow({ where: { id } });
}

/** Removes credits only if the balance covers them (atomic; no overdraft under concurrency). */
async function debitCredits(tx: Tx, userId: string, amount: number, insufficientMessage: string) {
  const { count } = await tx.user.updateMany({
    where: { id: userId, credits: { gte: amount } },
    data: { credits: { decrement: amount } },
  });
  if (count === 0) throw badRequest(insufficientMessage);
}

function notify(userId: string, title: string, body: string, link: string, type: NotifType = 'job_update') {
  createNotification({ userId, type, title, body, link }).catch((e) => console.error('Notification error:', e));
}

function emailCustomer(job: { userId: string; fileName: string }, subject: string, message: string) {
  if (!process.env.RESEND_API_KEY) return;
  prisma.user.findUnique({ where: { id: job.userId }, select: { email: true, name: true } })
    .then((u) => u && sendJobStatusUpdateEmail(u.email, u.name, job.fileName, subject, message))
    .catch((e) => console.error('Job status email error:', e));
}

function emailWorkerAssigned(workerId: string, job: { fileName: string; serviceType: string }) {
  if (!process.env.RESEND_API_KEY) return;
  prisma.user.findUnique({ where: { id: workerId }, select: { email: true, name: true } })
    .then((w) => w && sendJobAssignedToWorkerEmail(w.email, w.name, job.fileName, job.serviceType))
    .catch((e) => console.error('Worker assignment email error:', e));
}

// ─── Queries ───────────────────────────────────────────────────────────────

export function listCustomerJobs(userId: string) {
  return prisma.printJob.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
}

export async function getJobForViewer(id: string, session: ApiSession) {
  const job = await loadJob(id);
  if (session.role !== 'ADMIN' && job.userId !== session.id) throw forbidden();
  return job;
}

export function listWorkerJobs(workerId: string) {
  return prisma.printJob.findMany({
    where: { assignedWorkerId: workerId, status: { in: WORKER_VISIBLE_STATUSES } },
    include: {
      user: { select: { id: true, name: true, email: true } },
      assignedMachine: { select: { id: true, name: true, octoprintUrl: true } },
      qualityInspection: {
        select: { fileValidation: true, printSetup: true, productionData: true, postProcessing: true, qualityScore: true },
      },
    },
    orderBy: { assignedAt: 'desc' },
  });
}

// ─── Customer actions ──────────────────────────────────────────────────────

export async function createJob(userId: string, input: CreateJobInput) {
  const serviceType = input.serviceType || 'print_3d';
  if (!input.fileName || (!input.fileUrl && !NO_FILE_SERVICES.includes(serviceType))) {
    throw badRequest('fileName y fileUrl son requeridos');
  }
  if (serviceType === 'design' && !input.designDescription) {
    throw badRequest('La descripción del diseño es requerida');
  }
  const { fileName, fileUrl, deliveryTime, deliveryType, designIsVehicle, ...rest } = input;
  const optional = Object.fromEntries(
    Object.entries(rest).filter(([k]) => k !== 'serviceType').map(([k, v]) => [k, v ?? null]),
  );
  return prisma.printJob.create({
    data: {
      ...optional,
      userId,
      fileName,
      fileUrl: fileUrl || '',
      serviceType,
      deliveryTime: deliveryTime || 'standard',
      deliveryType: deliveryType || 'pickup',
      designIsVehicle: designIsVehicle || false,
      status: JOB_STATUS.PENDING,
      priceStatus: PRICE_STATUS.UNPAID,
      creditsCost: 0,
      price: null,
      autoQuoted: false,
      quotedAt: null,
    },
  });
}

export async function decidePrice(id: string, session: ApiSession, action: 'accept' | 'appeal', appealNote?: string) {
  const job = await loadJob(id);
  assertOwner(job, session);
  assertRule('decidePrice', job);
  const note = appealNote?.trim();
  if (action === 'appeal' && !note) throw badRequest('Debes indicar el motivo de la apelación');
  return prisma.$transaction((tx) =>
    transition(tx, 'decidePrice', id, action === 'accept'
      // Skip straight to validated so the customer sees payment info immediately
      ? { priceStatus: PRICE_STATUS.VALIDATED }
      : { priceStatus: PRICE_STATUS.APPEALED, appealNote: note }),
  );
}

export async function uploadPaymentProof(id: string, session: ApiSession, paymentProofUrl: string, paymentMethod?: string) {
  const job = await loadJob(id);
  assertOwner(job, session);
  assertRule('uploadPaymentProof', job);
  return prisma.$transaction((tx) =>
    transition(tx, 'uploadPaymentProof', id, {
      priceStatus: PRICE_STATUS.PAYMENT_UPLOADED,
      paymentProofUrl,
      paymentMethod: paymentMethod ?? null,
    }),
  );
}

export async function payWithCredits(id: string, session: ApiSession) {
  const job = await loadJob(id);
  assertOwner(job, session);
  assertRule('payWithCredits', job);
  if (!job.price) throw badRequest('El trabajo no tiene precio asignado');
  const creditsRequired = creditsForPrice(job.price);

  await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: session.id }, select: { credits: true } });
    if (!user) throw notFound('Usuario no encontrado');
    await debitCredits(tx, session.id, creditsRequired,
      `Créditos insuficientes. Necesitas ${creditsRequired} créditos pero tienes ${user.credits}.`);
    await transition(tx, 'payWithCredits', id, {
      priceStatus: PRICE_STATUS.CONFIRMED,
      paymentMethod: 'Créditos',
      paidAt: new Date(),
    });
  });
  return { success: true, creditsUsed: creditsRequired };
}

export async function confirmDelivery(id: string, session: ApiSession, input: { deliveryType?: string; deliveryAddress?: unknown }) {
  const job = await loadJob(id);
  assertOwner(job, session);
  assertRule('confirmDelivery', job);
  const updated = await prisma.$transaction((tx) =>
    transition(tx, 'confirmDelivery', id, {
      deliveryType: input.deliveryType || job.deliveryType,
      deliveryAddress: input.deliveryAddress ? JSON.stringify(input.deliveryAddress) : job.deliveryAddress,
      status: JOB_STATUS.READY_TO_SHIP,
    }),
  );
  if (job.assignedWorkerId) {
    notify(job.assignedWorkerId, 'Cliente confirmó dirección de entrega',
      `El cliente confirmó la dirección para el trabajo "${job.fileName}". Puedes proceder con el envío.`, '/worker');
  }
  return updated;
}

export async function rateJob(id: string, session: ApiSession, rating: number, ratingComment?: string) {
  const job = await loadJob(id);
  assertOwner(job, session);
  assertRule('rate', job);
  if (job.ratedAt) throw badRequest('Ya calificaste este trabajo');
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.printJob.updateMany({
      where: { id, ...ruleWhere('rate'), ratedAt: null },
      data: { rating, ratingComment: ratingComment ?? null, ratedAt: new Date() },
    });
    if (count === 0) throw conflict(STALE_MESSAGE);
    return tx.printJob.findUniqueOrThrow({ where: { id } });
  });
}

export async function requestCorrection(id: string, session: ApiSession) {
  const job = await loadJob(id);
  assertOwner(job, session);
  assertRule('requestCorrection', job);
  const updated = await prisma.$transaction(async (tx) => {
    const updated = await transition(tx, 'requestCorrection', id, { status: JOB_STATUS.CORRECTION_REQUESTED });
    await debitCredits(tx, session.id, CORRECTION_COST_CREDITS,
      `Créditos insuficientes. Necesitas ${CORRECTION_COST_CREDITS} créditos.`);
    return updated;
  });
  return { success: true, job: updated };
}

export async function resubmitFile(id: string, session: ApiSession, file: { fileUrl: string; fileName: string; fileSize?: number }) {
  const job = await loadJob(id);
  assertOwner(job, session);
  assertRule('resubmit', job);
  const updated = await prisma.$transaction((tx) =>
    transition(tx, 'resubmit', id, {
      fileUrl: file.fileUrl,
      fileName: file.fileName,
      fileSize: file.fileSize ?? null,
      makerFeedback: null,
      status: JOB_STATUS.ASSIGNED,
      assignedAt: new Date(),
      acceptedAt: null,
      startedAt: null,
    }),
  );
  return { success: true, job: updated };
}

// ─── Maker / designer actions ──────────────────────────────────────────────

export async function acceptJob(id: string, session: ApiSession) {
  const worker = await prisma.user.findUnique({ where: { id: session.id }, select: { workerApproved: true } });
  if (!worker?.workerApproved) throw forbidden('Tu cuenta está pendiente de aprobación');
  const job = await loadJob(id);
  assertAssignedWorker(job, session, 'Este trabajo no está asignado a ti');
  if (ruleViolation('accept', job)) throw badRequest(`No se puede aceptar un trabajo en estado "${job.status}"`);
  if (acceptWindowExpired(job)) throw gone('El tiempo para aceptar este trabajo ha expirado');

  const updated = await prisma.$transaction((tx) =>
    transition(tx, 'accept', id, { status: JOB_STATUS.ACCEPTED, acceptedAt: new Date() }),
  );
  emailCustomer(job, 'Tu trabajo ha sido aceptado',
    'Un especialista ha revisado tu solicitud y la ha aceptado. La producción comenzará en breve.');
  return updated;
}

const START_MESSAGES: Record<string, string> = {
  design: 'Un diseñador ha comenzado a trabajar en tu proyecto. Te notificaremos cuando esté listo.',
  laser: 'Tu trabajo de corte láser ha comenzado. Puedes seguir el progreso en tu panel.',
};

export async function startJob(id: string, session: ApiSession, cameraUrl?: string) {
  const job = await loadJob(id);
  assertAssignedWorker(job, session, 'Este trabajo no está asignado a ti');
  assertRule('start', job);
  const updated = await prisma.$transaction((tx) =>
    transition(tx, 'start', id, { status: JOB_STATUS.PRINTING, startedAt: new Date(), ...(cameraUrl ? { cameraUrl } : {}) }),
  );
  emailCustomer(job, 'Producción iniciada',
    START_MESSAGES[job.serviceType] ?? 'Tu trabajo ha comenzado a ser producido. Puedes seguir el progreso en tu panel.');
  return updated;
}

export async function completeJob(id: string, session: ApiSession, completionPhotoUrl?: string) {
  const job = await loadJob(id);
  assertAssignedWorker(job, session, 'Este trabajo no está asignado a ti');
  assertRule('complete', job);
  const updated = await prisma.$transaction(async (tx) => {
    const updated = await transition(tx, 'complete', id, {
      status: JOB_STATUS.COMPLETED,
      completedAt: new Date(),
      ...(completionPhotoUrl ? { completionPhotoUrl } : {}),
    });
    await tx.workerProfile.updateMany({ where: { userId: session.id }, data: { completedJobs: { increment: 1 } } });
    if (job.assignedMachineId) {
      await tx.printerMachine.update({ where: { id: job.assignedMachineId }, data: { completedJobs: { increment: 1 } } });
    }
    return updated;
  });
  emailCustomer(job, '¡Tu trabajo ha sido completado!',
    '¡Excelentes noticias! Tu trabajo ha sido completado exitosamente. Accede a tu panel para ver los detalles y coordinar la entrega.');
  notify(job.userId, '¡Tu trabajo está listo!',
    `El trabajo "${job.fileName}" fue completado. Coordina la entrega en tu panel.`, DASHBOARD_LINK);
  return updated;
}

export async function reportIssue(id: string, session: ApiSession, input: { issues: string[]; notes?: string; suggestion?: string }) {
  const job = await loadJob(id);
  assertAssignedWorker(job, session);
  assertRule('reportIssue', job);
  const feedback = JSON.stringify({
    issues: input.issues,
    notes: input.notes || '',
    suggestion: input.suggestion || '',
    submittedAt: new Date().toISOString(),
  });
  const updated = await prisma.$transaction((tx) =>
    transition(tx, 'reportIssue', id, { makerFeedback: feedback, status: JOB_STATUS.NEEDS_REVISION }),
  );
  return { success: true, job: updated };
}

export async function setTracking(id: string, session: ApiSession, trackingUrl: string) {
  const job = await loadJob(id);
  assertAssignedWorker(job, session);
  if (job.deliveryType !== 'delivery') throw badRequest('Este trabajo no tiene envío a domicilio');
  const updated = await prisma.printJob.update({
    where: { id },
    data: { trackingUrl, status: JOB_STATUS.SHIPPED },
  });
  notify(job.userId, 'Tu pedido está en camino',
    `El trabajo "${job.fileName}" fue enviado. Puedes seguir tu pedido con el link de tracking.`, DASHBOARD_LINK);
  return updated;
}

// ─── Admin actions ─────────────────────────────────────────────────────────

/**
 * Admin PATCH. Several actions can be combined in one request (as the admin
 * panel does); they are applied together in one transaction.
 */
export async function adminUpdateJob(id: string, admin: ApiSession, input: AdminUpdateInput) {
  const job = await loadJob(id);
  const data: Prisma.PrintJobUncheckedUpdateInput = {};
  const { assignWorker } = input;

  if (input.creditsCost !== undefined) data.creditsCost = input.creditsCost;
  if (input.status !== undefined) data.status = input.status;
  if (input.notes !== undefined) data.notes = input.notes;

  if (assignWorker === null) {
    // Unassign — back to pending_assignment if already paid
    Object.assign(data, {
      assignedWorkerId: null,
      assignedMachineId: null,
      assignedAt: null,
      acceptedAt: null,
      startedAt: null,
      status: job.priceStatus === PRICE_STATUS.CONFIRMED ? JOB_STATUS.PENDING_ASSIGNMENT : JOB_STATUS.PENDING,
    });
  } else if (assignWorker) {
    const { workerId, machineId } = assignWorker;
    if (machineId) {
      const machine = await prisma.printerMachine.findUnique({
        where: { id: machineId },
        include: { workerProfile: { select: { userId: true } } },
      });
      if (!machine || machine.workerProfile.userId !== workerId) throw badRequest('Máquina o worker inválido');
    } else {
      const profile = await prisma.workerProfile.findUnique({ where: { userId: workerId } });
      if (!profile) throw badRequest('Worker inválido');
    }
    Object.assign(data, {
      assignedWorkerId: workerId,
      assignedMachineId: machineId || null,
      assignedAt: new Date(),
      acceptedAt: new Date(), // admin assignment skips the maker acceptance step
      startedAt: null,
      status: JOB_STATUS.IN_PROGRESS,
      ...(job.qmsStage ? {} : { qmsStage: 'file_validation' }),
    });
  }

  if (input.setPrice !== undefined) {
    data.price = input.setPrice;
    data.priceStatus = PRICE_STATUS.QUOTED;
  }
  if (input.validatePrice !== undefined) {
    data.priceStatus = PRICE_STATUS.VALIDATED;
    if (input.validatePrice.price !== undefined) data.price = input.validatePrice.price;
  }
  if (input.confirmPayment) {
    data.priceStatus = PRICE_STATUS.CONFIRMED;
    data.paidAt = new Date();
    data.status = JOB_STATUS.PENDING_ASSIGNMENT;
    if (input.paymentNotes) data.paymentNotes = input.paymentNotes;
  }

  const currentCost = job.creditsCost || 0;
  const newCost = input.creditsCost ?? currentCost;
  const deduct = shouldDeductAdminCredits({
    deductCredits: input.deductCredits, currentCost, newCost, alreadyDeducted: job.creditsDeducted,
  });

  const updated = await prisma.$transaction(async (tx) => {
    if (deduct) {
      // Mark first (conditionally) so two concurrent requests can't both deduct
      const { count } = await tx.printJob.updateMany({ where: { id, creditsDeducted: false }, data: { creditsDeducted: true } });
      if (count === 0) throw conflict(STALE_MESSAGE);
      await debitCredits(tx, job.userId, newCost, 'El usuario no tiene suficientes créditos');
    }
    const updated = await tx.printJob.update({
      where: { id },
      data,
      include: { user: { select: { id: true, name: true, email: true, credits: true } } },
    });
    if (assignWorker && !job.qmsStage) {
      await tx.qualityInspection.upsert({
        where: { printJobId: id },
        create: { printJobId: id, initiatedBy: admin.id },
        update: {},
      });
    }
    return updated;
  });

  if (assignWorker) {
    emailWorkerAssigned(assignWorker.workerId, job);
    notify(assignWorker.workerId, 'Nuevo trabajo asignado', `Se te asignó el trabajo: ${job.fileName}`, '/worker');
  }
  if (input.setPrice !== undefined) {
    notify(job.userId, 'Tu trabajo fue cotizado',
      `El trabajo "${job.fileName}" recibió una cotización. Revisa y acepta o apela.`, DASHBOARD_LINK);
  }
  if (input.confirmPayment) {
    notify(job.userId, 'Pago confirmado',
      `El pago de "${job.fileName}" fue confirmado. Tu trabajo será procesado.`, DASHBOARD_LINK);
    processSellerCommission(id).catch(() => {});
  }
  return updated;
}

export async function deleteJob(id: string) {
  await prisma.printJob.delete({ where: { id } }).catch((e) => {
    if (e?.code === 'P2025') throw notFound('Trabajo no encontrado');
    throw e;
  });
  return { success: true };
}

export async function markMakerPaid(id: string) {
  const job = await loadJob(id);
  assertRule('markMakerPaid', job);
  if (job.makerPaid) throw badRequest('Ya fue marcado como pagado');
  const { count } = await prisma.printJob.updateMany({
    where: { id, ...ruleWhere('markMakerPaid'), makerPaid: false },
    data: { makerPaid: true, makerPaidAt: new Date() },
  });
  if (count === 0) throw conflict(STALE_MESSAGE);
  return { ok: true };
}

export async function setDesignerEarnings(id: string, amount: number) {
  const job = await loadJob(id);
  if (job.serviceType !== 'design') throw badRequest('Solo aplica para trabajos de diseño');
  const updated = await prisma.printJob.update({ where: { id }, data: { designerEarnings: amount } });
  return { success: true, designerEarnings: updated.designerEarnings };
}

export async function markDesignerPaid(id: string) {
  const job = await loadJob(id);
  if (job.serviceType !== 'design') throw badRequest('Solo aplica para trabajos de diseño');
  if (!job.designerEarnings) throw badRequest('No hay monto de ganancia configurado');
  const updated = await prisma.printJob.update({ where: { id }, data: { designerPaid: true, designerPaidAt: new Date() } });
  return { success: true, designerPaidAt: updated.designerPaidAt };
}
