import KelokeTone,{incomingTone} from './KelokeTone';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';

export function isKelokeAndroid() {
  return typeof window !== 'undefined' && navigator.userAgent.includes('KelokeAtencionAndroid/')
    && !!window.KelokeAndroid?.postMessage;
}

// Mount only in signed-in admin WhatsApp. No JWT passes through the native bridge.
export default function KelokeAndroidAlerts({ user }) {
  const [status,setStatus]=useState('off');
  const device=useRef(null);
  const ready=isKelokeAndroid() && user?.role==='admin';
  useEffect(()=>{
    if(!ready) return;
    const bridge=window.KelokeAndroid;
    let alive=true;
    let toggled=false;
    async function receive(event) {
      let payload;
      try {payload=JSON.parse(event.data);} catch {return;}
      if(!alive) return;
      if(payload.state!=='device'){
        setStatus(toggled ? payload.state : payload.state==='firebase_pending' ? 'firebase_pending':'off'); return;
      }
      const {registrationToken,previews}=payload;
      if(typeof registrationToken!=='string')return;
      device.current=registrationToken;
      const {data,error}=await supabase.functions.invoke('keloke-android-alerts',{
        body:{op:'enable',registrationToken,previews:previews===true}
      });
      if(alive)setStatus(error||!data?.ok?'server_failed':'enabled');
    }
    bridge.addEventListener('message',receive);
    const refresh=()=>bridge.postMessage('get-device');
    const enable=()=>{toggled=true;setStatus('busy');bridge.postMessage('enable-notifications');};
    async function disable(){
      const registrationToken=device.current;
      // Disable presentation on this phone immediately, even if it is offline.
      bridge.postMessage('disable-notifications');
      device.current=null;setStatus('off');
      if(registrationToken) await supabase.functions.invoke('keloke-android-alerts',{body:{op:'disable',registrationToken}});
    }
    const disableFromUI=()=>void disable().catch(()=>{});
    window.addEventListener('focus',refresh);
    window.addEventListener('keloke-native-enable',enable);
    window.addEventListener('keloke-native-disable',disableFromUI);
    const revokeBeforeSignOut=(event)=>event.detail?.waitUntil(disable());
    window.addEventListener('keloke-before-sign-out',revokeBeforeSignOut);
    refresh();
    return ()=>{
      alive=false; bridge.removeEventListener('message',receive);
      window.removeEventListener('focus',refresh);
      window.removeEventListener('keloke-native-enable',enable);
      window.removeEventListener('keloke-native-disable',disableFromUI);
      window.removeEventListener('keloke-before-sign-out',revokeBeforeSignOut);
    };
  },[ready,user?.id]);
  useEffect(()=>{
    if(!ready)return;
    const channel=supabase.channel('kw-foreground-'+user.id)
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'whatsapp_messages',filter:'direction=eq.inbound'},()=>incomingTone())
      .subscribe();
    return ()=>{void supabase.removeChannel(channel)};
  },[ready,user?.id]);
  if(!ready)return null;
  return <section className="message-alert-bar" aria-label="Avisos de Android"><KelokeTone/>
    {status==='enabled'?<><span>Notificaciones nativas activadas en este teléfono</span>
      <button onClick={()=>window.dispatchEvent(new Event('keloke-native-disable'))}>Desactivar</button></>:
      <button disabled={status==='busy'||status==='firebase_pending'} onClick={()=>window.dispatchEvent(new Event('keloke-native-enable'))}>
        {status==='busy'?'Registrando teléfono…':'Activar avisos de Android'}
      </button>}
    {status==='permission'&&<span>Permite notificaciones en Ajustes → Apps → Keloke Atención.</span>}
    {status==='firebase_pending'&&<span>Esta compilación no tiene avisos remotos configurados.</span>}
    {status==='token_failed'&&<span>No se pudo registrar. Revisa Google Play Services y la conexión.</span>}
    {status==='server_failed'&&<span>Este teléfono aún no quedó conectado al envío de Keloke.</span>}
  </section>;
}
