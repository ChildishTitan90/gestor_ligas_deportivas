import "server-only";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { AuthAccessError } from "@/server/auth/session";
import { AuthorizationError } from "@/server/auth/authorization";
import { PrivateDocumentStorageError } from "@/server/files/private-document-storage";
import { BinaryFileValidationError, PRIVATE_FILE_MAX_BYTES } from "@/server/files/private-file-validation";
import { BillingError } from "./access";

export const paymentHeaders = { "Cache-Control": "private, no-store" };
export function paymentFailure(error: unknown) {
  if (error instanceof PrivateDocumentStorageError) return Response.json({ status: "UNCERTAIN" }, { status: 503, headers: paymentHeaders });
  let code: string | undefined;
  if (error instanceof AuthAccessError) code = error.code;
  else if (error instanceof AuthorizationError) code = "FORBIDDEN";
  else if (error instanceof ZodError || error instanceof SyntaxError) code = "INVALID_INPUT";
  else if (error instanceof BillingError) code = error.message;
  else if (error instanceof BinaryFileValidationError) code = error.code;
  else if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") code = "OPERATION_KEY_REUSED";
  return Response.json(code ? { status: "REJECTED", code } : { status: "UNCERTAIN" }, {
    status: code === "UNAUTHENTICATED" ? 401 : ["FORBIDDEN", "MFA_REQUIRED", "PASSWORD_CHANGE_REQUIRED"].includes(code ?? "") ? 403 : code ? 400 : 503,
    headers: paymentHeaders,
  });
}
export async function paymentBody(request: Request, multipart = false) {
  if (request.headers.get("origin") !== new URL(process.env.NEXTAUTH_URL ?? request.url).origin || request.headers.get("sec-fetch-site") === "cross-site") throw new AuthorizationError();
  const type = request.headers.get("content-type") ?? "";
  if (multipart ? !type.startsWith("multipart/form-data;") : type.split(";")[0] !== "application/json") throw new BillingError("INVALID_INPUT");
  const max = multipart ? PRIVATE_FILE_MAX_BYTES + 65536 : 16384;
  const reader = request.body?.getReader();
  if (!reader) throw new BillingError("INVALID_INPUT");
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw new BillingError(multipart ? "FILE_TOO_LARGE" : "INVALID_INPUT"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const body = Buffer.concat(chunks);
  return multipart ? new Response(body, { headers: { "content-type": type } }).formData() : JSON.parse(body.toString("utf8")) as unknown;
}
