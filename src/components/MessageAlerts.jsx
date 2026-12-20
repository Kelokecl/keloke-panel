import {createPortal} from 'react-dom';
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useWhatsAppPush } from './useWhatsAppPush';
import KelokeAndroidAlerts, { isKelokeAndroid } from './whatsapp/KelokeAndroidAlerts';

import KelokeTone,{incomingTone} from './whatsapp/KelokeTone';
const channels = new Set(['instagram']);
export default function MessageAlerts() {
  const { user } = useAuth();
  return isKelokeAndroid() ? <KelokeAndroidAlerts user={user} /> : <BrowserMessageAlerts />;
}

function BrowserMessageAlerts() {
  const { user } = useAuth();
  const push = useWhatsAppPush(user?.role === 'admin' ? user.id : null);
  const [downloadStatus,setDownloadStatus]=useState('');
  async function downloadAndroid() {
    setDownloadStatus('Preparando descarga…');
    const options={body:{op:'download'}};
    try {
      const {data,error}=await supabase.functions.invoke('keloke-android-download',options);
      if(error||!data?.ok) throw new Error('No disponible');
      const url=new URL(data.url);
      if(url.origin!=='https://ggqsgkaeopvbsultjgvt.supabase.co' || !url.pathname.startsWith('/storage/v1/object/sign/keloke-android-releases/')) throw new Error('URL inválida');
      const a=document.createElement('a');
      a.href=url.href; a.download='Keloke_Atencion.apk'; a.rel='noopener';
      document.body.appendChild(a); a.click(); a.remove();
      setDownloadStatus('');
    } catch { setDownloadStatus('No pude iniciar la descarga. Vuelve a intentarlo.'); }
  }
  const [notice, setNotice] = useState(null);
  useEffect(()=>{
    if(!notice)return;
    const timeout=setTimeout(()=>setNotice(null),5000);
    return ()=>clearTimeout(timeout);
  },[notice]);
  const seen = useRef(new Set());
  useEffect(() => {
    if (!user || user.role !== 'admin') return;
    let active = true;
    let polling = false;
    const started = Date.now();
    const startedIso = new Date(started).toISOString();
    const notify = async (title, target, key) => {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
      try {
        if ('serviceWorker' in navigator) {
          const worker = await navigator.serviceWorker.getRegistration('/keloke-alerts/');
          if (worker?.active && active) {
            await worker.showNotification(title, { body: 'Abre Keloke para revisarlo.', tag: key, data: { target } });
            return;
          }
        }
        if (!active) return;
        const notification = new Notification(title, { body: 'Abre Keloke para revisarlo.', tag: key });
        notification.onclick = () => { window.focus(); window.location.assign(target); notification.close(); };
      } catch { /* Keep the in-panel alert when desktop notifications are unavailable. */ }
    };

    const publish = (title, target, key, desktop = true) => {
      if (seen.current.has(key)) return;
      seen.current.add(key);
      if (seen.current.size > 500) seen.current.delete(seen.current.values().next().value);
      if(key.startsWith("keloke-wa-")) incomingTone();
      setNotice({ title, target });
      if (desktop) void notify(title, target, key);
    };

    const announceWhatsApp = row => {
      if (active && row?.id != null && row.direction === 'inbound' && Date.parse(row.created_at) >= started) {
        publish('Nuevo mensaje de WhatsApp', `/whatsapp?m=${row.id}`, `keloke-wa-${row.id}`, false);
      }
    };

    const announce = row => {
      if (!active || !channels.has(row.source) || !['message', 'comment', 'email'].includes(row.type) || row.is_read) return;
      const version = row.updated_at || row.created_at;
      if (Date.parse(version) < started) return;
      publish('Nuevo mensaje de Instagram', '/instagram', `keloke-ig-${row.id}:${version}`);
    };
    const poll = async () => {
      if (polling || !active) return;
      polling = true;
      try {
        const [alerts, whatsapp] = await Promise.all([
          supabase.from('dashboard_alerts')
            .select('id,source,type,is_read,created_at,updated_at')
            .eq('is_read', false).in('source', [...channels])
            .gte('updated_at', startedIso).order('updated_at', { ascending: false }).limit(50),
          supabase.from('whatsapp_messages').select('id,direction,created_at')
            .eq('direction', 'inbound').gte('created_at', startedIso)
            .order('created_at', { ascending: false }).limit(50),
        ]);
        if (!alerts.error) (alerts.data || []).slice().reverse().forEach(announce);
        if (!whatsapp.error) (whatsapp.data || []).slice().reverse().forEach(announceWhatsApp);
      } catch { /* Retry on the next interval after a transient connection failure. */ } finally { polling = false; }
    };
    const subscription = supabase.channel(`message-alerts-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dashboard_alerts' }, payload => announce(payload.new))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'whatsapp_messages' }, payload => announceWhatsApp(payload.new))
      .subscribe();
    void poll();
    const interval = setInterval(poll, 15000);
    window.addEventListener('focus', poll);
    return () => { active = false; clearInterval(interval); window.removeEventListener('focus', poll); supabase.removeChannel(subscription); };
  }, [user?.id, user?.role]);
  useEffect(() => {
    if (user?.role === 'admin' && typeof Notification !== 'undefined' && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
      // An isolated worker only delivers notifications; it does not intercept app traffic.
      void navigator.serviceWorker.register('/keloke-notification-worker.js', {
        scope: '/keloke-alerts/',
      }).catch(() => {});
    }
  }, [user?.role, push.state]);
  if (user?.role !== 'admin') return null;
  return <div className="message-alert-bar" aria-label="Alertas de mensajes"><KelokeTone/>
    <button type="button" onClick={downloadAndroid} disabled={downloadStatus==='Preparando descarga…'}>Descargar APK Android</button>
    {downloadStatus&&<span role="status">{downloadStatus}</span>}
    <span>{push.state === 'on' ? 'Avisos de WhatsApp activados en este dispositivo' : 'WhatsApp: recibe avisos aunque cierres la app'}</span>
    {push.supported && <button disabled={push.state === 'busy'} onClick={push.toggle}>
      {push.state === 'on' ? 'Desactivar avisos' : push.state === 'busy' ? 'Configurando…' : push.state === 'stale' ? 'Reactivar avisos de WhatsApp' : 'Activar avisos de WhatsApp'}
    </button>}
    {push.state === 'on' && <button onClick={push.test} disabled={push.testState === 'sending'}>
      {push.testState === 'sending' ? 'Enviando…' : 'Probar aviso'}
    </button>}
    {push.supported && <button onClick={push.localTest} disabled={push.testState === 'sending'}>Prueba local</button>}
    {push.testState === 'local-accepted' && <span role="status">Revisa si «Prueba local · Keloke» aparece al bajar la cortina de notificaciones.</span>}
    {push.testState === 'local-permission' && <span role="alert">El teléfono no permite mostrar avisos. Revisa los permisos de Keloke y Chrome.</span>}
    {push.testState === 'local-failed' && <span role="alert">No se pudo mostrar el aviso local. Cierra y vuelve a abrir la app.</span>}
    {push.testState === 'accepted' && <span role="status">Chrome aceptó el aviso de prueba. Revisa las notificaciones de este equipo.</span>}
    {push.testState === 'failed' && <span role="alert">No se pudo enviar la prueba.</span>}
    {push.state === 'stale' && <span role="status">El registro del dispositivo venció. Reactiva los avisos aquí.</span>}
    {!push.supported && <span>Para avisos fuera de la app, usa Chrome en Android.</span>}
    {push.state === 'denied' && <span role="status">Permite las notificaciones de Keloke en Chrome.</span>}
    {push.state === 'failed' && <span role="alert">No se pudieron activar. Intenta desde Chrome en Android.</span>}
    {notice && createPortal(<div role="status" className="kw-toast fixed z-50 top-2 left-4 bg-emerald-950 text-white rounded-xl p-3"><Link onClick={()=>setNotice(null)} to={notice.target}>{notice.title} · Abrir</Link><button aria-label="Cerrar aviso" onClick={() => setNotice(null)}>×</button></div>,document.body)}
  </div>;
}
