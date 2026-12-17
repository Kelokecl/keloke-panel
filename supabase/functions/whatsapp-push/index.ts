import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } });
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, x-client-info, content-type",
  "cache-control": "no-store",
};
const json = (code: number, body: Record<string, unknown>) => Response.json(body, { status: code, headers: cors });
const ok = (body = {}) => json(200, { ok: true, ...body });
const err = (status: number, code: string) => json(status, { ok: false, code });
function sameSecret(a: string, b?: string) {
  if (!b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function endpointOK(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 2048) return false;
  try {
    const url = new URL(endpoint);
    return url.origin === "https://fcm.googleapis.com" && !url.username && !url.password &&
      !url.search && !url.hash && /^\/fcm\/send\/[A-Za-z0-9:_-]+$/.test(url.pathname);
  } catch { return false; }
}
const priority = (type: string, content: string) => type !== "text" ||
  /\b(stock|disponibilidad|inventario|disponibles?|garant[ií]a|factura|cotizaci[oó]n|reclamo|proveedor|mayorista|urgente)\b|cu[aá]nt[oa]s?\s+(tienen|hay|quedan)|hablar\s+con/i.test(content);
async function config(): Promise<Record<string, string>> {
  const { data, error } = await db.rpc("whatsapp_push_config");
  if (error) throw error;
  return Object.fromEntries((data || []).map((x: { name: string; value: string }) => [x.name, x.value]));
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return err(405, "method");
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body.op !== "string") return err(400, "invalid");
    if (body.op === "deliver") {
      const { keloke_push_hook, keloke_push_private, keloke_push_public } = await config();
      if (!keloke_push_hook || typeof body.id !== "string" || !/^\d{1,19}$/.test(body.id) ||
          typeof body.sent_at !== "string" || !/^\d{10}$/.test(body.sent_at) ||
          Math.abs(Date.now() / 1000 - Number(body.sent_at)) > 90) return err(401, "hook");
      const encoder = new TextEncoder();
      const key = await crypto.subtle.importKey("raw", encoder.encode(keloke_push_hook), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const signed = await crypto.subtle.sign("HMAC", key, encoder.encode(body.id + ":" + body.sent_at));
      const proof = Array.from(new Uint8Array(signed), b => b.toString(16).padStart(2, "0")).join("");
      if (!sameSecret(req.headers.get("x-keloke-proof") ?? "", proof)) return err(401, "hook");
      const { data: inbound, error: msgError } = await db.from("whatsapp_messages")
        .select("direction,message_type,message_content,created_at").eq("id", body.id).maybeSingle();
      if (msgError) throw msgError;
      if (!inbound || inbound.direction !== "inbound" || Date.now() - Date.parse(inbound.created_at) > 300000) return ok({ sent: 0 });
      const { data: admins, error: adminError } = await db.from("users").select("id").eq("role","admin").eq("is_active",true);
      if (adminError) throw adminError;
      if (!admins?.length) return ok({ sent: 0 });
      const { data: devices, error: deviceError } = await db.from("whatsapp_push_devices")
        .select("user_id,endpoint,public_key,auth_secret").in("user_id", admins.map(a => a.id));
      if (deviceError) throw deviceError;
      const targets = (devices || []).filter(d => endpointOK(d.endpoint));
      if (!targets.length) return ok({ sent: 0 });
      const { data: claimed, error: claimError } = await db.from("whatsapp_push_dispatch")
        .upsert({ message_id: body.id }, { onConflict: "message_id", ignoreDuplicates: true }).select("message_id");
      if (claimError) throw claimError;
      if (!claimed?.length) return ok({ sent: 0, duplicate: true });
      const outcomes = await Promise.all(targets.map(async (d) => {
        try {
          await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.public_key, auth: d.auth_secret } },
            JSON.stringify({ id: body.id, priority: priority(inbound.message_type, inbound.message_content ?? "") }),
            { TTL: 300, urgency: "high", timeout: 5000, vapidDetails: {
              subject: "https://keloke-panel.vercel.app", publicKey: keloke_push_public, privateKey: keloke_push_private,
            } });
          return true;
        } catch (e) {
          const status = (e as { statusCode?: number })?.statusCode;
          if (status === 404 || status === 410) await db.from("whatsapp_push_devices").delete().eq("user_id", d.user_id).eq("endpoint", d.endpoint);
          console.warn("WhatsApp push not accepted", status ?? "transport");
          return false;
        }
      }));
      const sent = outcomes.filter(Boolean).length;
      if (sent) await db.from("whatsapp_push_dispatch").update({ outcome:"accepted", accepted_devices:sent }).eq("message_id",body.id);
      else await db.from("whatsapp_push_dispatch").delete().eq("message_id",body.id).eq("outcome","trying");
      console.log("Keloke push dispatch", { accepted: sent, total: outcomes.length });
      return ok({ sent });
    }
    const jwt = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!jwt) return err(401,"session");
    const { data: auth, error: authError } = await db.auth.getUser(jwt);
    if (authError || !auth.user) return err(401, "session");
    const uid = auth.user.id;
    const { data: profile, error: roleError } = await db.from("users").select("role,is_active").eq("id",uid).maybeSingle();
    if (roleError) throw roleError;
    if (profile?.role !== "admin" || !profile.is_active) return err(403, "role");
    if (body.op === "key") {
      const { keloke_push_public } = await config();
      if (!keloke_push_public) return err(503,"unconfigured");
      return ok({ publicKey: keloke_push_public });
    }
    const endpoint = body.subscription?.endpoint ?? body.endpoint;
    if (!endpointOK(endpoint)) return err(400, "unsupported_browser");
    if (body.op === "status" || body.op === "test") {
      const { data: device, error } = await db.from("whatsapp_push_devices")
        .select("public_key,auth_secret").eq("user_id",uid).eq("endpoint",endpoint).maybeSingle();
      if (error) throw error;
      if (body.op === "status") return ok({ active: Boolean(device) });
      if (!device) return err(409, "device_missing");
      const { keloke_push_private, keloke_push_public } = await config();
      try {
        await webpush.sendNotification({ endpoint, keys: { p256dh:device.public_key, auth:device.auth_secret } },
          JSON.stringify({test:true}), { TTL:90, urgency:"high", timeout:5000, vapidDetails: {
            subject:"https://keloke-panel.vercel.app", publicKey:keloke_push_public, privateKey:keloke_push_private,
          } });
        return ok({ accepted: true });
      } catch (e) {
        const status = (e as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) {
          await db.from("whatsapp_push_devices").delete().eq("user_id",uid).eq("endpoint",endpoint);
          return err(409,"device_expired");
        }
        return err(503,"test_not_accepted");
      }
    }
    if (body.op === "subscribe") {
      const { p256dh, auth } = body.subscription?.keys ?? {};
      if (typeof p256dh !== "string" || !/^B[A-Za-z0-9_-]{86}$/.test(p256dh) ||
          typeof auth !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(auth)) return err(400, "invalid_keys");
      const { error } = await db.from("whatsapp_push_devices").upsert({
        user_id: uid, endpoint, public_key: p256dh, auth_secret: auth, updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      return ok();
    }
    if (body.op === "unsubscribe") {
      const { error } = await db.from("whatsapp_push_devices").delete().eq("user_id",uid).eq("endpoint",endpoint);
      if (error) throw error;
      return ok();
    }
    return err(400,"invalid");
  } catch {
    return err(503,"unavailable");
  }
});
