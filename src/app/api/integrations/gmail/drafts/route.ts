import { authenticate, base64Url, decryptSecret, encryptSecret, getAdmin, jsonError, requireWorkspaceMember } from "@/lib/integrations";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const user = await authenticate(request), body = await request.json();
    const workspaceId = String(body.workspaceId || ""), to = String(body.to || "").trim(), subject = String(body.subject || "").trim(), message = String(body.message || "").trim();
    if (!workspaceId || !to || !subject || !message) return Response.json({ error: "Workspace, recipient, subject and message are required." }, { status: 400 });
    await requireWorkspaceMember(user.id, workspaceId);
    const { data: row, error } = await getAdmin().from("provider_integrations").select("*").eq("workspace_id", workspaceId).eq("provider", "gmail").eq("connected", true).single();
    if (error || !row) throw new Error("Connect Gmail first.");
    let token = decryptSecret(row.encrypted_access_token);
    if (!row.token_expires_at || new Date(row.token_expires_at).getTime() <= Date.now() + 60000) {
      if (!row.encrypted_refresh_token) throw new Error("Gmail session expired. Reconnect Google.");
      const refreshed = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID || "", client_secret: process.env.GOOGLE_CLIENT_SECRET || "", refresh_token: decryptSecret(row.encrypted_refresh_token), grant_type: "refresh_token" }) });
      const result = await refreshed.json(); if (!refreshed.ok) throw new Error("Gmail token refresh failed.");
      token = result.access_token;
      await getAdmin().from("provider_integrations").update({ encrypted_access_token: encryptSecret(token), token_expires_at: new Date(Date.now() + Number(result.expires_in || 3600) * 1000).toISOString() }).eq("workspace_id", workspaceId).eq("provider", "gmail");
    }
    const mime = [`To: ${to}`, `Subject: ${subject.replace(/[\r\n]/g, " ")}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "", message].join("\r\n");
    const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/drafts", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ message: { raw: base64Url(mime) } }) });
    const result = await response.json(); if (!response.ok) throw new Error(result.error?.message || "Could not create Gmail draft.");
    return Response.json({ draftCreated: true, draftId: result.id });
  } catch (error) { return jsonError(error); }
}
