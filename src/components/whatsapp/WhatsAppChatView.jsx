import { useState, useEffect, useRef, useCallback } from 'react';
import { Send, User, Info, Loader, CheckCheck, Check, RefreshCw, ArrowLeft } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import WhatsAppMediaMessage from './WhatsAppMediaMessage';
import WhatsAppVoiceRecorder from './WhatsAppVoiceRecorder';
import WhatsAppFileAttachment from './WhatsAppFileAttachment';

const WA_GRAPH_VERSION = 'v21.0';
const STORAGE_BUCKET = 'whatsapp-media';
const MAX_FILE_BYTES = 16 * 1024 * 1024; // 16MB
const FETCH_LIMIT = 200; // evita traer TODO el historial

function safeExtFromMime(mime = '') {
  const m = mime.split(';')[0].trim().toLowerCase();
  const map = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
    'application/pdf': 'pdf',
    'text/plain': 'txt',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'audio/ogg': 'ogg',
    'audio/webm': 'webm',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
  };
  if (map[m]) return map[m];
  const slash = m.indexOf('/');
  if (slash > -1) return m.slice(slash + 1) || 'bin';
  return 'bin';
}

function inferMessageTypeFromFile(file) {
  const t = (file?.type || '').toLowerCase();
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('video/')) return 'video';
  return 'document';
}

export default function WhatsAppChatView({ contact, connection, onShowClientInfo, onBack }) {
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [handoff, setHandoff] = useState(null);
  const [changingHandoff, setChangingHandoff] = useState(false);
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
  const autoRefresh = true;

  // Scroll inteligente
  const messagesEndRef = useRef(null);
  const listRef = useRef(null);
  const lastMessageIdRef = useRef(null);
  const [isNearBottom, setIsNearBottom] = useState(true);

  // ✅ evita requests encadenadas
  const inFlightRef = useRef(false);
  const queuedRef = useRef(false);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const preserveScrollOnUpdate = useCallback(
    (apply) => {
      const el = listRef.current;
      if (!el) return apply();

      // Si NO está cerca del fondo, preserva distancia desde abajo
      if (!isNearBottom) {
        const distanceFromBottom = el.scrollHeight - el.scrollTop;
        apply();
        requestAnimationFrame(() => {
          const el2 = listRef.current;
          if (!el2) return;
          el2.scrollTop = Math.max(0, el2.scrollHeight - distanceFromBottom);
        });
        return;
      }

      // Si está cerca del fondo, aplica y baja
      apply();
      requestAnimationFrame(() => scrollToBottom());
    },
    [isNearBottom, scrollToBottom]
  );

  const loadMessages = useCallback(
    async ({ reason = 'manual', showSpinner = false } = {}) => {
      if (!contact?.phone_number) return;

      // ✅ anti-spam: si hay request en curso, encola 1
      if (inFlightRef.current) {
        queuedRef.current = true;
        return;
      }
      inFlightRef.current = true;

      const doSpinner = showSpinner && (messages?.length ?? 0) === 0;

      try {
        if (doSpinner) setIsInitialLoading(true);
        else setIsRefreshing(true);

        const { data, error } = await supabase
          .from('whatsapp_messages')
          .select('*')
          .eq('phone_number', contact.phone_number)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(FETCH_LIMIT);

        if (error) throw error;

        const normalized = (data || []).slice().reverse();
        const lastId = normalized.length ? normalized[normalized.length - 1].id : null;

        // Si no hay cambios, no re-render
        if (lastMessageIdRef.current === lastId) return;

        lastMessageIdRef.current = lastId;

        preserveScrollOnUpdate(() => {
          setMessages(normalized);
        });
      } catch (err) {
        console.error('Error loading messages:', err);
        // 👇 IMPORTANTE: no borramos mensajes si falla refresh
      } finally {
        setIsInitialLoading(false);
        setIsRefreshing(false);
        inFlightRef.current = false;

        // ✅ si se acumuló refresh mientras cargaba, ejecuta 1 vez
        if (queuedRef.current) {
          queuedRef.current = false;
          loadMessages({ reason: 'queued', showSpinner: false });
        }
      }
    },
    [contact?.phone_number, preserveScrollOnUpdate, messages?.length]
  );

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

  const markMessagesAsRead = useCallback(async () => {
    if (!contact?.phone_number) return;

    try {
      const { error } = await supabase
        .from('whatsapp_messages')
        .update({ is_read: true })
        .eq('phone_number', contact.phone_number)
        .eq('direction', 'inbound')
        .eq('is_read', false);

      if (error) throw error;
    } catch (err) {
      console.error('Error marking messages as read:', err);
    }
  }, [contact?.phone_number]);

  /**
   * ✅ PARCHE: Realtime + Poll inteligente (sin loops / sin spam / no se muere al dejarlo quieto)
   * - Mantiene realtime solo INSERT (como ya lo tenías)
   * - Agrega poll cada 4–6s SOLO si la pestaña está visible
   * - Al volver a la pestaña (visibilitychange), refresca una vez
   */
  useEffect(() => {
    if (!contact?.phone_number) return;

    lastMessageIdRef.current = null;
    setIsNearBottom(true);
    setIsInitialLoading(true);

    let alive = true;
    let pollTimer = null;
    let lastRealtimeAt = 0;
    let lastPollAt = 0;

    const pollTick = async () => {
      if (!alive) return;

      // si autoRefresh está off, no hacer nada
      if (!autoRefresh) {
        pollTimer = setTimeout(pollTick, 2000);
        return;
      }

      // si la pestaña está oculta, baja frecuencia (no mates recursos)
      if (document.hidden) {
        pollTimer = setTimeout(pollTick, 6000);
        return;
      }

      // evita poll pegado si acaba de llegar realtime
      const now = Date.now();
      if (now - lastRealtimeAt < 1500) {
        pollTimer = setTimeout(pollTick, 4000);
        return;
      }

      // evita poll demasiado frecuente aunque algo llame pollTick seguido
      if (now - lastPollAt < 3000) {
        pollTimer = setTimeout(pollTick, 4000);
        return;
      }

      lastPollAt = now;

      try {
        await loadMessages({ reason: 'poll', showSpinner: false });
        // marca leído solo si estás mirando (tab visible)
        await markMessagesAsRead();
      } catch (e) {
        console.error('pollTick error', e);
      } finally {
        pollTimer = setTimeout(pollTick, 4000);
      }
    };

    const onVisibility = () => {
      if (!alive) return;
      if (!document.hidden && autoRefresh) {
        // al volver al tab, refresca 1 vez
        loadMessages({ reason: 'visibility', showSpinner: false });
        markMessagesAsRead();
      }
    };

    // Primera carga
    loadMessages({ reason: 'initial', showSpinner: true });
    markMessagesAsRead(); // ✅ solo aquí (carga inicial)

    // ✅ Realtime: SOLO INSERT (evita loop con markMessagesAsRead que hace UPDATE)
    const channel = supabase
      .channel(`chat_${contact.phone_number}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'whatsapp_messages',
          filter: `phone_number=eq.${contact.phone_number}`,
        },
        () => {
          if (!autoRefresh) return;
          lastRealtimeAt = Date.now();
          loadMessages({ reason: 'realtime-insert', showSpinner: false });
          markMessagesAsRead();
        }
      )
      .subscribe();

    document.addEventListener('visibilitychange', onVisibility);

    // inicia poll inteligente
    pollTimer = setTimeout(pollTick, 1200);

    return () => {
      alive = false;
      if (pollTimer) clearTimeout(pollTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contact?.phone_number, autoRefresh]);

  useEffect(() => {
    // Solo auto-scroll si el usuario está cerca del fondo
    if (isNearBottom) scrollToBottom();
  }, [messages, isNearBottom, scrollToBottom]);

  const checkHandoff = useCallback(async () => {
    if (!contact?.phone_number) return;
    const { data } = await supabase.functions.invoke('whatsapp-manual-reply', {
      body: { op: 'status', phone: contact.phone_number },
    });
    if (mountedRef.current && data?.ok) setHandoff(data.paused);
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
    const messageToSend = messageText.trim();
    sendLock.current = true;
    setIsSending(true);
    setSendNotice('');

    try {
      const { data, error } = await supabase.functions.invoke('whatsapp-manual-reply', {
        body: { phone: contact.phone_number, message: messageToSend },
      });
      const result = error?.context instanceof Response ? await error.context.json().catch(() => null) : data;
      if (error || !result?.ok) {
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
      setMessageText((current) => current.trim() === messageToSend ? '' : current);
      if (!result.saved) setSendNotice('WhatsApp aceptó el mensaje, pero no se pudo guardar en el historial. No lo reenvíes.');
      setIsNearBottom(true);
      await loadMessages({ reason: 'send', showSpinner: false });
      setTimeout(scrollToBottom, 50);
    } catch {
      setSendNotice('No se pudo confirmar el envío. Revisa el chat antes de volver a enviarlo.');
    } finally {
      sendLock.current = false;
      setIsSending(false);
    }
  }

  async function sendAudio(audioBlob, durationSeconds) {
    if (!audioBlob || !connection || !contact?.phone_number) return;

    setIsSending(true);

    const timeoutId = setTimeout(() => {
      console.error('⚠️ Timeout al enviar audio, reseteando UI');
      setIsSending(false);
    }, 25000);

    try {
      const cleanPhone = contact.phone_number.replace(/\D/g, '');
      const phoneNumberId = connection.phone_number_id;
      const accessToken = connection.access_token;

      if (!phoneNumberId || !accessToken) throw new Error('Falta phone_number_id o access_token en la conexión.');
      if (audioBlob.size > MAX_FILE_BYTES) throw new Error('Audio demasiado grande. Máximo 16MB.');

      const mime = audioBlob.type || 'audio/ogg;codecs=opus';
      const ext = mime.includes('webm') ? 'webm' : 'ogg';
      const filename = `out_${cleanPhone}_${Date.now()}.${ext}`;
      const storagePath = `audio/${filename}`;

      const { error: upErr } = await supabase.storage.from(STORAGE_BUCKET).upload(storagePath, audioBlob, {
        contentType: mime,
        cacheControl: '3600',
        upsert: true,
      });
      if (upErr) throw new Error('No se pudo subir el audio a Storage.');

      const { data: pub } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(storagePath);
      const publicUrl = pub?.publicUrl || null;

      const form = new FormData();
      form.append('messaging_product', 'whatsapp');
      form.append('file', new File([audioBlob], filename, { type: mime }));

      const mediaUploadRes = await fetch(`https://graph.facebook.com/${WA_GRAPH_VERSION}/${phoneNumberId}/media`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      });

      const mediaUploadJson = await mediaUploadRes.json();
      if (!mediaUploadRes.ok) throw new Error(mediaUploadJson?.error?.message || 'Error subiendo media a WhatsApp');

      const mediaId = mediaUploadJson?.id;
      if (!mediaId) throw new Error('No se recibió media_id desde WhatsApp.');

      const msgRes = await fetch(`https://graph.facebook.com/${WA_GRAPH_VERSION}/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cleanPhone,
          type: 'audio',
          audio: { id: mediaId },
        }),
      });

      const msgJson = await msgRes.json();
      if (!msgRes.ok) throw new Error(msgJson?.error?.message || 'Error enviando audio por WhatsApp');

      const whatsappMessageId = msgJson?.messages?.[0]?.id ?? null;

      const { error: insertError } = await supabase.from('whatsapp_messages').insert({
        phone_number: contact.phone_number,
        direction: 'outbound',
        status: 'sent',
        message_type: 'audio',
        message: '',
        message_content: '',
        whatsapp_message_id: whatsappMessageId,
        media_id: mediaId,
        media_url: publicUrl,
        media_mime_type: mime,
        media_filename: filename,
        media_size: audioBlob.size,
        platform_response: {
          storage_path: storagePath,
          storage_public_url: publicUrl,
          media_upload: mediaUploadJson,
          message_send: msgJson,
          duration_seconds: durationSeconds ?? null,
        },
      });

      if (insertError) throw new Error(insertError.message);

      setIsNearBottom(true);
      await loadMessages({ reason: 'send-audio', showSpinner: false });
      setTimeout(scrollToBottom, 50);
    } catch (err) {
      console.error('❌ [SEND_AUDIO_ERROR]', err);
      alert('Error al enviar el audio: ' + (err?.message || err));
    } finally {
      clearTimeout(timeoutId);
      setIsSending(false);
    }
  }

  async function sendFile(file, caption = '') {
    if (!file || !connection || !contact?.phone_number) return;

    setIsSending(true);

    const timeoutId = setTimeout(() => {
      console.error('⚠️ Timeout al enviar archivo, reseteando UI');
      setIsSending(false);
    }, 35000);

    try {
      const cleanPhone = contact.phone_number.replace(/\D/g, '');
      const phoneNumberId = connection.phone_number_id;
      const accessToken = connection.access_token;

      if (!phoneNumberId || !accessToken) throw new Error('Falta phone_number_id o access_token en la conexión.');
      if (file.size > MAX_FILE_BYTES) throw new Error('Archivo demasiado grande. Máximo 16MB.');

      const messageType = inferMessageTypeFromFile(file);
      const mime = file.type || 'application/octet-stream';
      const ext = safeExtFromMime(mime);

      const safeName = (file.name || `file.${ext}`).replace(/[^\w.\-]+/g, '_');
      const filename = `out_${cleanPhone}_${Date.now()}_${safeName}`;
      const storagePath = `${messageType}/${filename}`;

      const { error: upErr } = await supabase.storage.from(STORAGE_BUCKET).upload(storagePath, file, {
        contentType: mime,
        cacheControl: '3600',
        upsert: true,
      });
      if (upErr) throw new Error('No se pudo subir el archivo a Storage.');

      const { data: pub } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(storagePath);
      const publicUrl = pub?.publicUrl || null;

      const form = new FormData();
      form.append('messaging_product', 'whatsapp');
      form.append('file', new File([file], filename, { type: mime }));

      const mediaUploadRes = await fetch(`https://graph.facebook.com/${WA_GRAPH_VERSION}/${phoneNumberId}/media`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      });

      const mediaUploadJson = await mediaUploadRes.json();
      if (!mediaUploadRes.ok) throw new Error(mediaUploadJson?.error?.message || 'Error subiendo media a WhatsApp');

      const mediaId = mediaUploadJson?.id;
      if (!mediaId) throw new Error('No se recibió media_id desde WhatsApp.');

      const body = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanPhone,
        type: messageType,
      };

      const cap = (caption || '').trim();
      if (messageType === 'image') body.image = cap ? { id: mediaId, caption: cap } : { id: mediaId };
      if (messageType === 'video') body.video = cap ? { id: mediaId, caption: cap } : { id: mediaId };
      if (messageType === 'document')
        body.document = cap ? { id: mediaId, caption: cap, filename: safeName } : { id: mediaId, filename: safeName };

      const msgRes = await fetch(`https://graph.facebook.com/${WA_GRAPH_VERSION}/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const msgJson = await msgRes.json();
      if (!msgRes.ok) throw new Error(msgJson?.error?.message || 'Error enviando archivo por WhatsApp');

      const whatsappMessageId = msgJson?.messages?.[0]?.id ?? null;

      const { error: insertError } = await supabase.from('whatsapp_messages').insert({
        phone_number: contact.phone_number,
        direction: 'outbound',
        status: 'sent',
        message_type: messageType,
        message: cap || '',
        message_content: cap || '',
        whatsapp_message_id: whatsappMessageId,
        media_id: mediaId,
        media_url: publicUrl,
        media_mime_type: mime,
        media_filename: safeName,
        media_size: file.size,
        platform_response: {
          storage_path: storagePath,
          storage_public_url: publicUrl,
          media_upload: mediaUploadJson,
          message_send: msgJson,
        },
      });

      if (insertError) throw new Error(insertError.message);

      setIsNearBottom(true);
      await loadMessages({ reason: 'send-file', showSpinner: false });
      setTimeout(scrollToBottom, 50);
    } catch (err) {
      console.error('❌ [SEND_FILE_ERROR]', err);
      alert('Error al enviar el archivo: ' + (err?.message || err));
    } finally {
      clearTimeout(timeoutId);
      setIsSending(false);
    }
  }

  function getStatusIcon(status) {
    switch (status) {
      case 'read':
      case 'delivered':
        return <CheckCheck className="w-4 h-4 text-blue-400" />;
      case 'sent':
        return <CheckCheck className="w-4 h-4" />;
      default:
        return <Check className="w-4 h-4" />;
    }
  }

  if (!contact) {
    return (
      <div className="flex items-center justify-center h-full bg-gray-50">
        <p className="text-gray-500">Selecciona una conversación para comenzar</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-0 h-full bg-[#efeae2]">
      {/* Header */}
      <div className="shrink-0 bg-white border-b px-2 md:px-4 py-2.5 flex items-center gap-2 md:gap-3">
        <button type="button" onClick={onBack} aria-label="Volver a chats" className="p-2 rounded-full hover:bg-gray-100 md:hidden">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="w-10 h-10 rounded-full bg-green-500 flex items-center justify-center text-white">
          <User className="w-6 h-6" />
        </div>

        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-gray-900 truncate">{contact.contact_name || contact.phone_number}</h3>
          <div className="flex items-center gap-2">
            <p className="text-xs text-gray-500">{contact.phone_number}</p>

            {connection && (
              <span className="flex items-center gap-1 text-xs text-green-600">
                <span className="w-2 h-2 bg-green-500 rounded-full"></span>
                WhatsApp conectado
              </span>
            )}

            {isRefreshing && !isInitialLoading && (
              <span className="text-xs text-gray-500 flex items-center gap-1">
                <Loader className="w-3 h-3 animate-spin" />
                actualizando
              </span>
            )}
          </div>
        </div>

        <button
          onClick={() => loadMessages({ reason: 'manual', showSpinner: false })}
          className="p-2 hover:bg-gray-100 rounded-full"
          title="Refrescar"
        >
          <RefreshCw className="w-5 h-5 text-gray-600" />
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

      {/* Mensajes */}
      <div
        ref={listRef}
        onScroll={() => {
          const el = listRef.current;
          if (!el) return;
          const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
          setIsNearBottom(near);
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
          [...new Map([...older, ...messages].map((m) => [m.id, m])).values()].map((msg) => {
            const normalized = {
              ...msg,
              message_content: msg.message_content ?? msg.message ?? '',
              message: msg.message ?? msg.message_content ?? '',
            };

            return (
              <div
                key={normalized.id}
                className={`flex ${normalized.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-md px-4 py-2 rounded-lg ${
                    normalized.direction === 'outbound' ? 'bg-[#d9fdd3]' : 'bg-white'
                  }`}
                >
                  <WhatsAppMediaMessage message={normalized} />

                  <div className="flex items-center justify-end gap-1 mt-1">
                    <span className="text-[10px] text-gray-500">
                      {new Date(normalized.created_at || normalized.timestamp || Date.now()).toLocaleTimeString('es-CL', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {normalized.direction === 'outbound' && getStatusIcon(normalized.status)}
                  </div>
                </div>
              </div>
            );
          })
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="shrink-0 bg-white border-t px-2 py-2 md:px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {sendNotice && <p role="alert" className="px-4 py-2 text-sm text-amber-800 bg-amber-50">{sendNotice}</p>}
        <div className="flex items-end gap-2 relative">
          <WhatsAppFileAttachment onSendFile={sendFile} disabled={isSending} />

          <textarea
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder="Escribe un mensaje..."
            rows={1}
            className="min-w-0 flex-1 px-4 py-2 border rounded-full resize-none focus:outline-none focus:ring-2 focus:ring-green-500"
          />

          {messageText.trim() ? (
            <button
              onClick={sendMessage}
              disabled={isSending}
              className="p-3 bg-green-500 text-white rounded-full hover:bg-green-600 disabled:bg-gray-300 disabled:cursor-not-allowed"
            >
              {isSending ? <Loader className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
            </button>
          ) : (
            <WhatsAppVoiceRecorder onSendAudio={sendAudio} disabled={isSending} />
          )}
        </div>
      </div>
    </div>
  );
}
