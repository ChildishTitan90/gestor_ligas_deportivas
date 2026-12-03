import { z } from "zod";
import { chargeAmountSchema } from "./schemas";

export const paymentMethodLabels = { CASH: "Efectivo", TRANSFER: "Transferencia" } as const;
const terms = z.strictObject({
  amount: chargeAmountSchema,
  paidOn: z.iso.date({ error: "Indica una fecha efectiva válida." }),
  method: z.enum(["CASH", "TRANSFER"], { error: "Selecciona el método de pago." }),
  externalReference: z.string().trim().max(200, "La referencia admite hasta 200 caracteres.").default(""),
  receiptFileId: z.uuid({ error: "Adjunta un comprobante privado." }),
}).refine(value => value.method !== "TRANSFER" || value.externalReference.length > 0,
  { path: ["externalReference"], message: "Indica la referencia de la transferencia." });
const base = {
  operationId: z.uuid(), chargeId: z.uuid(),
  // Solo control optimista: el servidor vuelve a calcular el saldo.
  expectedBalance: z.string().regex(/^-?\d{1,25}\.\d{2}$/),
  reason: z.string().trim().min(1, "Indica el motivo del movimiento.").max(2000, "El motivo admite hasta 2000 caracteres."),
};
export const paymentCommandSchema = z.discriminatedUnion("action", [
  z.strictObject({ ...base, action: z.literal("REGISTER"), payment: terms }),
  z.strictObject({ ...base, action: z.literal("REVERSE"), paymentId: z.uuid() }),
  z.strictObject({ ...base, action: z.literal("REPLACE"), paymentId: z.uuid(), payment: terms }),
]);
export type PaymentCommand = z.output<typeof paymentCommandSchema>;
export const paymentReceiptSchema = z.object({
  operationId: z.uuid(), chargeId: z.uuid(), paymentId: z.uuid().optional(), voidId: z.uuid().optional(),
  referenceNumber: z.string().optional(), balanceAfter: z.string(), action: z.enum(["REGISTER", "REVERSE", "REPLACE"]),
});
export type PaymentReceipt = z.output<typeof paymentReceiptSchema>;
export type PaymentResult = { status: "CONFIRMED"; receipt: PaymentReceipt; currentBalance: string }
  | { status: "REJECTED"; code: string } | { status: "UNCERTAIN" | "NOT_APPLIED" };
export type PaymentMovement = {
  id: string; referenceNumber: string; amount: string; paidOn: string; method: string;
  externalReference: string | null; recordedAt: string; actor: string; reason: string;
  hasReceipt: boolean; replacesPaymentId: string | null;
  reversal: { at: string; reason: string; actor: string } | null;
};
export type PaymentWorkspaceData = {
  canRegister: boolean; canCorrect: boolean; canInspect: boolean; movements: PaymentMovement[];
  correctionBlockedReason?: string;
};
export const paymentMessages: Record<string, string> = {
  SEASON_CLOSED: "La temporada está cerrada. Solo se admite pagar deuda pendiente; no corregir ni revertir pagos.",
  TRANSFER_PENDING:"Tesorería debe revisar el comprobante pendiente antes de que puedas informar otra transferencia o pagar con tarjeta.",
  CHARGE_SETTLED:"Este cargo ya está cubierto y no admite otro pago.",
  DEMO_DISABLED:"El pago con tarjeta ficticia solo está habilitado en el entorno local de demostración.",
  SELF_REVIEW:"No puedes revisar un comprobante que tú presentaste.",
  SUBMISSION_REVIEWED:"Este comprobante ya tiene una decisión. Actualiza para consultar su resultado oficial.",
  BANK_CHANGED:"Los datos bancarios cambiaron. Actualiza antes de guardarlos de nuevo.",
  INVALID_INPUT: "Revisa el importe, la fecha y los datos obligatorios.",
  FORBIDDEN: "No tienes autorización vigente para este movimiento o comprobante.",
  UNAUTHENTICATED: "Tu sesión terminó. Inicia sesión para continuar.",
  MFA_REQUIRED: "Completa la verificación de tu cuenta desde Mi panel antes de continuar.",
  PASSWORD_CHANGE_REQUIRED: "Actualiza tu contraseña antes de continuar con el movimiento.",
  OVERPAYMENT: "El importe supera el saldo disponible. Consulta el cargo antes de registrar el pago.",
  BALANCE_CHANGED: "El saldo cambió. Actualiza el detalle y revisa nuevamente; tu captura se conserva.",
  CANCELLED_CHARGE: "El cargo está cancelado y no admite movimientos de pago.",
  FUTURE_PAYMENT: "La fecha efectiva corresponde a un día futuro; todavía no acredita un pago realizado.",
  PAYMENT_REVERSED: "El pago ya fue revertido. Consulta su historial.",
  INVALID_RECEIPT: "El comprobante no pertenece a esta intención, cargo o cuenta, o su contenido no pudo verificarse.",
  OPERATION_KEY_REUSED: "Esta intención ya se utilizó con datos diferentes. Consulta el movimiento original.",
  STORAGE_UNAVAILABLE: "No se pudo confirmar el comprobante privado. Conserva el archivo y reintenta la misma intención.",
  FILE_TOO_LARGE: "El comprobante supera el límite de 10 MiB.",
  INVALID_FILE: "Adjunta un PDF, JPG o PNG válido, sin cifrado ni contenido dañado.",
  CONTEXT_CHANGED: "El cargo o movimiento ya no está disponible en este contexto.",
};
