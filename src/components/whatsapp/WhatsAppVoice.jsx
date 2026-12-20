import React,{useState,useRef,useEffect} from 'react';
import {supabase} from '../../lib/supabase';
import {incomingTone} from './KelokeTone';

async function signal(id,action,sdp){
 const {data,error}=await supabase.functions.invoke('keloke-voice',{body:{id,action,sdp}});
 if(error||!data)throw Error('No se pudo completar la acción en WhatsApp.');
 return data;
}
export default function WhatsAppVoice(){
 const [call,setCall]=useState(null),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[mute,setMute]=useState(false);
 const session=useRef(null),audio=useRef(null),locked=useRef(false);
 function stop(){
  const s=session.current;session.current=null;
  if(s){clearTimeout(s.timeout);s.pc?.close();s.stream?.getTracks().forEach(t=>t.stop())}
  if(audio.current)audio.current.srcObject=null;
  setMute(false);setCall(null)
 }
 useEffect(()=>{
  let disposed=false,timer,round=0;
  async function check(){
   const n=++round;
   try{
    if(locked.current)return;
    const {data,error}=await supabase.rpc('keloke_incoming_voice');
    if(disposed||locked.current||n!==round||error)return;
    const s=session.current;
    if(s&&data?.id!==s.id){stop();setNote("La llamada terminó.")}
    if(data?.state==='ringing'||(session.current&&data?.id===session.current.id))setCall(data);
    else setCall(null)
   }catch{}finally{if(!disposed&&n===round)timer=setTimeout(check,2500)}
  }
  function leave(){const s=session.current;if(s?.claimed)signal(s.id,'terminate').catch(()=>{});stop()}
  check();window.addEventListener('pagehide',leave);
  return()=>{disposed=true;clearTimeout(timer);window.removeEventListener('pagehide',leave);leave()}
 },[]);
 useEffect(()=>{
  if(!call||call.state!=='ringing'||busy)return;
  incomingTone();const t=setInterval(()=>incomingTone(),3300);
  const expiry=setTimeout(()=>setCall(null),Math.max(0,Date.parse(call.expires)-Date.now()));
  return()=>{clearInterval(t);clearTimeout(expiry)}
 },[call?.id,call?.state,busy]);
 async function act(action){
  if(locked.current||!call)return;
  locked.current=true;setBusy(true);setNote('');
  const id=call.id;
  try{
   if(action!=='claim'){try{await signal(id,action)}finally{stop()}return}
   const s={id};session.current=s;
   const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
   if(session.current!==s){stream.getTracks().forEach(t=>t.stop());return}
   s.stream=stream;
   const {offer}=await signal(id,'claim');s.claimed=true;
   if(session.current!==s){await signal(id,'terminate');return}
   const pc=s.pc=new RTCPeerConnection();
   pc.ontrack=({track})=>{
    if(session.current!==s||!audio.current)return;
    audio.current.srcObject=new MediaStream([track]);
    audio.current.play().catch(()=>setNote('Pulsa Escuchar para activar el audio.'))
   };
   pc.onconnectionstatechange=()=>{
    if(session.current!==s)return;
    if(pc.connectionState==='connected'){clearTimeout(s.timeout);setNote('En línea')}
    if(pc.connectionState==='failed'){stop();setNote('Se perdió la conexión.');signal(id,'terminate').catch(()=>{})}
   };
   await pc.setRemoteDescription({type:'offer',sdp:offer});
   pc.addTrack(stream.getAudioTracks()[0],stream);
   await pc.setLocalDescription(await pc.createAnswer());
   if(pc.iceGatheringState!=='complete')await new Promise(resolve=>{
    const t=setTimeout(resolve,2200);
    pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(t);resolve()}}
   });
   if(session.current!==s)return;
   await signal(id,'accept',pc.localDescription.sdp);
   if(session.current!==s)return;
   setCall({...call,state:'live'});
   if(pc.connectionState!=='connected')s.timeout=setTimeout(()=>{
    if(session.current===s&&pc.connectionState!=='connected'){stop();signal(id,'terminate').catch(()=>{});setNote('No se pudo conectar el audio.')}
   },18000)
  }catch(e){
   const s=session.current;if(s?.claimed)signal(id,'terminate').catch(()=>{});
   stop();setNote(e.name==='NotAllowedError'?'Permite el micrófono para contestar.':'No se pudo completar la llamada. Revisa el micrófono y la conexión.')
  }finally{locked.current=false;setBusy(false)}
 }
 const live=call?.state==='live';
 const button={border:0,borderRadius:24,padding:'11px 16px',fontWeight:650,color:'white',background:'#196956',cursor:'pointer'};
 return <><audio ref={audio} autoPlay playsInline/>
 {(call||note)&&<aside role="dialog" aria-label="Llamada de WhatsApp" style={{position:'fixed',top:'calc(12px + env(safe-area-inset-top))',left:'50%',transform:'translateX(-50%)',zIndex:2147483645,background:'#082d29',color:'white',borderRadius:22,boxShadow:'0 8px 38px #0005',width:'min(94vw,380px)',padding:20,textAlign:'center'}}>
 <strong>{live?'WhatsApp · Voz':call?'Llamada entrante de WhatsApp':'WhatsApp'}</strong>
 {call?.caller&&<div>+{call.caller}</div>}
 <div role="status" style={{margin:'8px 0'}}>{busy?'Procesando…':note||(live?'Conectando audio…':'')}</div>
 <div style={{display:'flex',flexWrap:'wrap',gap:8,justifyContent:'center'}}>
 {call&&!live&&<button style={button} disabled={busy} onClick={()=>act('claim')}>Contestar</button>}
 {live&&<><button style={button} onClick={()=>{const t=session.current?.stream?.getAudioTracks()[0];if(t){t.enabled=!t.enabled;setMute(!t.enabled)}}}>{mute?'Activar micrófono':'Silenciar'}</button>
 <button style={button} onClick={()=>audio.current.play().then(()=>setNote('En línea')).catch(()=>setNote('Audio bloqueado'))}>Escuchar</button></>}
 {call?<button style={{...button,background:'#bc3544'}} disabled={busy} onClick={()=>act(live?'terminate':'reject')}>{live?'Colgar':'Rechazar'}</button>:<button style={button} onClick={()=>setNote('')}>Cerrar</button>}
 </div></aside>}</>
}