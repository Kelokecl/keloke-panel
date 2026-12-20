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
  const [connection, setConnection] = useState(null);
  const [selectedContact, setSelectedContact] = useState(null);
  const [showClientModal, setShowClientModal] = useState(false);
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
        setSelectedContact(data);
        setCurrentView('chat');
      }
      if (current) setQuery({}, { replace: true });
    })().catch(() => {});
    return () => { current = false; };
  }, [requestedId, setQuery]);

  async function loadConnection() {
    try {
      setIsLoading(true);
      const { data, error } = await supabase
        .from('social_connections')
        .select('id,platform,is_active,phone_number_id,waba_id,updated_at')
        .eq('platform', 'whatsapp')
        .eq('is_active', true)
        .single();

      if (error) throw error;
      setConnection(data);
    } catch (err) {
      console.error('Error loading connection:', err);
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

  function handleSaveContact() {
    if (selectedContact?.phone_number === modalContact?.phone_number) {
      // si quieres, acá luego actualizamos el state del contacto seleccionado
    }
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
    <div className="whatsapp-workspace flex flex-col bg-gray-100">
      {/* HEADER VERDE:
          - Desktop: siempre visible
          - Móvil: se oculta cuando entras a un chat (selectedContact) */}
      <div className={`${isMobileChatOpen ? 'hidden md:flex' : 'flex'} kw-brand bg-green-600 text-white px-4 md:px-6 py-4 items-center justify-between shadow-md`}>
        <div className="flex items-center gap-3 min-w-0">
          <MessageCircle className="w-8 h-8 shrink-0" />
          <div className="min-w-0">
            <h1 className="text-xl font-bold truncate">Keloke Atención</h1>
            <p className="text-sm text-green-100 truncate">{connection.phone_number_id ? 'Atención y ventas' : 'Conexión guardada'}</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {aiConfig?.is_enabled && (
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-purple-500 rounded-lg">
              <Bot className="w-4 h-4" />
              <span className="text-xs font-medium">IA Activa</span>
            </div>
          )}

          <div className="flex bg-green-700 rounded-lg p-1">
            <button
              onClick={() => {
                setCurrentView('chat');
              }}
              className={`px-3 md:px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                currentView === 'chat' ? 'bg-white text-green-600' : 'text-white hover:bg-green-600'
              }`}
            >
              <MessageCircle className="w-4 h-4 inline-block mr-2" />
              Chat
            </button>

            <button
              onClick={() => {
                setCurrentView('ai-config');
                setSelectedContact(null); // evitar “quedarse pegado” en chat al cambiar a IA
              }}
              className={`px-3 md:px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                currentView === 'ai-config' ? 'bg-white text-purple-600' : 'text-white hover:bg-green-600'
              }`}
            >
              <Bot className="w-4 h-4 inline-block mr-2" />
              IA
            </button>
          </div>
        </div>
      </div>

      {/* CONTENIDO */}
      {isChatView ? (
        <div className="flex-1 flex overflow-hidden relative">
          {/* LISTA:
              - Desktop: siempre visible
              - Móvil: se oculta si hay chat seleccionado */}
          <div className={`w-full md:w-96 border-r bg-white ${selectedContact ? 'hidden md:block' : 'block'}`}>
            <WhatsAppConversationsList
              onSelectContact={(c) => setSelectedContact(c)}
              selectedContact={selectedContact}
            />
          </div>

          {/* CHAT:
              - Desktop: siempre visible (derecha)
              - Móvil: visible solo si hay seleccionado */}
          <div className={`flex-1 min-w-0 bg-white ${selectedContact ? 'block' : 'hidden md:block'} relative`}>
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
        <div className="flex-1 overflow-y-auto">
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
