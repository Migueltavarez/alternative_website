/**
 * Every value `PrintJob.status` and `PrintJob.priceStatus` can take.
 * Use these constants instead of string literals.
 */
export const JOB_STATUS = {
  PENDING: 'pending',                         // created, waiting for quote/payment
  PENDING_ASSIGNMENT: 'pending_assignment',   // paid, waiting for admin to assign
  IN_PROGRESS: 'in_progress',                 // assigned by admin (acceptance step skipped)
  ASSIGNED: 'assigned',                       // assigned, waiting for maker to accept (10 min)
  ACCEPTED: 'accepted',
  PRINTING: 'printing',
  COMPLETED: 'completed',
  READY_TO_SHIP: 'ready_to_ship',             // customer confirmed delivery address
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
  NEEDS_REVISION: 'needs_revision',           // maker reported a problem with the model
  CORRECTION_REQUESTED: 'correction_requested',
} as const;
export type JobStatus = (typeof JOB_STATUS)[keyof typeof JOB_STATUS];
export const JOB_STATUSES = Object.values(JOB_STATUS) as JobStatus[];

export const PRICE_STATUS = {
  UNPAID: 'unpaid',
  QUOTED: 'quoted',
  ACCEPTED: 'accepted',
  APPEALED: 'appealed',
  VALIDATED: 'validated',                     // ready to pay
  PAYMENT_UPLOADED: 'payment_uploaded',
  CONFIRMED: 'confirmed',
} as const;
export type PriceStatus = (typeof PRICE_STATUS)[keyof typeof PRICE_STATUS];

/** Jobs that count toward a maker's/machine's current workload. */
export const ACTIVE_WORK_STATUSES: JobStatus[] = [JOB_STATUS.ASSIGNED, JOB_STATUS.ACCEPTED, JOB_STATUS.PRINTING];

/** Jobs shown on the worker dashboard. */
export const WORKER_VISIBLE_STATUSES: JobStatus[] = [
  JOB_STATUS.IN_PROGRESS, JOB_STATUS.ASSIGNED, JOB_STATUS.ACCEPTED, JOB_STATUS.PRINTING,
  JOB_STATUS.COMPLETED, JOB_STATUS.NEEDS_REVISION, JOB_STATUS.CORRECTION_REQUESTED,
];

/** Services that don't require an uploaded file. */
export const NO_FILE_SERVICES = ['design', 'armado_maqueta', 'asesoria'];

/** Minutes a maker has to accept an auto-assigned job. */
export const ACCEPT_TIMEOUT_MS = 10 * 60 * 1000;
