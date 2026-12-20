import KelokeVideo from './KelokeVideo';
import ResumeChat from './ResumeChat';
import { useState, useEffect, useRef, useCallback } from 'react';
import ChatTools from "./ChatTools";
import { Phone, Search, X, Reply, ChevronDown, Copy, MessageCircle, Send, User, Info, Loader, CheckCheck, Check, RefreshCw, ArrowLeft } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import WhatsAppMediaMessage from './WhatsAppMediaMessage';
import WhatsAppVoiceRecorder from './WhatsAppVoiceRecorder';
import WhatsAppFileAttachment from './WhatsAppFileAttachment';

const FETCH_LIMIT = 60;
const drafts = new Map();
const summary = m => (m?.message || m?.media_filename || m?.message_type || '').slice(0,180);
const day = m => {
  const d=new Date(m.created_at);
  const delta=Math.round((new Date().setHours(0,0,0,0)-new Date(d).setHours(0,0,0,0))/86400000);
  return delta===0?'Hoy':delta===1?'Ayer':d.toLocaleDateString('es-CL',{day:'numeric',month:'short',year:'numeric'});};
function mergeRows(before,after){
  const unique=new Map(before.map(m=>[m.id,m]));
  for(const m of after)unique.set(m.id,m);
  return [...unique.values()].sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at)||Number(a.id)-Number(b.id));
}

export default function WhatsAppChatView({ contact, connection, onShowClientInfo, onBack }) {
  const [messages, setMessages] = useState([]);
  const phone=contact?.phone_number;
  const [messageText, setMessageText] = useState(()=>drafts.get(phone)||'');
  const [reply,setReply]=useState(null);
  const [search,setSearch]=useState(null);
  const [live,setLive]=useState(false);
  const [syncError,setSyncError]=useState(false);
  const input=useRef(null), near=useRef(true), version=useRef(0);
  useEffect(()=>{
    if(!phone)return;
    if(messageText)drafts.set(phone,messageText);else drafts.delete(phone);
    if(input.current){input.current.style.height='auto';input.current.style.height=Math.min(input.current.scrollHeight,132)+'px'}
  },[messageText,phone]);
  function insert(value){
    const el=input.current;
    const a=el.selectionStart,b=el.selectionEnd;
    setMessageText(messageText.slice(0,a)+value+messageText.slice(b));
    requestAnimationFrame(()=>{if(input.current===el){el.focus({preventScroll:true});el.setSelectionRange(a+value.length,a+value.length)}});
  }
  const [isSending, setIsSending] = useState(false);
  const [handoff, setHandoff] = useState(null);
  const [changingHandoff, setChangingHandoff] = useState(false);
  const [cutoff,setCutoff]=useState(null),[now,tick]=useState(Date.now),[resume,toggleResume]=useState(false);
  const [blocked,setBlocked]=useState(false);
  const delta=useRef(0);
  const latest=messages.reduce((t,m)=>m.direction==='inbound'?Math.max(t,Date.parse(m.timestamp||m.created_at)||0):t,0);
  const deadline=Math.max(cutoff||0,latest?latest+86400000:0);
  const closed=blocked||(deadline>0&&deadline<=now);
  useEffect(()=>{
    if(!deadline)return;
    const refresh=()=>tick(Date.now()+delta.current);
    refresh();
    const timer=setTimeout(refresh,Math.max(100,deadline-Date.now()-delta.current+50));
    document.addEventListener('visibilitychange',refresh);
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',refresh)};
  },[deadline]);
  useEffect(()=>{
    if(latest&&latest+86400000>Date.now()+delta.current){setBlocked(false);toggleResume(false)}
  },[latest]);
  const [sendNotice, setSendNotice] = useState('');
  const [older, setOlder] = useState([]);
  const [moreHistory, setMoreHistory] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyFailed, setHistoryFailed] = useState(false);
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const sendLock = useRef(false);

  // ✅ carga inicial vs refresh
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // ✅ auto refresh (toggle)


  // Scroll inteligente
  const messagesEndRef = useRef(null);
  const listRef = useRef(null);

  const [isNearBottom, setIsNearBottom] = useState(true);

  // ✅ evita requests encadenadas
  const inFlightRef = useRef(false);
  const queuedRef = useRef(false);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const loadMessages = useCallback(async ({showSpinner=false}={})=>{
    if(!phone)return;
    if(inFlightRef.current){queuedRef.current=true;return}
    inFlightRef.current=true;
    const current=version.current;
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),12000);
    if(showSpinner)setIsInitialLoading(true);
    else setIsRefreshing(true);
    try{
      const {data,error}=await supabase.from('whatsapp_messages').select('*')
        .eq('phone_number',phone).order('created_at',{ascending:false}).order('id',{ascending:false})
        .limit(FETCH_LIMIT).abortSignal(controller.signal);
      if(error)throw error;
      if(!mountedRef.current)return;
      const rows=data.slice().reverse();
      setMessages(prev=>current===version.current?mergeRows(prev,rows):mergeRows(rows,prev));
      setSyncError(false);
    }catch{if(mountedRef.current)setSyncError(true)}
    finally{
      clearTimeout(timeout);
      inFlightRef.current=false;
      if(mountedRef.current){
        setIsInitialLoading(false);setIsRefreshing(false);
        if(queuedRef.current){queuedRef.current=false;void loadMessages()}
      }
    }
  },[phone]);

  async function loadOlder() {
    const cursor = older[0] || messages[0];
    if (!cursor || loadingHistory || !moreHistory) return;
    setLoadingHistory(true);
    setHistoryFailed(false);
    try {
      const { data, error } = await supabase.from('whatsapp_messages').select('*')
        .eq('phone_number', contact.phone_number)
        .or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(FETCH_LIMIT);
      if (error) throw error;
      if (!mountedRef.current) return;
      const height = listRef.current?.scrollHeight || 0;
      const top = listRef.current?.scrollTop || 0;
      setMoreHistory(data.length === FETCH_LIMIT);
      setOlder((existing) => data.slice().reverse().concat(existing));
      requestAnimationFrame(() => {
        const el = listRef.current;
        if (el) el.scrollTop = top + el.scrollHeight - height;
      });
    } catch {
      if (mountedRef.current) setHistoryFailed(true);
    } finally {
      if (mountedRef.current) setLoadingHistory(false);
    }
  }

  useEffect(()=>{
    if(!phone)return;
    let alive=true,connected=false;
    const refresh=()=>{if(!document.hidden && navigator.onLine)void loadMessages()};
    const apply=({new:row,eventType})=>{
      if(!alive||!row?.id||row.phone_number!==phone)return;
      version.current++;
      setMessages(prev=>eventType==='UPDATE'?prev.map(m=>m.id===row.id?row:m):mergeRows(prev,[row]));
      if(eventType==='UPDATE')setOlder(prev=>prev.map(m=>m.id===row.id?row:m));
    };
    const options={schema:'public',table:'whatsapp_messages',filter:'phone_number=eq.'+phone};
    const channel=supabase.channel('chat_'+phone+'_'+crypto.randomUUID())
      .on('postgres_changes',{...options,event:'INSERT'},apply)
      .on('postgres_changes',{...options,event:'UPDATE'},apply)
      .subscribe(state=>{
        if(!alive)return;
        connected=state==='SUBSCRIBED';setLive(connected);
        if(connected)refresh();
      });
    void loadMessages({showSpinner:true});
    let ticks=0;
    const timer=setInterval(()=>{if(!connected||++ticks%6===0)refresh()},5000);
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('online',refresh);
    return ()=>{alive=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh);
      window.removeEventListener('online',refresh);void supabase.removeChannel(channel)};
  },[phone,loadMessages]);

  useEffect(()=>{
    const mark=async()=>{
      if(document.hidden||!phone||!isNearBottom||search!==null||isInitialLoading)return;
      const ids=messages.filter(m=>m.direction==='inbound' && m.is_read===false).map(m=>m.id);
      if(!ids.length)return;
      const {error}=await supabase.from('whatsapp_messages').update({is_read:true})
        .eq('phone_number',phone).eq('direction','inbound').eq('is_read',false).in('id',ids);
      if(!error&&mountedRef.current)setMessages(prev=>prev.map(m=>ids.includes(m.id)?{...m,is_read:true}:m));
    };
    const timer=setTimeout(mark,300);
    document.addEventListener('visibilitychange',mark);
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',mark)};
  },[messages,phone,isNearBottom,search,isInitialLoading]);

  const newest=messages.at(-1)?.id;
  useEffect(()=>{
    if(search!==null || !listRef.current)return;
    const el=listRef.current;
    const bottom=()=>{if(near.current)el.scrollTop=el.scrollHeight};
    bottom();
    el.addEventListener('load',bottom,true);
    return ()=>el.removeEventListener('load',bottom,true);
  },[newest,search,isInitialLoading]);

  const checkHandoff = useCallback(async () => {
    if (!contact?.phone_number) return;
    const { data } = await supabase.functions.invoke('whatsapp-manual-reply', {
      body: { op: 'status', phone: contact.phone_number },
    });
    if (mountedRef.current && data?.ok) {
      setHandoff(data.paused);
      if(data.serverTime&&data.until){delta.current=data.serverTime-Date.now();tick(data.serverTime);setCutoff(data.until)}
    }
  }, [contact?.phone_number]);

  useEffect(() => { void checkHandoff().catch(() => {}); }, [checkHandoff]);

  async function changeHandoff() {
    if (changingHandoff || isSending) return;
    setChangingHandoff(true);
    setSendNotice('');
    try {
      const { data, error } = await supabase.functions.invoke('whatsapp-manual-reply', {
        body: { op: handoff === true ? 'resume' : 'take', phone: contact.phone_number },
      });
      if (error || !data?.ok) throw new Error('handoff');
      setHandoff(data.paused);
    } catch {
      setSendNotice('No se pudo cambiar quién atiende este chat. Intenta de nuevo.');
    } finally {
      setChangingHandoff(false);
    }
  }

  async function sendMessage() {
    if (!messageText.trim() || !contact?.phone_number || isSending || sendLock.current) return;
    if(closed){toggleResume(true);return}
    const messageToSend = messageText.trim();
    if(messageToSend.includes('/sala.html#h.')){setSendNotice('Este enlace es solo para el anfitrión. Añade la invitación desde el botón de video.');return;}
    sendLock.current = true;
    setIsSending(true);
    setSendNotice('');

    try {
      const { data, error } = await supabase.functions.invoke('whatsapp-manual-reply', {
        body: { phone: contact.phone_number, message: messageToSend, replyTo:reply?.whatsapp_message_id },
      });
      const result = error?.context instanceof Response ? await error.context.json().catch(() => null) : data;
      if (error || !result?.ok) {
        if(result?.code==='window'){setBlocked(true);return}
        const notices = {
          session: 'Tu sesión no está activa. Vuelve a iniciar sesión antes de enviar.',
          role: 'Esta cuenta no tiene permiso para enviar mensajes desde Keloke.',
          window: 'Pasaron 24 horas desde el último mensaje del cliente. WhatsApp exige una plantilla aprobada o que el cliente te escriba de nuevo.',
          connection: 'No se encontró una única conexión activa de WhatsApp en Keloke.',
          meta_auth: 'Meta rechazó la credencial del número de Keloke. Hay que revisar la conexión en Meta.',
          rejected: 'WhatsApp rechazó el mensaje; el texto queda aquí.',
          invalid: 'El mensaje supera el largo permitido o el número del chat no es válido.',
          unavailable: 'No se pudo preparar el envío. El texto queda aquí.',
          unknown_chat: 'Este chat no tiene un mensaje entrante registrado.',
        };
        setSendNotice(notices[result?.code] || 'No se pudo confirmar el envío. Revisa el chat antes de volver a enviarlo.');
        void checkHandoff().catch(() => {});
        return;
      }

      setHandoff(true);
      if(drafts.get(phone)?.trim()===messageToSend)drafts.delete(phone);
      setReply(null);
      setMessageText((current) => current.trim() === messageToSend ? '' : current);
      if (!result.saved) setSendNotice('WhatsApp aceptó el mensaje, pero no se pudo guardar en el historial. No lo reenvíes.');
      setIsNearBottom(true);
      near.current=true;
      void loadMessages();
      setTimeout(scrollToBottom, 50);
    } catch {
      setSendNotice('No se pudo confirmar el envío. Revisa el chat antes de volver a enviarlo.');
    } finally {
      sendLock.current = false;
      setIsSending(false);
    }
  }

  async function sendAttachment(file, caption = '') {
    if (!contact?.phone_number || sendLock.current) throw new Error('Ya hay un envío en curso.');
    sendLock.current = true;
    setIsSending(true);
    setSendNotice('');
    try {
      const body = new FormData();
      body.append('phone', contact.phone_number);
      body.append('file', file, file.name);
      body.append('caption', caption);
      if(reply)body.append('replyTo',reply.whatsapp_message_id);
      const { data, error } = await supabase.functions.invoke('whatsapp-manual-reply', { body });
      const result = error?.context instanceof Response ? await error.context.json().catch(() => null) : data;
      if (error || !result?.ok) {
        if(result?.code==='window')setBlocked(true);
        const issues = {
          file_type: 'WhatsApp no admite este formato. Prueba JPG/PNG, MP4/3GP, MP3/M4A/OGG, PDF o un documento de Office.',
          file_size: 'El máximo es 5 MB para imágenes y 16 MB para otros archivos.',
          upload: 'WhatsApp no pudo abrir el archivo. Revisa el formato.',
          session: 'Tu sesión no está activa. Vuelve a iniciar sesión.',
          window: 'Pasaron 24 horas desde el último mensaje. WhatsApp no permite este envío libre.',
          meta_auth: 'Meta rechazó la credencial del número de Keloke.',
        };
        void checkHandoff().catch(() => {});
        throw new Error(issues[result?.code] || 'No se pudo confirmar el envío. Revisa el chat antes de reintentar.');
      }
      setHandoff(true);
      setReply(null);
      if (!result.saved || !result.archived) setSendNotice('WhatsApp aceptó el archivo, pero no quedó guardado completo en el historial. No lo reenvíes.');
      near.current=true;setIsNearBottom(true);void loadMessages();
    } finally {
      setIsSending(false);
      sendLock.current = false;
    }
  }

  function sendAudio(blob) {
    const mime = blob.type || 'audio/ogg;codecs=opus';
    const ext = mime.includes('webm') ? 'webm' : mime.includes('mp4') ? 'm4a' : 'ogg';
    return sendAttachment(new File([blob], `nota-de-voz.${ext}`, { type: mime }));
  }

  const visibleMessages = [...new Map([...older, ...messages].map((m) => [m.id, m])).values()];
  const lookup=new Map(visibleMessages.map(m=>[m.whatsapp_message_id,m]));
  const shown=visibleMessages.filter(m=>!search || [m.message,m.media_filename,m.caption].join(' ').toLowerCase().includes(search.toLowerCase()));
  const visibleMessageIds = new Set(visibleMessages.map((m) => m.whatsapp_message_id).filter(Boolean));
  const reactions = new Map();
  for (const entry of visibleMessages) {
    const parent = entry.platform_response?.keloke_reaction_to;
    if (entry.message_type !== 'reaction' || !parent) continue;
    if (!reactions.has(parent)) reactions.set(parent, new Map());
    const byContact = reactions.get(parent);
    const sender = entry.from_number || entry.phone_number || entry.direction;
    const at = Date.parse(entry.timestamp || entry.created_at) || 0;
    const previous = byContact.get(sender);
    if (!previous || at >= previous.at) byContact.set(sender, { at, emoji: entry.message || '' });
  }

  function getStatusIcon(status) {
    switch (status) {
      case 'read': return <CheckCheck aria-label="Leído" size={16} color="#54c7ed"/>;
      case 'delivered': return <CheckCheck aria-label="Entregado" size={16} color="#adbfbd"/>;
      case 'failed': return <span className="text-red-700">Falló</span>;
      case 'sent': return <Check aria-label="Enviado" size={16} color="#adbfbd"/>;
      default:
        return <Check className="w-4 h-4" />;
    }
  }

  if (!contact) {
    return (
      <div className="kw-home flex items-center justify-center h-full">
        <div className="kw-empty"><MessageCircle size={50}/><h2>Keloke Atención</h2><p>Selecciona una conversación para comenzar</p></div>
      </div>
    );
  }

  return (
    <div className="kw-chat flex flex-col min-h-0 h-full">
      {/* Header */}
      <div className="shrink-0 bg-white border-b px-2 md:px-4 py-2.5 flex items-center gap-2 md:gap-3">
        <button type="button" onClick={onBack} aria-label="Volver a chats" className="p-2 rounded-full hover:bg-gray-100 md:hidden">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <button title="Ver perfil" onClick={()=>onShowClientInfo(contact)} className="w-10 h-10 rounded-full bg-green-500 flex items-center justify-center text-white">
          {contact.profile_picture_url?<img className="rounded-full w-full h-full object-cover" src={contact.profile_picture_url} alt=""/>:contact.contact_name?.trim().split(/ +/).slice(0,2).map(x=>x[0]).join('').toUpperCase()||<User size={18}/>}
        </button>

        <button title={contact.saved?"Editar contacto":"Guardar contacto"} onClick={()=>onShowClientInfo(contact)} className="flex-1 min-w-0 text-left">
          <h3 className="font-semibold text-gray-900 truncate">{contact.contact_name || contact.phone_number}</h3>
          <div className="flex items-center gap-2">
            <p className="hidden lg:block text-xs text-gray-500">{contact.phone_number}</p>

            {connection && (
              <span className="flex items-center gap-1 text-xs text-green-600">
                <span className="w-2 h-2 rounded-full" style={{background:live&&!syncError?'#059669':'#d97706'}}></span>
                {syncError?'Sin sincronizar':live?'En vivo':'Sincronizando'}
              </span>
            )}

          </div>
        </button>

        {/^\+?\d{7,15}$/.test(phone)&&<button title="Abrir marcador del teléfono" className="kw-btn" onClick={()=>{if(window.confirm('¿Abrir el marcador para una llamada telefónica normal al +'+phone.replace(/\D/g,'')+'?'))window.location.href='tel:+'+phone.replace(/\D/g,'')}}><Phone size={19}/></button>}
        {phone&&<KelokeVideo key={phone} phone={phone} closed={closed} add={invitation=>{
          const next=messageText.trim()?messageText.trim()+'\n\n'+invitation:invitation;
          if(next.length>4096||messageText.includes(invitation))return false;
          setMessageText(next);setReply(null);return true;
        }}/>}
        <button title="Buscar en el chat" className="kw-btn" onClick={()=>setSearch(search===null?'':null)}><Search size={18}/></button>
        <button
          onClick={() => loadMessages({ reason: 'manual', showSpinner: false })}
          className="hidden md:block p-2 hover:bg-gray-100 rounded-full"
          title="Refrescar"
        >
          <RefreshCw className={isRefreshing?"w-5 h-5 animate-spin":"w-5 h-5 text-gray-600"} />
        </button>

        <button onClick={() => onShowClientInfo(contact)} className="p-2 hover:bg-gray-100 rounded-full" title="Info">
          <Info className="w-5 h-5 text-gray-600" />
        </button>
      </div>

      <div className="shrink-0 flex items-center justify-between gap-2 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900">
        <span>{handoff === true ? 'Atiendes tú · IA pausada en este chat' : 'Atención del chat'}</span>
        <button type="button" onClick={changeHandoff} disabled={changingHandoff || isSending} className="rounded-full border border-emerald-300 px-3 py-1 font-semibold">
          {changingHandoff ? 'Guardando…' : handoff === true ? 'Devolver a IA' : 'Tomar chat'}
        </button>
      </div>

      {search!==null&&<div className="kw-search"><input autoFocus className="min-w-0 flex-1" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar en mensajes cargados" onKeyDown={e=>{if(e.key==='Escape')setSearch(null)}}/><span>{shown.length}</span><button title="Cerrar búsqueda" onClick={()=>setSearch(null)}><X size={18}/></button></div>}
      {syncError&&<button onClick={()=>loadMessages()} className="bg-amber-100 py-1 text-sm">No se pudo actualizar. Reintentar</button>}
      <div
        ref={listRef}
        onScroll={() => {
          const el = listRef.current;
          if (!el) return;
          const close = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
          near.current=close;setIsNearBottom(close);
        }}
        className="flex-1 min-h-0 overflow-y-auto p-3 md:p-4 space-y-2"
      >
        {!isInitialLoading && moreHistory && (older.length > 0 || messages.length === FETCH_LIMIT) && (
          <div className="text-center">
            <button onClick={loadOlder} disabled={loadingHistory} className="rounded-full bg-white px-4 py-1.5 text-sm text-green-800 shadow-sm">
              {loadingHistory ? 'Cargando…' : historyFailed ? 'Reintentar historial' : 'Ver mensajes anteriores'}
            </button>
          </div>
        )}

        {isInitialLoading ? (
          <div className="flex justify-center">
            <Loader className="w-6 h-6 animate-spin text-green-500" />
          </div>
        ) : (
          shown.map((msg,i) => {
            const replyId=msg.platform_response?.keloke_reply_to;
            const parent=lookup.get(replyId);
            if (msg.message_type === 'reaction' && visibleMessageIds.has(msg.platform_response?.keloke_reaction_to)) return null;
            if (msg.message_type === 'reaction' && msg.platform_response?.keloke_reaction_to && !msg.message) return null;
            const emojis = [...(reactions.get(msg.whatsapp_message_id)?.values() ?? [])]
              .map(({ emoji }) => emoji).filter(Boolean);
            const normalized = {
              ...msg,
              message_content: msg.message_content ?? msg.message ?? '',
              message: msg.message ?? msg.message_content ?? '',
            };

            return (
              <div key={normalized.id}>
              {(!i||day(shown[i-1])!==day(msg))&&<div className="kw-date">{day(msg)}</div>}
              <div
                className={`flex ${normalized.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`kw-bubble px-3 py-2 ${
                    normalized.direction === 'outbound' ? 'bg-[#d9fdd3]' : 'bg-white'
                  }`}
                >
                  {replyId && <div className="kw-quote">{summary(parent)||'Mensaje citado'}</div>}
                  <WhatsAppMediaMessage message={normalized} />
                  {emojis.length > 0 && <div aria-label="Reacciones" className="mt-1 flex gap-1 text-sm">
                    {emojis.map((emoji, i) => <span key={i} className="rounded-full border px-1.5 bg-white">{emoji}</span>)}
                  </div>}

                  <div className="flex items-center justify-end gap-1 mt-1">
                    {msg.message && <button title="Copiar mensaje" className="kw-action" onClick={async()=>{try{await navigator.clipboard.writeText(msg.message)}catch{setSendNotice('Selecciona el texto para copiarlo.')}}}><Copy size={14}/></button>}
                    {msg.whatsapp_message_id && <button title="Responder citando" className="kw-action mr-auto" disabled={isSending} onClick={()=>{setReply(msg);setSearch(null);input.current?.focus()}}><Reply size={16}/></button>}
                    <span className="text-[11px] text-gray-500">
                      {new Date(normalized.created_at || normalized.timestamp || Date.now()).toLocaleTimeString('es-CL', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {normalized.direction === 'outbound' && getStatusIcon(normalized.status)}
                  </div>
                </div>
              </div></div>
            );
          })
        )}

        <div ref={messagesEndRef} />
      </div>

      {!isNearBottom&&search===null&&<button className="kw-down" onClick={scrollToBottom}><ChevronDown size={16}/>Ir al último mensaje</button>}
      {reply&&<div className="kw-quote flex items-center gap-2"><div className="flex-1 truncate"><strong>Responder · </strong>{summary(reply)}</div><button title="Quitar cita" onClick={()=>setReply(null)}><X size={19}/></button></div>}
      <div className="shrink-0 bg-white border-t px-2 py-2 md:px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {resume&&<ResumeChat phone={phone} onClose={()=>toggleResume(false)} onSent={saved=>{toggleResume(false);setHandoff(true);setSendNotice(saved?'Meta aceptó la plantilla. Espera la respuesta para enviar tu borrador.':'Meta aceptó la plantilla, pero no se guardó en el historial. No la reenvíes.');void loadMessages()}}/>}
          {closed&&<div className="flex gap-2 items-center justify-between px-2 py-2 text-xs rounded-xl mb-1" style={{background:'#18352f',color:'#d0eee4'}}>
            <span>{deadline&&deadline<=now?'Respuesta libre cerrada el '+new Date(deadline).toLocaleString('es-CL',{timeZone:'America/Santiago',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false})+'.':'Respuesta libre cerrada.'} {messageText?'Borrador sin enviar.':'Espera una respuesta o usa una plantilla.'}</span>
            <button className="shrink-0 rounded-full px-3 py-2 font-semibold" style={{color:'#062c22',background:'#6ae2b4'}} onClick={()=>toggleResume(true)}>Plantillas</button>
          </div>}
          {sendNotice && <p role="alert" className="px-4 py-2 text-sm text-amber-800 bg-amber-50">{sendNotice}</p>}
        <div className="kw-compose flex items-end relative">
          <ChatTools insert={insert}/>
          <WhatsAppFileAttachment onSendFile={sendAttachment} disabled={isSending||closed} />

          <textarea
            ref={input} maxLength={4096} value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia('(pointer: coarse)').matches) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder={closed?"Borrador":"Mensaje"}
            rows={1}
            className="min-w-0 flex-1 px-4 py-2 border rounded-full resize-none focus:outline-none focus:ring-2 focus:ring-green-500"
          />

          {messageText.trim() ? (
            <button
              title="Enviar mensaje" onClick={sendMessage}
              disabled={isSending}
              className="p-3 bg-green-500 text-white rounded-full hover:bg-green-600 disabled:bg-gray-300 disabled:cursor-not-allowed"
            >
              {isSending ? <Loader className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
            </button>
          ) : (
            <WhatsAppVoiceRecorder onSendAudio={sendAudio} disabled={isSending||closed} />
          )}
        </div>
      </div>
    </div>
  );
}
