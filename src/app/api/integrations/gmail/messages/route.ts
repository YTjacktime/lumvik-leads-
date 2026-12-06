import { authenticate, decryptSecret, encryptSecret, getAdmin, jsonError, requireWorkspaceMember } from "@/lib/integrations";
export const runtime = "nodejs";
async function accessToken(row: any, workspaceId: string) {
  if (row.token_expires_at && new Date(row.token_expires_at).getTime() > Date.now() + 60000) return decryptSecret(row.encrypted_access_token);
  if (!row.encrypted_refresh_token) throw new Error("Gmail session expired. Reconnect Google.");
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID || "", client_secret: process.env.GOOGLE_CLIENT_SECRET || "", refresh_token: decryptSecret(row.encrypted_refresh_token), grant_type: "refresh_token" }) });
  const result = await response.json();
  if (!response.ok) throw new Error("Gmail token refresh failed. Reconnect Google.");
  const token = result.access_token;
  await getAdmin().from("provider_integrations").update({ encrypted_access_token: encryptSecret(token), token_expires_at: new Date(Date.now() + Number(result.expires_in || 3600) * 1000).toISOString() }).eq("workspace_id", workspaceId).eq("provider", "gmail");
  return token;
}
export async function GET(request: Request) {
  try {
    const user = await authenticate(request), url = new URL(request.url), workspaceId = url.searchParams.get("workspaceId") || "", leadEmail = url.searchParams.get("leadEmail") || "";
    if (!workspaceId || !leadEmail) return Response.json({ error: "Workspace and lead email are required." }, { status: 400 });
    await requireWorkspaceMember(user.id, workspaceId);
    const { data: row, error } = await getAdmin().from("provider_integrations").select("*").eq("workspace_id", workspaceId).eq("provider", "gmail").eq("connected", true).single();
    if (error || !row) throw new Error("Connect Gmail first.");
    const token = await accessToken(row, workspaceId);
    const listResponse = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages?" + new URLSearchParams({ q: `from:${leadEmail} OR to:${leadEmail}`, maxResults: "10" }), { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    const list = await listResponse.json();
    if (!listResponse.ok) throw new Error(list.error?.message || "Could not load Gmail messages.");
    const messages = await Promise.all((list.messages || []).map(async (item: any) => {
      const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${item.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date`, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
      const msg = await response.json();
      const headers = msg.payload?.headers || [];
      const get = (name: string) => headers.find((h: any) => h.name?.toLowerCase() === name.toLowerCase())?.value || "";
      return { id: msg.id, snippet: msg.snippet || "", subject: get("Subject") || "(No subject)", from: get("From"), to: get("To"), date: get("Date") };
    }));
    return Response.json({ messages });
  } catch (error) { return jsonError(error); }
}
