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

const types: Record<string,string> = {
  "image/jpeg":"image", "image/png":"image", "video/mp4":"video", "video/3gpp":"video",
  "audio/mpeg":"audio", "audio/mp4":"audio", "audio/aac":"audio", "audio/amr":"audio", "audio/ogg":"audio",
  "application/pdf":"document", "text/plain":"document",
  "application/msword":"document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document":"document",
  "application/vnd.ms-excel":"document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":"document",
  "application/vnd.ms-powerpoint":"document", "application/vnd.openxmlformats-officedocument.presentationml.presentation":"document",
};
const graphRoot = `https://graph.facebook.com/${graphVersion}`;
const maxBytes = 16 * 1024 * 1024;
const mimeByExtension: Record<string, string> = {
  jpg:"image/jpeg", jpeg:"image/jpeg", png:"image/png", mp4:"video/mp4", "3gp":"video/3gpp",
  mp3:"audio/mpeg", m4a:"audio/mp4", aac:"audio/aac", amr:"audio/amr", ogg:"audio/ogg", opus:"audio/ogg",
  pdf:"application/pdf", txt:"text/plain", doc:"application/msword", docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls:"application/vnd.ms-excel", xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt:"application/vnd.ms-powerpoint", pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
function supportedMime(file: File): string {
  const reported = file.type.toLowerCase().split(";")[0].trim();
  if (Object.hasOwn(types, reported)) return reported;
  if (reported === "image/jpg") return "image/jpeg";
  if (reported === "audio/x-m4a") return "audio/mp4";
  if (reported === "application/ogg") return "audio/ogg";
  if (reported && reported !== "application/octet-stream" && reported !== "binary/octet-stream") return "";
  const ext = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  return Object.hasOwn(mimeByExtension, ext) ? mimeByExtension[ext] : "";
}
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

    const multipart = req.headers.get("content-type")?.startsWith("multipart/form-data") ?? false;
    const contentLength = Number(req.headers.get("content-length") ?? 0);
    if (contentLength > maxBytes + 16384) return fail(413,"file_size");
    const form = multipart ? await req.formData().catch(() => null) : null;
    const input = multipart ? { phone: form?.get("phone"), op: "media" } : await req.json().catch(() => null);
    const file = form?.get("file");
    const mime = file instanceof File ? supportedMime(file) : "";
    const type = Object.hasOwn(types,mime) ? types[mime] : "";
    const name = file instanceof File ? file.name.replace(/[\u0000-\u001f/\\]/g,"_").slice(0,150) : "";
    const caption = String(form?.get("caption") ?? "").trim().slice(0,1024);
    if (multipart && (!(file instanceof File) || !type || !file.size)) return fail(400,"file_type");
    if (file instanceof File && file.size > (type === "image" ? 5 * 1024 * 1024 : maxBytes)) return fail(413,"file_size");
    const contact = typeof input?.phone === "string" ? input.phone : "";
    const to = contact.replace(/\D/g, "");
    const body = typeof input?.message === "string" ? input.message.trim() : "";
    if (!/^[0-9+ ()-]{7,24}$/.test(contact) || !/^\d{7,15}$/.test(to)) return fail(400, "invalid");
    const op = input?.op ?? "send";
    if (!["send", "status", "take", "resume", "media", "list_templates", "template"].includes(op)) return fail(400, "invalid");
    if (op === "media" && !multipart) return fail(400,"file_type");
    if (op === "send" && (!body || body.length > 4096)) return fail(400, "invalid");

    const { data: history, error: historyErr } = await db.from("whatsapp_messages")
      .select("contact_name,created_at,timestamp").eq("phone_number", contact).eq("direction", "inbound")
      .order("timestamp",{ascending:false,nullsFirst:false}).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (historyErr) return fail(503, "unavailable");
    if (!history) return fail(404, "unknown_chat");

    const lastInbound = Date.parse(history.timestamp || history.created_at);
    const until = Number.isFinite(lastInbound) ? lastInbound+86400000 : 0;
    if (op === "status") {
      const { data, error } = await db.from("whatsapp_chat_handoff").select("paused").eq("phone_number", to).maybeSingle();
      if (error) return fail(503, "unavailable");
      return json(200,{ ok: true, paused: Boolean(data?.paused), until, serverTime:Date.now() });
    }
    if (op === "take" || op === "resume") {
      const paused = op === "take";
      const { error } = await db.from("whatsapp_chat_handoff").upsert({ phone_number: to, paused, changed_at: new Date().toISOString() });
      if (error) return fail(503, "unavailable");
      return json(200,{ ok: true, paused });
    }
    const templateOp=op==="list_templates" || op==="template";
    if (!templateOp && Date.now()>=until) return json(409,{ok:false,code:"window",until});

    const { data: connections, error: connErr } = await db.from("social_connections")
      .select("phone_number_id,access_token,waba_id").eq("platform", "whatsapp").eq("is_active", true).limit(2);
    if (connErr) return fail(503, "unavailable");
    const connection = connections?.[0];
    if (connections?.length !== 1 || !/^\d+$/.test(connection?.phone_number_id ?? "") || !connection?.access_token) {
      return fail(503, "connection");
    }

    let firstName="";
    let chosen:{name:string;language:string;text:string;category:string}|undefined;
    if(templateOp){
      if(!/^\d+$/.test(connection.waba_id||""))return fail(503,"connection");
      const list:{name:string;language:string;text:string;category:string}[]=[];
      let cursor="";
      try{
        for(let i=0;i<5;i++){
          const params=new URLSearchParams({fields:"name,status,language,category,components",limit:"100"});
          if(cursor)params.set("after",cursor);
          const res=await fetch(graphRoot+"/"+connection.waba_id+"/message_templates?"+params,{
            headers:{authorization:"Bearer "+connection.access_token},signal:AbortSignal.timeout(6000)
          });
          const parsed=await res.json();
          if(!res.ok||!Array.isArray(parsed.data))return fail(502,"templates_unavailable");
          for(const t of parsed.data){
            if(t.status!=="APPROVED"||!["UTILITY","MARKETING"].includes(t.category)||["hello_world","keloke_test_message"].includes(t.name))continue;
            const parts=t.components;
            if(!Array.isArray(parts)||parts.length!==1||parts[0].type!=="BODY")continue;
            const text=parts[0].text;
            if(typeof text!=="string"||!text.trim())continue;
            if(text.includes("{{")&&(t.name!=="keloke_demo"||!text.includes("{{1}}")||text.replace("{{1}}","").includes("{{")))continue;
            list.push({name:t.name,language:t.language,text,category:t.category});
          }
          cursor=parsed.paging?.cursors?.after;
          if(!parsed.paging?.next||!cursor)break;
        }
      }catch{return fail(502,"templates_unavailable")}
      const {data:permission,error:lookupError}=await db.from("keloke_address_book").select("marketing").eq("phone_number",contact).maybeSingle();
      if(lookupError)return fail(503,"unavailable");
      const marketing=permission?.marketing??"pending";
      if(op==="list_templates")return json(200,{ok:true,templates:list,marketing});
      chosen=list.find(t=>t.name===input.name&&t.language===input.language&&t.text===input.text&&t.category===input.category);
      if(!chosen||input.confirmed!==true||input.replyTo)return fail(400,"invalid_template");
      if(chosen.text.includes("{{1}}")){
        firstName=typeof input.firstName==="string"?input.firstName.trim():"";
        if(!/^[\p{L}][\p{L}\p{M} '’-]{0,39}$/u.test(firstName))return fail(400,"invalid_template");
      }
      if(marketing==="withdrawn"||(chosen.category==="MARKETING"&&marketing!=="granted"))return fail(403,"permission");
    }

    const replyTo = multipart ? form?.get("replyTo") : input?.replyTo;
    if (replyTo != null) {
      if (typeof replyTo !== "string" || !replyTo.length || replyTo.length > 512) return fail(400,"invalid");
      const { data: parent,error } = await db.from("whatsapp_messages").select("id")
        .eq("phone_number",contact).eq("whatsapp_message_id",replyTo).maybeSingle();
      if(error || !parent)return fail(400,"invalid");
    }
    const { error: pauseError } = await db.from("whatsapp_chat_handoff")
      .upsert({ phone_number: to, paused: true, changed_at: new Date().toISOString() });
    if (pauseError) return fail(503, "unavailable");

    let mediaId: string | null = null;
    let storedPath: string | null = null;
    let graphPayload: Record<string, unknown> = { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { body } };
    if (op === "media" && file instanceof File) {
      const data = new FormData();
      data.append("messaging_product","whatsapp");
      data.append("type",mime);
      data.append("file", file.type === mime ? file : file.slice(0, file.size, mime), name || "archivo");
      let uploaded: Response;
      try {
        uploaded = await fetch(`${graphRoot}/${connection.phone_number_id}/media`, {
          method:"POST", headers:{ authorization:`Bearer ${connection.access_token}` },
          body:data, signal:AbortSignal.timeout(20_000),
        });
      } catch { return fail(502,"upload"); }
      const graphMedia = await uploaded.json().catch(() => null);
      if (!uploaded.ok || !graphMedia?.id) {
        if (uploaded.status === 401 || Number(graphMedia?.error?.code) === 190) return fail(502,"meta_auth");
        return fail(502,"upload");
      }
      mediaId = String(graphMedia.id);
      const media: Record<string,unknown> = { id:mediaId };
      if (type === "document") media.filename = name || "archivo";
      if (caption && type !== "audio") media.caption = caption;
      graphPayload = { messaging_product:"whatsapp", recipient_type:"individual", to, type, [type]:media };
    }

    if(chosen)graphPayload={messaging_product:"whatsapp",recipient_type:"individual",to,type:"template",template:{name:chosen.name,language:{code:chosen.language},...(firstName?{components:[{type:"body",parameters:[{type:"text",text:firstName}]}]}:{})}};
    if(replyTo)graphPayload.context = { message_id:replyTo };
    let graph: Response;
    try {
      graph = await fetch(`${graphRoot}/${connection.phone_number_id}/messages`, {
        method: "POST",
        headers: { authorization: `Bearer ${connection.access_token}`, "content-type": "application/json" },
        body: JSON.stringify(graphPayload),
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
    if (op === "media" && file instanceof File) {
      const path = `outgoing/${crypto.randomUUID()}`;
      try {
        const { error: archiveError } = await db.storage.from("keloke-wa-private").upload(path,file,{contentType:mime});
        if (!archiveError) storedPath = path;
      } catch { /* Meta already accepted the file; do not ask the operator to resend. */ }
    }
    const content = chosen ? chosen.text.replace("{{1}}",firstName) : op === "media" ? (caption || "") : body;
    const { error: saveError } = await db.from("whatsapp_messages").insert({
      phone_number: contact, to_number: to, contact_name: history.contact_name,
      message: content, message_content: content, direction: "outbound",
      status: "sent", message_type: op === "media" ? type : "text", is_read: true, whatsapp_message_id: waId,
      platform_response: { ...result, reply_source:"manual", ...(chosen?{template_name:chosen.name,template_language:chosen.language}:{}), keloke_reply_to:replyTo||null, keloke_private_media:storedPath },
      ...(op === "media" && file instanceof File ? { media_id:mediaId, media_filename:name || "archivo", media_mime_type:mime, media_size:file.size } : {}),
    });
    if (saveError) console.error("Manual reply accepted but history insert failed", saveError.code);
    return json(200, { ok: true, saved: !saveError, archived: op !== "media" || Boolean(storedPath) });
  } catch {
    return fail(500, "unavailable");
  }
});
