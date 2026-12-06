import { authenticate, getAdmin, jsonError, requireWorkspaceMember } from "@/lib/integrations";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const user = await authenticate(request), url = new URL(request.url);
    const workspaceId = url.searchParams.get("workspaceId") || "";
    const phone = (url.searchParams.get("phone") || "").replace(/\D/g, "");
    if (!workspaceId || !phone) return Response.json({ error: "Workspace and phone number are required." }, { status: 400 });
    await requireWorkspaceMember(user.id, workspaceId);
    const { data, error } = await getAdmin().from("integration_messages").select("id,direction,contact_phone,contact_name,message_text,status,created_at").eq("workspace_id", workspaceId).eq("provider", "whatsapp").ilike("contact_phone", `%${phone.slice(-10)}%`).order("created_at", { ascending: true }).limit(100);
    if (error) throw error;
    return Response.json({ messages: data || [] });
  } catch (error) { return jsonError(error); }
}
