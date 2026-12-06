import { authenticate, getAdmin, jsonError, requireWorkspaceMember } from "@/lib/integrations";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const user = await authenticate(request);
    const workspaceId = new URL(request.url).searchParams.get("workspaceId") || "";
    if (!workspaceId) return Response.json({ error: "Workspace is required." }, { status: 400 });
    await requireWorkspaceMember(user.id, workspaceId);
    const { data, error } = await getAdmin().from("provider_integrations").select("provider,connected,metadata,updated_at").eq("workspace_id", workspaceId);
    if (error) throw error;
    const byProvider = Object.fromEntries((data || []).map((row: any) => [row.provider, { connected: row.connected, metadata: row.metadata || {}, updatedAt: row.updated_at }]));
    return Response.json({ gmail: byProvider.gmail || { connected: false }, whatsapp: byProvider.whatsapp || { connected: false } });
  } catch (error) { return jsonError(error); }
}
