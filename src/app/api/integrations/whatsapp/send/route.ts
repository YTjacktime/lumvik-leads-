import { authenticate, decryptSecret, getAdmin, jsonError, requireWorkspaceMember } from "@/lib/integrations";
export const runtime = "nodejs";\nconst graphVersion = process.env.META_GRAPH_API_VERSION || "v27.0";
export async function POST(request: Request) {
  try {
    const user = await authenticate(request);
    const body = await request.json();
    const workspaceId = String(body.workspaceId || ""), to = String(body.to || "").replace(/[^\d]/g, ""), message = String(body.message || "").trim();
    if (!workspaceId || !to || !message || message.length > 4096) return Response.json({ error: "Workspace, recipient phone and a message (up to 4096 characters) are required." }, { status: 400 });
    await requireWorkspaceMember(user.id, workspaceId);
    const { data, error } = await getAdmin().from("provider_integrations").select("encrypted_access_token,metadata").eq("workspace_id", workspaceId).eq("provider", "whatsapp").eq("connected", true).single();
    if (error || !data) throw new Error("Connect WhatsApp Business first.");
    const phoneId = data.metadata?.phone_number_id;
    const token = decryptSecret(data.encrypted_access_token);
    const response = await fetch(`https://graph.facebook.com/${graphVersion}/${phoneId}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: message } })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || "WhatsApp could not send this message.");
    const { error: saveError } = await getAdmin().from("integration_messages").insert({ workspace_id: workspaceId, provider: "whatsapp", direction: "outbound", contact_phone: to, message_text: message, provider_message_id: result.messages?.[0]?.id || null, status: "sent", created_by: user.id });
    if (saveError) throw saveError;
    return Response.json({ sent: true, messageId: result.messages?.[0]?.id || null });
  } catch (error) { return jsonError(error); }
}
