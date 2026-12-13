import { JOB_STATUS, PRICE_STATUS, ACCEPT_TIMEOUT_MS, type JobStatus, type PriceStatus } from './status';
import { CREDIT_PRICE_DOP } from '@/lib/credits';

/**
 * Which state a job must be in for each action. This table is the single place
 * that says what can happen when; `lib/print-jobs/service.ts` enforces it both
 * before the update and atomically inside it (conditional update), so two
 * concurrent requests can't both apply the same action.
 */
export interface ActionRule {
  /** Allowed `status` values (omit = any). */
  status?: JobStatus[];
  /** Allowed `priceStatus` values (omit = any). */
  priceStatus?: PriceStatus[];
  /** Error shown when the job is in the wrong state. */
  message: string;
}

export const ACTION_RULES = {
  // ── Customer ──────────────────────────────────────────────
  decidePrice:       { priceStatus: [PRICE_STATUS.QUOTED], message: 'El precio no está en estado cotizado' },
  uploadPaymentProof:{ priceStatus: [PRICE_STATUS.VALIDATED], message: 'El trabajo no está listo para pago' },
  payWithCredits:    { priceStatus: [PRICE_STATUS.VALIDATED], message: 'El trabajo no está listo para pagar' },
  confirmDelivery:   { status: [JOB_STATUS.COMPLETED], message: 'Solo se puede confirmar entrega de trabajos completados' },
  rate:              { status: [JOB_STATUS.COMPLETED], message: 'Solo puedes calificar trabajos completados' },
  requestCorrection: { status: [JOB_STATUS.NEEDS_REVISION], message: 'El trabajo no está en estado de revisión' },
  resubmit:          { status: [JOB_STATUS.NEEDS_REVISION], message: 'El trabajo no está en estado de revisión' },
  // ── Maker / designer ──────────────────────────────────────
  accept:            { status: [JOB_STATUS.ASSIGNED, JOB_STATUS.CORRECTION_REQUESTED], message: 'No se puede aceptar un trabajo en este estado' },
  start:             { status: [JOB_STATUS.ACCEPTED], message: 'Debes aceptar el trabajo antes de iniciar la impresión' },
  complete:          { status: [JOB_STATUS.PRINTING], message: 'El trabajo debe estar en estado "Imprimiendo"' },
  reportIssue:       { status: [JOB_STATUS.ASSIGNED, JOB_STATUS.ACCEPTED, JOB_STATUS.PRINTING], message: 'No se puede reportar en este estado' },
  // ── Admin ─────────────────────────────────────────────────
  markMakerPaid:     { status: [JOB_STATUS.COMPLETED], message: 'El trabajo aún no está completado' },
} satisfies Record<string, ActionRule>;

export type JobAction = keyof typeof ACTION_RULES;

interface JobState {
  status: string;
  priceStatus: string;
}

/** Returns the error message if `action` isn't allowed in the job's current state, else null. */
export function ruleViolation(action: JobAction, job: JobState): string | null {
  const rule: ActionRule = ACTION_RULES[action];
  if (rule.status && !rule.status.includes(job.status as JobStatus)) return rule.message;
  if (rule.priceStatus && !rule.priceStatus.includes(job.priceStatus as PriceStatus)) return rule.message;
  return null;
}

/** Prisma `where` fragment that only matches jobs still in an allowed state. */
export function ruleWhere(action: JobAction): { status?: { in: string[] }; priceStatus?: { in: string[] } } {
  const rule: ActionRule = ACTION_RULES[action];
  return {
    ...(rule.status ? { status: { in: rule.status } } : {}),
    ...(rule.priceStatus ? { priceStatus: { in: rule.priceStatus } } : {}),
  };
}

/** Credits needed to pay a job priced in RD$ (rounded up). */
export function creditsForPrice(priceDOP: number): number {
  return Math.ceil(priceDOP / CREDIT_PRICE_DOP);
}

/** An auto-assigned job must be accepted within ACCEPT_TIMEOUT_MS. */
export function acceptWindowExpired(job: { status: string; assignedAt: Date | null }, now = Date.now()): boolean {
  return job.status === JOB_STATUS.ASSIGNED
    && !!job.assignedAt
    && now - job.assignedAt.getTime() > ACCEPT_TIMEOUT_MS;
}

/**
 * Whether the admin PATCH should deduct `creditsCost` from the customer now.
 * Kept identical to the previous behavior: deduct when explicitly asked, or the
 * first time a cost is set, and never twice.
 */
export function shouldDeductAdminCredits(input: {
  deductCredits?: boolean;
  currentCost: number;
  newCost: number;
  alreadyDeducted: boolean;
}): boolean {
  const { deductCredits, currentCost, newCost, alreadyDeducted } = input;
  return !alreadyDeducted && newCost > 0 && (!!deductCredits || currentCost === 0);
}
