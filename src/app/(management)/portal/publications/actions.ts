"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOperationalUser } from "@/server/auth/session";
import { approveMatchPublication, proposeMatchPublication, publishMatchPublication } from "@/features/public-portal/server/match-publications";
import { correctOfficialScore } from "@/features/match-reports/server/official-score-correction";
import { advanceSchedulePublication, proposeSchedulePublication } from "@/features/public-portal/server/schedule-publications";
import { withdrawPublication } from "@/features/public-portal/server/withdraw-publication";

export async function withdrawPublicPublication(formData: FormData) {
  const actor = await requireOperationalUser();
  let result = "withdrawn";
  try {
    await withdrawPublication(actor.id, {
      publicationId: String(formData.get("id") ?? ""), reason: String(formData.get("reason") ?? ""),
    });
  } catch (error) {
    result = error instanceof Error && ["INVALID_WITHDRAWAL", "PUBLICATION_STATE_CHANGED", "PUBLICATION_NOT_FOUND"].includes(error.message)
      ? error.message : "not-allowed";
  }
  revalidatePath("/portal/publications");
  if (result === "withdrawn") revalidatePath("/futbol");
  redirect(`/portal/publications?result=${result}`);
}

export async function changeSchedulePublication(formData: FormData) {
  const actor = await requireOperationalUser();
  const action = formData.get("action");
  const id = formData.get("id");
  if (typeof id !== "string" || !["propose", "approve", "publish"].includes(String(action))) redirect("/portal/publications?result=invalid");
  let result = "saved";
  try {
    if (action === "propose") await proposeSchedulePublication(actor.id, id, formData.get("includeVenue") === "on", formData.get("liveEvents") === "on");
    else await advanceSchedulePublication(actor.id, id, action as "approve" | "publish");
  } catch (error) {
    result = error instanceof Error && ["APPROVED_SCHEDULE_REQUIRED", "SCHEDULE_INCOMPLETE", "SOURCE_CHANGED", "PENDING_PUBLICATION_EXISTS", "PUBLICATION_STATE_CHANGED"].includes(error.message) ? error.message : "not-allowed";
  }
  revalidatePath("/portal/publications");
  if (action === "publish" && result === "saved") revalidatePath("/futbol");
  redirect(`/portal/publications?result=${result}`);
}

export async function changeMatchPublication(formData: FormData) {
  const actor = await requireOperationalUser();
  const action = formData.get("action");
  const id = formData.get("id");
  if (typeof id !== "string" || !["propose", "approve", "publish"].includes(String(action))) redirect("/portal/publications?result=invalid");
  let result = "saved";
  try {
    if (action === "propose") await proposeMatchPublication(actor.id, id);
    else if (action === "approve") await approveMatchPublication(actor.id, id);
    else await publishMatchPublication(actor.id, id);
  } catch (error) {
    result = error instanceof Error && ["SOURCE_CHANGED", "APPROVAL_REQUIRED", "OFFICIAL_REPORT_REQUIRED", "PENDING_PUBLICATION_EXISTS"].includes(error.message) ? error.message : "not-allowed";
  }
  revalidatePath("/portal/publications");
  if (action === "publish" && result === "saved") revalidatePath("/futbol");
  redirect(`/portal/publications?result=${result}`);
}

export async function correctPublishedScore(formData: FormData) {
  const actor=await requireOperationalUser();
  let result="corrected";
  try {
    await correctOfficialScore(actor.id, {matchId:formData.get("matchId"),operationId:formData.get("operationId"),expectedResultVersion:Number(formData.get("expectedResultVersion")),homeScore:Number(formData.get("homeScore")),awayScore:Number(formData.get("awayScore")),reason:formData.get("reason")});
  } catch (error) {
    result=error instanceof Error && ["STALE_RESULT","CORRECTION_CONTEXT_INVALID","CORRECTION_SOURCE_INVALID","RULES_NOT_APPROVED","SCORE_UNCHANGED"].includes(error.message) ? error.message : "not-allowed";
  }
  revalidatePath("/portal/publications");revalidatePath("/futbol");
  redirect(`/portal/publications?result=${result}`);
}
