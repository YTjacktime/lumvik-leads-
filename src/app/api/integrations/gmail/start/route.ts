import { createHmac, randomBytes } from "node:crypto";
import { authenticate, jsonError, requireWorkspaceMember } from "@/lib/integrations";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const user = await authenticate(request), body = await request.json(), workspaceId = String(body.workspaceId || "");
    if (!workspaceId) return Response.json({ error: "Workspace is required." }, { status: 400 });
    await requireWorkspaceMember(user.id, workspaceId);
    const clientId = process.env.GOOGLE_CLIENT_ID, secret = process.env.INTEGRATION_STATE_SECRET;
    // Derive the redirect URI from the exact host receiving this request so the
    // authorization request and callback token exchange cannot use different domains.
    const redirect = new URL("/api/integrations/gmail/callback", request.url).toString();
    if (!clientId || !secret) throw new Error("Google OAuth environment variables are not configured yet.");
    const payload = Buffer.from(JSON.stringify({ userId: user.id, workspaceId, nonce: randomBytes(16).toString("hex"), exp: Date.now() + 10 * 60 * 1000 })).toString("base64url");
    const signature = createHmac("sha256", secret).update(payload).digest("base64url");
    const state = payload + "." + signature;
    const params = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: "code", access_type: "offline", prompt: "consent", include_granted_scopes: "true", scope: "openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.send", state });
    return Response.json({ url: "https://accounts.google.com/o/oauth2/v2/auth?" + params.toString() });
  } catch (error) { return jsonError(error); }
}
