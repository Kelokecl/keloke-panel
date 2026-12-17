import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const url = Deno.env.get("SUPABASE_URL")!;
const graphVersion = Deno.env.get("WA_GRAPH_VERSION") || "v24.0";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
  "cache-control": "no-store",
};
const json = (status: number, data: Record<string, unknown>) =>
  Response.json(data, { status, headers: cors });
const fail = (status: number, code: string) => json(status, { ok: false, code });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return fail(405, "method");
  const jwt = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!jwt) return fail(401, "session");
  try {
    const { data: auth, error: authError } = await db.auth.getUser(jwt);
    if (authError || !auth.user) return fail(401, "session");
    const { data: profile, error: roleError } = await db.from("users")
      .select("role,is_active").eq("id", auth.user.id).maybeSingle();
    if (roleError) return fail(503, "unavailable");
    if (!profile?.is_active || profile.role !== "admin") return fail(403, "role");

    const input = await req.json().catch(() => null);
    const contact = typeof input?.phone === "string" ? input.phone : "";
    const to = contact.replace(/\D/g, "");
    const body = typeof input?.message === "string" ? input.message.trim() : "";
    if (!/^[0-9+ ()-]{7,24}$/.test(contact) || !/^\d{7,15}$/.test(to)) return fail(400, "invalid");
    const op = input?.op ?? "send";
    if (!["send", "status", "take", "resume"].includes(op)) return fail(400, "invalid");
    if (op === "send" && (!body || body.length > 4096)) return fail(400, "invalid");

    const { data: history, error: historyErr } = await db.from("whatsapp_messages")
      .select("contact_name,created_at,timestamp").eq("phone_number", contact).eq("direction", "inbound")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (historyErr) return fail(503, "unavailable");
    if (!history) return fail(404, "unknown_chat");

    if (op === "status") {
      const { data, error } = await db.from("whatsapp_chat_handoff").select("paused").eq("phone_number", to).maybeSingle();
      if (error) return fail(503, "unavailable");
      return json(200,{ ok: true, paused: Boolean(data?.paused) });
    }
    if (op !== "send") {
      const paused = op === "take";
      const { error } = await db.from("whatsapp_chat_handoff").upsert({ phone_number: to, paused, changed_at: new Date().toISOString() });
      if (error) return fail(503, "unavailable");
      return json(200,{ ok: true, paused });
    }
    const lastInbound = Date.parse(history.timestamp || history.created_at);
    if (!Number.isFinite(lastInbound) || Date.now() - lastInbound >= 86_400_000) return fail(409, "window");

    const { data: connections, error: connErr } = await db.from("social_connections")
      .select("phone_number_id,access_token").eq("platform", "whatsapp").eq("is_active", true).limit(2);
    if (connErr) return fail(503, "unavailable");
    const connection = connections?.[0];
    if (connections?.length !== 1 || !/^\d+$/.test(connection?.phone_number_id ?? "") || !connection?.access_token) {
      return fail(503, "connection");
    }

    const { error: pauseError } = await db.from("whatsapp_chat_handoff")
      .upsert({ phone_number: to, paused: true, changed_at: new Date().toISOString() });
    if (pauseError) return fail(503, "unavailable");

    let graph: Response;
    try {
      graph = await fetch(`https://graph.facebook.com/${graphVersion}/${connection.phone_number_id}/messages`, {
        method: "POST",
        headers: { authorization: `Bearer ${connection.access_token}`, "content-type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { body } }),
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      return fail(502, "uncertain");
    }
    const result = await graph.json().catch(() => null);
    if (!graph.ok) {
      const code = Number(result?.error?.code);
      console.warn("Meta manual reply rejected", { status: graph.status, code });
      if (graph.status === 401 || code === 190) return fail(502, "meta_auth");
      if (code === 131047) return fail(409, "window");
      if (graph.status >= 500) return fail(502, "uncertain");
      return fail(502, "rejected");
    }

    const waId = result?.messages?.[0]?.id;
    if (!waId) return fail(502, "uncertain");
    const { error: saveError } = await db.from("whatsapp_messages").insert({
      phone_number: contact, to_number: to, contact_name: history.contact_name,
      message: body, message_content: body, direction: "outbound",
      status: "sent", message_type: "text", is_read: true, whatsapp_message_id: waId,
      platform_response: result,
    });
    if (saveError) console.error("Manual reply accepted but history insert failed", saveError.code);
    return json(200, { ok: true, saved: !saveError });
  } catch {
    return fail(500, "unavailable");
  }
});
