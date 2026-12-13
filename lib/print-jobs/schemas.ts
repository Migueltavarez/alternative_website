import { z } from 'zod';
import { JOB_STATUSES } from './status';

// Lenient field helpers: the existing UI sends `undefined`, `null` or '' for
// empty values, and numbers sometimes as strings. Empty → undefined.
const emptyToUndefined = (v: unknown) => (v === '' || v === null ? undefined : v);
const optString = z.preprocess(emptyToUndefined, z.string().optional());
const optNumber = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
  z.number().finite().optional(),
);
const optBool = z.preprocess(emptyToUndefined, z.boolean().optional());

export const createJobSchema = z.object({
  fileName: optString,
  fileUrl: optString,
  fileSize: optNumber,
  notes: optString,
  deliveryTime: optString,
  deliveryType: optString,
  deliveryAddress: optString,
  serviceType: optString,
  // 3D print
  color: optString,
  filamentType: optString,
  scale: optString,
  realSize: optString,
  // Auto-quote
  quotedPrice: optNumber,
  infill: optNumber,
  qualityLevel: optString,
  quoteVolumeCm3: optNumber,
  quoteBboxX: optNumber,
  quoteBboxY: optNumber,
  quoteBboxZ: optNumber,
  // Laser
  laserCutColor: optString,
  laserEngravColor: optString,
  // Resin
  resinColor: optString,
  resinUse: optString,
  // Plans
  blueprintSheetSize: optString,
  blueprintColorMode: optString,
  // Design
  designDescription: optString,
  designMeasures: optString,
  designReferenceUrls: optString,
  referenceImageUrls: optString,
  designMaterial: optString,
  designUse: optString,
  designIsVehicle: optBool,
  designVehicleMake: optString,
  designVehicleModel: optString,
  designVehicleYear: optString,
});
export type CreateJobInput = z.infer<typeof createJobSchema>;

export const adminUpdateSchema = z.object({
  creditsCost: optNumber.pipe(z.number().int().min(0, 'Créditos inválidos').optional()),
  status: z.enum(JOB_STATUSES as [string, ...string[]], { errorMap: () => ({ message: 'Estado inválido' }) }).optional(),
  notes: z.string().nullable().optional(),
  deductCredits: z.boolean().optional(),
  assignWorker: z.object({ workerId: z.string().min(1), machineId: z.string().nullish() }).nullable().optional(),
  setPrice: optNumber.pipe(z.number().min(0, 'Precio inválido').optional()),
  validatePrice: z.object({ price: optNumber }).optional(),
  confirmPayment: z.boolean().optional(),
  paymentNotes: optString,
});
export type AdminUpdateInput = z.infer<typeof adminUpdateSchema>;

export const priceDecisionSchema = z.object({
  action: z.enum(['accept', 'appeal'], { errorMap: () => ({ message: 'Acción inválida' }) }),
  appealNote: z.string().optional(),
});

export const paymentProofSchema = z.object({
  paymentProofUrl: z.string({ required_error: 'URL del comprobante requerida' }).min(1, 'URL del comprobante requerida'),
  paymentMethod: optString,
});

export const confirmDeliverySchema = z.object({
  deliveryType: optString,
  deliveryAddress: z.unknown().optional(),
});

export const rateSchema = z.object({
  rating: z.coerce.number({ invalid_type_error: 'Calificación inválida (1-5)' })
    .int('Calificación inválida (1-5)').min(1, 'Calificación inválida (1-5)').max(5, 'Calificación inválida (1-5)'),
  ratingComment: optString,
});

export const resubmitSchema = z.object({
  fileUrl: z.string({ required_error: 'fileUrl y fileName son requeridos' }).min(1, 'fileUrl y fileName son requeridos'),
  fileName: z.string({ required_error: 'fileUrl y fileName son requeridos' }).min(1, 'fileUrl y fileName son requeridos'),
  fileSize: optNumber,
});

export const trackingSchema = z.object({
  trackingUrl: z.string({ required_error: 'trackingUrl es requerido' }).min(1, 'trackingUrl es requerido'),
});

export const designerEarningsSchema = z.object({
  amount: z.number({ invalid_type_error: 'Monto inválido', required_error: 'Monto inválido' }).min(0, 'Monto inválido'),
});

export const startSchema = z.object({ cameraUrl: optString });
export const completeSchema = z.object({ completionPhotoUrl: optString });

export const reportIssueSchema = z.object({
  issues: z.array(z.string(), { required_error: 'Selecciona al menos un problema' }).min(1, 'Selecciona al menos un problema'),
  notes: optString,
  suggestion: optString,
});
