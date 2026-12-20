import {profiles,withProfile} from './whatsapp/addressBook';
import './whatsapp/inbox.css';
import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { AlertCircle, Loader, MessageCircle, Bot } from 'lucide-react';
import WhatsAppConversationsList from './whatsapp/WhatsAppConversationsList';
import WhatsAppChatView from './whatsapp/WhatsAppChatView';
import WhatsAppClientModal from './whatsapp/WhatsAppClientModal';
import WhatsAppAIConfig from './whatsapp/WhatsAppAIConfig';

export default function WhatsAppModule() {
  const [query, setQuery] = useSearchParams();
  const requestedId = query.get('m');
  const [connectionError,setConnectionError]=useState(false);
  const [connection, setConnection] = useState(null);
  const [selectedContact, setSelectedContact] = useState(null);
  const [showClientModal, setShowClientModal] = useState(false);
  const [bookVersion,refreshBook]=useState(0);
  const [modalContact, setModalContact] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [currentView, setCurrentView] = useState('chat'); // 'chat' o 'ai-config'
  const [aiConfig, setAiConfig] = useState(null);

  useEffect(() => {
    loadConnection();
    loadAIConfig();
  }, []);

  useEffect(() => {
    if (!/^\d{1,19}$/.test(requestedId ?? '')) return;
    let current = true;
    (async () => {
      const { data } = await supabase.from('whatsapp_messages')
        .select('phone_number,contact_name').eq('id', requestedId).eq('direction', 'inbound').maybeSingle();
      if (current && data?.phone_number) {
        const saved=await profiles([data.phone_number],new AbortController().signal).catch(()=>new Map());
        if(!current)return;
        setSelectedContact(withProfile(data,saved.get(data.phone_number)));
        setCurrentView('chat');
      }
      if (current) setQuery({}, { replace: true });
    })().catch(() => {});
    return () => { current = false; };
  }, [requestedId, setQuery]);

  async function loadConnection() {
    try {
      setIsLoading(true);setConnectionError(false);
      const { data, error } = await supabase
        .from('social_connections')
        .select('id,platform,is_active,phone_number_id,waba_id,updated_at')
        .eq('platform', 'whatsapp')
        .eq('is_active', true)
        .single();

      if (error) throw error;
      setConnection(data);
    } catch (err) {
      setConnectionError(true);
    } finally {
      setIsLoading(false);
    }
  }

  async function loadAIConfig() {
    try {
      const { data } = await supabase.from('whatsapp_ai_config').select('*').single();
      setAiConfig(data);
    } catch (err) {
      console.error('Error loading AI config:', err);
    }
  }

  function handleShowClientInfo(contact) {
    setModalContact(contact);
    setShowClientModal(true);
  }

  function handleCloseModal() {
    setShowClientModal(false);
    setModalContact(null);
  }

  function handleSaveContact(updated) {
    setSelectedContact(c=>c?.phone_number===updated.phone_number?updated:c);
    refreshBook(n=>n+1);
  }

  const isChatView = currentView === 'chat';
  const isMobileChatOpen = isChatView && !!selectedContact; // si hay chat seleccionado, en móvil ocultamos header

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader className="w-8 h-8 animate-spin text-green-500" />
      </div>
    );
  }

  if(connectionError)return <button className="kw-return w-full h-full" onClick={loadConnection}>No se pudo consultar la conexión. Toca para reintentar.</button>;
  if (!connection) {
    return (
      <div className="max-w-4xl mx-auto p-6">
        <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-6 text-center">
          <AlertCircle className="w-12 h-12 text-yellow-600 mx-auto mb-4" />
          <h2 className="text-xl font-semibold text-yellow-900 mb-2">WhatsApp no está conectado</h2>
          <p className="text-yellow-700 mb-4">
            Por favor, ve a la sección de Conexiones y conecta tu cuenta de WhatsApp Business
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="whatsapp-workspace flex flex-col">
      {!isChatView&&<button className="kw-return" onClick={()=>setCurrentView('chat')}>← Volver a chats</button>}
      {/* CONTENIDO */}
      {isChatView ? (
        <div className="flex-1 flex overflow-hidden relative">
          {/* LISTA:
              - Desktop: siempre visible
              - Móvil: se oculta si hay chat seleccionado */}
          <div className={`kw-list-wrap w-full md:w-96 shrink-0 ${selectedContact ? 'hidden md:block' : 'block'}`}>
            <WhatsAppConversationsList bookVersion={bookVersion} onProfile={handleShowClientInfo}
              onAI={()=>{setCurrentView('ai-config');setSelectedContact(null)}}
              onSelectContact={(c) => setSelectedContact(c)}
              selectedContact={selectedContact}
            />
          </div>

          {/* CHAT:
              - Desktop: siempre visible (derecha)
              - Móvil: visible solo si hay seleccionado */}
          <div className={`flex-1 min-w-0 ${selectedContact ? 'block' : 'hidden md:block'} relative`}>
            <WhatsAppChatView
              key={selectedContact?.phone_number || 'empty'}
              contact={selectedContact}
              connection={connection}
              onShowClientInfo={handleShowClientInfo}
              onBack={() => setSelectedContact(null)}
            />
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto bg-white text-gray-900">
          <WhatsAppAIConfig onConfigUpdate={loadAIConfig} />
        </div>
      )}

      {/* Modal cliente */}
      {showClientModal && modalContact && (
        <WhatsAppClientModal contact={modalContact} onClose={handleCloseModal} onSave={handleSaveContact} />
      )}
    </div>
  );
}
