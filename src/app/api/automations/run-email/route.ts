import { authenticate, base64Url, decryptSecret, getAdmin, jsonError, requireWorkspaceMember, encryptSecret } from "@/lib/integrations";

export const runtime = "nodejs";
export const maxDuration = 60;

type LeadRow = {
  id: string; name: string; company: string | null; email: string | null;
  phone: string | null; website: string | null; source: string | null; assigned_to?: string | null;
  status: string; estimated_value: number | string | null; notes: string | null;
  created_at: string;
};

function personalize(input: string, lead: LeadRow) {
  const values: Record<string, string> = {
    "/nameofbusiness": lead.company || "",
    "/name": lead.name || "",
    "/email": lead.email || "",
    "/phone": lead.phone || "",
    "/website": lead.website || "",
    "/source": lead.source || "",
    "/status": lead.status || "",
    "/value": String(Number(lead.estimated_value) || 0),
    "/notes": lead.notes || "",
  };
  return input.replace(/\/(nameofbusiness|name|email|phone|website|source|status|value|notes)\b/g, token => values[token] ?? "");
}

async function getGmailAccessToken(workspaceId: string) {
  const { data: row, error } = await getAdmin().from("provider_integrations").select("*")
    .eq("workspace_id", workspaceId).eq("provider", "gmail").eq("connected", true).single();
  if (error || !row) throw new Error("Connect Gmail first.");
  let token = decryptSecret(row.encrypted_access_token);
  if (!row.token_expires_at || new Date(row.token_expires_at).getTime() <= Date.now() + 60000) {
    if (!row.encrypted_refresh_token) throw new Error("Gmail session expired. Reconnect Gmail.");
    const refreshed = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID || "",
        client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
        refresh_token: decryptSecret(row.encrypted_refresh_token), grant_type: "refresh_token",
      }),
    });
    const result = await refreshed.json();
    if (!refreshed.ok) throw new Error("Gmail token refresh failed. Reconnect Gmail.");
    token = result.access_token;
    await getAdmin().from("provider_integrations").update({
      encrypted_access_token: encryptSecret(token),
      token_expires_at: new Date(Date.now() + Number(result.expires_in || 3600) * 1000).toISOString(),
    }).eq("workspace_id", workspaceId).eq("provider", "gmail");
  }
  return token;
}

async function sendGmailMessage(token: string, to: string, subject: string, body: string) {
  const encodedSubject = "=?UTF-8?B?" + Buffer.from(subject, "utf8").toString("base64") + "?=";
  const mime = [
    "To: " + to,
    "Subject: " + encodedSubject,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    body,
  ].join("\r\n");
  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: base64Url(mime) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message || "Gmail could not send this message.");
  return result.id as string;
}

export async function POST(request: Request) {
  try {
    const user = await authenticate(request);
    const body = await request.json();
    const workspaceId = String(body.workspaceId || "");
    const rawLeadIds: unknown[] = Array.isArray(body.leadIds) ? body.leadIds : [];
    const leadIds: string[] = Array.from(new Set<string>(rawLeadIds.map((id: unknown) => String(id)))).slice(0, 50);
    const subjectTemplate = String(body.subject || "").trim();
    const messageTemplate = String(body.message || "").trim();
    if (Array.isArray(body.leadIds) && body.leadIds.length > 50) return Response.json({ error: "Run up to 50 leads at a time." }, { status: 400 });
    if (!workspaceId || !leadIds.length || !subjectTemplate || !messageTemplate) {
      return Response.json({ error: "Choose leads and complete the email subject and message." }, { status: 400 });
    }
    if (body.confirmSend !== true) return Response.json({ error: "Explicit send confirmation is required." }, { status: 400 });
    if (subjectTemplate.length > 250 || messageTemplate.length > 20000) {
      return Response.json({ error: "The subject or message is too long." }, { status: 400 });
    }
    await requireWorkspaceMember(user.id, workspaceId);
    const admin = getAdmin();
    const { data: leads, error } = await admin.from("leads")
      .select("id,name,company,email,phone,website,source,status,estimated_value,notes,created_at,assigned_to")
      .eq("workspace_id", workspaceId).in("id", leadIds);
    if (error) throw error;
    const leadMap = new Map<string, LeadRow>((leads || []).map((lead: LeadRow) => [lead.id, lead] as [string, LeadRow]));
    const token = await getGmailAccessToken(workspaceId);
    const results: { leadId: string; name: string; email: string; status: "sent" | "skipped" | "failed"; reason?: string; messageId?: string; missingFields?: string[] }[] = [];
    for (const id of leadIds) {
      const lead = leadMap.get(id);
      if (!lead) { results.push({ leadId: id, name: "Unknown lead", email: "", status: "skipped", reason: "Lead not found in this workspace." }); continue; }
      const missingFields = [!lead.company ? "Company" : "", !lead.phone ? "Phone" : "", !lead.website ? "Website" : "", !lead.notes ? "Notes" : "", !lead.source ? "Lead source" : "", !Number(lead.estimated_value) ? "Deal value" : "", !lead.assigned_to ? "Assigned teammate" : ""].filter(Boolean);
      if (!lead.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email)) {
        results.push({ leadId: id, name: lead.name, email: lead.email || "", status: "skipped", reason: "Missing or invalid email address.", missingFields: ["Email", ...missingFields] }); continue;
      }
      const subject = personalize(subjectTemplate, lead).replace(/[\r\n]/g, " ").trim();
      const message = personalize(messageTemplate, lead);
      if (!subject || !message.trim()) { results.push({ leadId: id, name: lead.name, email: lead.email, status: "skipped", reason: "Personalized subject or message was empty." }); continue; }
      try {
        const messageId = await sendGmailMessage(token, lead.email, subject, message);
        try { await admin.from("lead_activities").insert({ workspace_id: workspaceId, lead_id: id, actor_id: user.id, kind: "email", body: "Personalized email sent via automation: " + subject }); } catch { /* Email delivery succeeded; activity logging is best-effort. */ }
        results.push({ leadId: id, name: lead.name, email: lead.email, status: "sent", messageId, missingFields });
      } catch (sendError) {
        results.push({ leadId: id, name: lead.name, email: lead.email, status: "failed", reason: sendError instanceof Error ? sendError.message : "Send failed.", missingFields });
      }
    }
    return Response.json({
      sent: results.filter(x => x.status === "sent").length,
      skipped: results.filter(x => x.status === "skipped").length,
      failed: results.filter(x => x.status === "failed").length,
      results,
    });
  } catch (error) { return jsonError(error); }
}
