const HOME = "https://ggqsgkaeopvbsultjgvt.supabase.co/functions/v1/keloke-android-alerts";
const aud = "//iam.googleapis.com/projects/881151783034/locations/global/workloadIdentityPools/keloke-vercel/providers/vercel";
const account = "keloke-push@keloke-atencion.iam.gserviceaccount.com";
const fcm = "https://fcm.googleapis.com/v1/projects/keloke-atencion/messages:send";
const tokenScope = "https://www.googleapis.com/auth/firebase.messaging";
let cache;
let pending;
const safeStage = (stage, status) => Object.assign(new Error(stage), { stage, providerStatus: status });
async function bodyJson(r) { return r.json().catch(() => ({})); }
async function mint(assertion) {
  const sts = await fetch("https://sts.googleapis.com/v1/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      audience: aud,
      scope: "https://www.googleapis.com/auth/cloud-platform",
      requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
      subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
      subject_token: assertion,
    }),
    signal: AbortSignal.timeout(4000),
  });
  const exchanged=await bodyJson(sts);
  if (!sts.ok || typeof exchanged.access_token!=="string") throw safeStage("sts",sts.status);
  const mint = await fetch("https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/"+account+":generateAccessToken", {
    method: "POST",
    headers: { authorization: "Bearer "+exchanged.access_token, "content-type": "application/json" },
    body: JSON.stringify({scope:[tokenScope],lifetime:"900s"}),
    signal: AbortSignal.timeout(4000),
  });
  const minted=await bodyJson(mint);
  const expiry=Date.parse(minted.expireTime);
  if (!mint.ok || typeof minted.accessToken!=="string" || !Number.isFinite(expiry)) {
    const reason=minted?.error?.details?.find(d=>d["@type"]==="type.googleapis.com/google.rpc.ErrorInfo")?.reason;
    const stage=reason==="SERVICE_DISABLED"?"iam_disabled":reason==="IAM_PERMISSION_DENIED"?"iam_role_denied":reason==="ACCESS_TOKEN_SCOPE_INSUFFICIENT"?"iam_scope":"iam";
    throw safeStage(stage,mint.status);
  }
  return {token:minted.accessToken,expiry};
}
async function accessToken(assertion) {
  if(cache&&cache.expiry>Date.now()+60000)return cache.token;
  if(!pending)pending=mint(assertion).then(v=>(cache=v)).finally(()=>{pending=undefined;});
  return (await pending).token;
}
export default async function handler(req,res) {
  res.setHeader("X-Keloke-Alerts","android-sound-v1");
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="POST")return res.status(405).json({ok:false});
  const contentType=req.headers["content-type"]||"";
  const length=Number(req.headers["content-length"]||0);
  if(!String(contentType).startsWith("application/json")||length>1024)return res.status(400).json({ok:false});
  let input;
  try {input=typeof req.body==="string"?JSON.parse(req.body):req.body;}catch{return res.status(400).json({ok:false});}
  if(typeof input?.ticket!=="string"||!/^([a-f0-9]{64})$/.test(input.ticket))return res.status(400).json({ok:false});
  const oidc=req.headers["x-vercel-oidc-token"];
  if(typeof oidc!=="string"||oidc.length>10000||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(oidc))
    return res.status(503).json({ok:false,stage:"vercel_oidc"});
  try {
    const redeem=await fetch(HOME,{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({op:"redeem",ticket:input.ticket}),signal:AbortSignal.timeout(3500),
    });
    if(!redeem.ok)return res.status(redeem.status===401?401:502).json({ok:false,stage:"ticket"});
    const {job}=await bodyJson(redeem);
    if(!job || (job.check!==true && (!/^[A-Za-z0-9:_-]{30,1024}$/.test(job.token??"")||job.data?.kind!=="keloke_chat"||!/^\d{1,19}$/.test(job.data?.message_id??""))))
      return res.status(502).json({ok:false,stage:"ticket"});
    // Let Android display background alerts. Keep the bridge payload for foreground and tap.
    // Use the same notification settings in Firebase validation and production.
    const checking = job.check === true;
    const data = checking ? {kind:"validation"} : job.data;
    const preview = !checking && typeof data.sender === "string" && typeof data.snippet === "string";
    const message = {
      ...(checking ? {topic:"keloke_validation_not_sent"} : {token:job.token}),
      data,
      notification:{
        title:preview ? data.sender.slice(0,64) || "Keloke Atención" : "Keloke Atención",
        body:preview ? data.snippet.slice(0,140) || "Nuevo mensaje de WhatsApp" : "Nuevo mensaje de WhatsApp"
      },
      android:{
        priority:"HIGH", ttl:"120s",
        notification:{
          sound:"default", default_vibrate_timings:true, visibility:"PRIVATE",
          tag:checking ? "keloke-validation" : "keloke-chat-"+data.message_id
        }
      }
    };
    const access=await accessToken(oidc);
    const result=await fetch(fcm,{
      method:"POST",headers:{authorization:"Bearer "+access,"content-type":"application/json"},
      body:JSON.stringify({validate_only:job.check===true,message}),signal:AbortSignal.timeout(5000),
    });
    if(!result.ok) {
      const payload=await bodyJson(result);
      const code=payload?.error?.details?.find(d=>d["@type"]==="type.googleapis.com/google.firebase.fcm.v1.FcmError")?.errorCode;
      if(code==="UNREGISTERED"&&job.check!==true)return res.status(200).json({ok:false,gone:true});
      return res.status(502).json({ok:false,stage:"firebase",provider_status:result.status});
    }
    return res.status(200).json({ok:true});
  } catch(e) {
    return res.status(502).json({ok:false,stage:typeof e?.stage==="string"?e.stage:"transport", ...(Number.isInteger(e?.providerStatus)?{provider_status:e.providerStatus}:{})});
  }
}