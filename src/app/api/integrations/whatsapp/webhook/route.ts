import { createHmac, timingSafeEqual } from "node:crypto";
import { getAdmin } from "@/lib/integrations";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode"), token = url.searchParams.get("hub.verify_token"), challenge = url.searchParams.get("hub.challenge");
  if (mode === "subscribe" && token && token === process.env.META_WEBHOOK_VERIFY_TOKEN && challenge) return new Response(challenge, { status: 200 });
  return new Response("Forbidden", { status: 403 });
}
export async function POST(request: Request) {
  const raw = await request.text();
  const signature = request.headers.get("x-hub-signature-256") || "";
  const secret = process.env.META_APP_SECRET || "";
  if (!secret || !signature.startsWith("sha256=")) return new Response("Unauthorized", { status: 401 });
  const expected = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(signature), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return new Response("Unauthorized", { status: 401 });
  try {
    const payload = JSON.parse(raw);
    for (const entry of payload.entry || []) for (const change of entry.changes || []) {
      const value = change.value || {}, phoneId = value.metadata?.phone_number_id;
      if (!phoneId) continue;
      const { data: integration } = await getAdmin().from("provider_integrations").select("workspace_id").eq("provider", "whatsapp").eq("connected", true).filter("metadata->>phone_number_id", "eq", String(phoneId)).maybeSingle();
      if (!integration) continue;
      for (const message of value.messages || []) {
        const contact = (value.contacts || []).find((c: any) => c.wa_id === message.from);
        const text = message.text?.body || (message.type === "button" ? message.button?.text : `[${message.type} message]`);
        await getAdmin().from("integration_messages").upsert({ workspace_id: integration.workspace_id, provider: "whatsapp", direction: "inbound", contact_phone: message.from, contact_name: contact?.profile?.name || null, message_text: text, provider_message_id: message.id, status: "received", raw_payload: message }, { onConflict: "provider_message_id" });
        const normalized = String(message.from).replace(/\D/g, "");
        const { data: lead } = await getAdmin().from("leads").select("id").eq("workspace_id", integration.workspace_id).ilike("phone", `%${normalized.slice(-10)}%`).limit(1).maybeSingle();
        if (lead) await getAdmin().from("lead_activities").insert({ workspace_id: integration.workspace_id, lead_id: lead.id, kind: "message", body: `WhatsApp message from +${normalized}: ${text}` });
      }
    }
    return Response.json({ received: true });
  } catch { return new Response("Webhook processing failed", { status: 500 }); }
}
