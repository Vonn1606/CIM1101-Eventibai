"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/app/actions/admin";

const setOrganizationStatusSchema = z
  .object({
    organizationId: z.string().uuid("Invalid organization ID"),
    status: z.enum(["active", "suspended"]),
    reason: z.string().trim().max(240, "Reason must be 240 characters or fewer").optional(),
  })
  .refine(
    (val) => val.status === "active" || (typeof val.reason === "string" && val.reason.length > 0),
    { message: "A suspension reason is required.", path: ["reason"] }
  );

export type SetOrganizationStatusInput = z.infer<typeof setOrganizationStatusSchema>;
export type SetOrganizationStatusResult = { success?: boolean; error?: string };

export async function setOrganizationStatus(
  input: SetOrganizationStatusInput
): Promise<SetOrganizationStatusResult> {
  try {
    const parsed = setOrganizationStatusSchema.safeParse(input);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
    }

    const { organizationId, status, reason } = parsed.data;
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return { error: "You must be signed in." };
    }

    const adminCheck = await requireAdmin(supabase, user.id);
    if (!adminCheck.ok) {
      return { error: adminCheck.error ?? "Forbidden: administrator privileges required." };
    }

    const isSuspended = status === "suspended";

    // Primary update: use only columns guaranteed to exist in every DB version.
    // `status` column is added by migration 20261128000003 — if the migration has not
    // run yet Supabase returns error 42703 ("column does not exist").
    // We attempt to include it and fall back gracefully when missing.
    const basePayload = {
      is_suspended: isSuspended,
      suspended_at: isSuspended ? new Date().toISOString() : null,
      suspended_reason: isSuspended ? (reason ?? null) : null,
    };

    // Try with status column first (post-migration)
    let { data: orgRow, error: updateError } = await supabase
      .from("organizations")
      .update({ ...basePayload, status })
      .eq("id", organizationId)
      .select("id, name")
      .maybeSingle();

    // Fall back to base payload if status column doesn't exist yet (pre-migration)
    if (updateError && updateError.message.includes("status")) {
      const fallbackRes = await supabase
        .from("organizations")
        .update(basePayload)
        .eq("id", organizationId)
        .select("id, name")
        .maybeSingle();
      orgRow = fallbackRes.data;
      updateError = fallbackRes.error;
    }

    if (updateError || !orgRow) {
      console.error("[setOrganizationStatus] Update failed:", updateError?.message);
      return { error: "Failed to update organization status." };
    }

    // Write audit log via RPC
    const { error: auditError } = await supabase.rpc("log_audit", {
      p_action: isSuspended ? "organization.suspend" : "organization.reactivate",
      p_entity: "organization",
      p_entity_id: organizationId,
      p_meta: {
        organization_name: orgRow.name,
        status,
        reason: isSuspended ? (reason ?? null) : null,
      },
    });
    if (auditError) {
      console.warn("[setOrganizationStatus] Audit log error:", auditError.message);
    }

    // Non-blocking member notification on suspend
    if (isSuspended) {
      try {
        const { data: members } = await supabase
          .from("organization_members")
          .select("user_id")
          .eq("organization_id", organizationId);

        if (members && members.length > 0) {
          const notifRows = members.map((m) => ({
            user_id: m.user_id,
            title: "Organization Suspended",
            body: `${orgRow.name} has been suspended by Student Affairs.${reason ? ` Reason: ${reason}` : ""}`,
            link: "/organizer-dashboard",
          }));
          await supabase.from("notifications").insert(notifRows);
        }
      } catch (notifErr) {
        console.warn("[setOrganizationStatus] Notification dispatch failed:", notifErr);
      }
    }

    revalidatePath("/admin/user-and-organizer");
    revalidatePath("/organizer-dashboard");

    return { success: true };
  } catch (err) {
    console.error("[setOrganizationStatus] Unexpected error:", err);
    return { error: "Something went wrong while updating organization status." };
  }
}

export interface ProfileAuditLogItem {
  id: number;
  action: string;
  entity: string | null;
  createdAt: string;
  meta: Record<string, unknown> | null;
}

export async function getProfileAuditLogs(
  profileId: string
): Promise<{ logs: ProfileAuditLogItem[]; error?: string }> {
  try {
    const parsedId = z.string().uuid("Invalid profile ID").safeParse(profileId);
    if (!parsedId.success) {
      return { logs: [], error: "Invalid profile ID." };
    }

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return { logs: [], error: "You must be signed in." };
    }

    const adminCheck = await requireAdmin(supabase, user.id);
    if (!adminCheck.ok) {
      return { logs: [], error: adminCheck.error ?? "Forbidden." };
    }

    const { data, error } = await supabase
      .from("audit_logs")
      .select("id, action, entity, created_at, meta")
      .or(`entity_id.eq.${parsedId.data},actor_id.eq.${parsedId.data}`)
      .order("created_at", { ascending: false })
      .limit(25);

    if (error) {
      console.error("[getProfileAuditLogs] Query failed:", error.message);
      return { logs: [], error: "Could not load audit trail." };
    }

    const logs: ProfileAuditLogItem[] = (data ?? []).map((row) => ({
      id: row.id,
      action: row.action,
      entity: row.entity ?? null,
      createdAt: row.created_at,
      meta:
        row.meta && typeof row.meta === "object" && !Array.isArray(row.meta)
          ? (row.meta as Record<string, unknown>)
          : null,
    }));

    return { logs };
  } catch (err) {
    console.error("[getProfileAuditLogs] Unexpected error:", err);
    return { logs: [], error: "Could not load audit trail." };
  }
}
