import { createHmac, timingSafeEqual } from "node:crypto";
import { encryptSecret, getAdmin, requireWorkspaceMember } from "@/lib/integrations";
export const runtime = "nodejs";
export async function GET(request: Request) {
  // Always return the user to the same deployment that received the OAuth callback.
  // This avoids stale or mismatched APP_URL values sending users to a Vercel 404.
  const appUrl = new URL(request.url).origin;
  try {
    const url = new URL(request.url), code = url.searchParams.get("code"), state = url.searchParams.get("state"), secret = process.env.INTEGRATION_STATE_SECRET;
    if (!code || !state || !secret) throw new Error("Google authorization was incomplete.");
    const [payload, signature] = state.split(".");
    const expected = createHmac("sha256", secret).update(payload).digest("base64url");
    const a = Buffer.from(signature || ""), b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error("Google authorization state is invalid.");
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (decoded.exp < Date.now()) throw new Error("Google authorization expired. Please connect again.");
    await requireWorkspaceMember(decoded.userId, decoded.workspaceId);
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID || "", client_secret: process.env.GOOGLE_CLIENT_SECRET || "", redirect_uri: process.env.GOOGLE_REDIRECT_URI || "", grant_type: "authorization_code" }) });
    const tokens = await tokenResponse.json();
    if (!tokenResponse.ok) throw new Error(tokens.error_description || "Google token exchange failed.");
    const profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: "Bearer " + tokens.access_token } });
    const profile = await profileResponse.json();
    const { error } = await getAdmin().from("provider_integrations").upsert({ workspace_id: decoded.workspaceId, provider: "gmail", connected: true, encrypted_access_token: encryptSecret(tokens.access_token), encrypted_refresh_token: tokens.refresh_token ? encryptSecret(tokens.refresh_token) : null, token_expires_at: new Date(Date.now() + Number(tokens.expires_in || 3600) * 1000).toISOString(), metadata: { email: profile.email || null, connected_by: decoded.userId, connected_at: new Date().toISOString() } }, { onConflict: "workspace_id,provider" });
    if (error) throw error;
    return Response.redirect(appUrl + "/?integration=gmail_connected", 303);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Google connection failed.";
    return Response.redirect(appUrl + "/?integration_error=" + encodeURIComponent(message), 303);
  }
}
