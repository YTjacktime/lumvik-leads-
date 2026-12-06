import { authenticate, encryptSecret, getAdmin, jsonError, requireWorkspaceMember } from "@/lib/integrations";
export const runtime = "nodejs";\nconst graphVersion = process.env.META_GRAPH_API_VERSION || "v27.0";
export async function POST(request: Request) {
  try {
    const user = await authenticate(request);
    const body = await request.json();
    const workspaceId = String(body.workspaceId || "");
    const phoneNumberId = String(body.phoneNumberId || "").trim();
    const businessAccountId = String(body.businessAccountId || "").trim();
    const accessToken = String(body.accessToken || "").trim();
    if (!workspaceId || !phoneNumberId || !accessToken) return Response.json({ error: "Workspace, phone number ID and access token are required." }, { status: 400 });
    await requireWorkspaceMember(user.id, workspaceId);
    const check = await fetch(`https://graph.facebook.com/${graphVersion}/${encodeURIComponent(phoneNumberId)}?fields=id,display_phone_number,verified_name`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
    const verified = await check.json();
    if (!check.ok) return Response.json({ error: verified.error?.message || "Meta could not verify these WhatsApp credentials." }, { status: 400 });
    const { error } = await getAdmin().from("provider_integrations").upsert({
      workspace_id: workspaceId, provider: "whatsapp", connected: true,
      encrypted_access_token: encryptSecret(accessToken),
      metadata: { phone_number_id: phoneNumberId, business_account_id: businessAccountId || null, display_phone_number: verified.display_phone_number || null, verified_name: verified.verified_name || null, connected_by: user.id, connected_at: new Date().toISOString() }
    }, { onConflict: "workspace_id,provider" });
    if (error) throw error;
    return Response.json({ connected: true, displayPhoneNumber: verified.display_phone_number || null, verifiedName: verified.verified_name || null });
  } catch (error) { return jsonError(error); }
}
