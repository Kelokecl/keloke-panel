import { useState, useEffect } from 'react';
import { Search, Loader, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import WhatsAppConversationItem from './WhatsAppConversationItem';

const PAGE_SIZE = 25;
const REFRESH_MS = 30_000;

export default function WhatsAppConversationsList({ onSelectContact, selectedContact }) {
  const [contacts, setContacts] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(searchTerm.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    let disposed = false;
    let running = false;
    let pending = false;
    let debounceTimer;
    let controller;

    async function load() {
      if (disposed || document.hidden) return;
      if (running) {
        pending = true;
        return;
      }
      running = true;
      controller = new AbortController();
      const deadline = setTimeout(() => controller.abort(), 12_000);
      try {
        const { data, error } = await supabase.rpc(filter === 'all' ? 'keloke_whatsapp_inbox_page' : 'keloke_whatsapp_triage_page', {
          ...(filter === 'all' ? {} : { p_filter: filter }), p_search: query, p_offset: page * PAGE_SIZE, p_limit: PAGE_SIZE + 1,
        }).abortSignal(controller.signal);
        if (error) throw error;
        if (disposed) return;
        setContacts(data.slice(0, PAGE_SIZE));
        setHasNext(data.length > PAGE_SIZE);
        setLoadError(false);
      } catch {
        if (!disposed) setLoadError(true);
      } finally {
        clearTimeout(deadline);
        running = false;
        if (!disposed) {
          setIsLoading(false);
          if (pending) {
            pending = false;
            queueRefresh();
          }
        }
      }
    }

    function queueRefresh() {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(load, 150);
    }

    setIsLoading(true);
    setLoadError(false);
    load();
    const interval = setInterval(load, REFRESH_MS);
    document.addEventListener('visibilitychange', queueRefresh);
    const channel = supabase.channel('keloke-inbox-page-' + crypto.randomUUID())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'whatsapp_messages' }, queueRefresh)
      .subscribe(state=>{if(state==='SUBSCRIBED')queueRefresh()});
    return () => {
      disposed = true;
      controller?.abort();
      clearTimeout(debounceTimer);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', queueRefresh);
      void supabase.removeChannel(channel);
    };
  }, [page, query, retry, filter]);

  return (
    <div className="flex flex-col h-full bg-white border-r">
      {/* Buscador */}
      <div className="p-4 border-b">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar conversación..."
            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b px-2 py-2" aria-label="Filtros de conversaciones">
        {[['all','Todos'],['unread','No leídos'],['pending','Por atender']].map(([value,label]) => (
          <button key={value} type="button" aria-pressed={filter === value}
            className={`rounded-full px-2 py-1.5 text-sm ${filter === value ? 'bg-emerald-100 text-emerald-900 font-semibold' : 'bg-gray-100 text-gray-600'}`}
            onClick={() => { setFilter(value); setPage(0); }}>
            {label}
          </button>
        ))}
      </div>

      {/* Lista de conversaciones */}
      <div className="flex-1 overflow-y-auto">
        {loadError && (
          <div role="alert" className="p-3 text-sm text-amber-900 bg-amber-50">
            No pudimos actualizar la bandeja.
            <button className="inline-flex items-center gap-1 ml-2 underline" onClick={() => setRetry(x => x + 1)}>
              <RefreshCw className="w-3 h-3" /> Reintentar
            </button>
          </div>
        )}
        {isLoading ? (
          <div role="status" aria-label="Cargando conversaciones" className="p-6 flex justify-center">
            <Loader className="w-6 h-6 animate-spin text-green-500" />
          </div>
        ) : contacts.length === 0 && !loadError ? (
          <div className="text-center py-12 px-4">
            <p className="text-gray-500">
              {query ? 'No se encontraron conversaciones' : filter === 'pending' ? 'No hay chats por atender' : filter === 'unread' ? 'No hay chats no leídos' : 'No hay conversaciones activas'}
            </p>
          </div>
        ) : (
          contacts.map(({ contact, last_message, unread_count }) => (
            <WhatsAppConversationItem
              key={contact.id}
              contact={contact}
              lastMessage={last_message}
              unreadCount={unread_count}
              isActive={selectedContact?.phone_number === contact.phone_number}
              onClick={() => onSelectContact(contact)}
            />
          ))
        )}
      </div>
      {(page > 0 || hasNext) && (
        <div className="border-t p-3 flex justify-between text-sm">
          <button className="disabled:opacity-40" disabled={page === 0 || isLoading} onClick={() => setPage(p => p - 1)}>Anterior</button>
          <span>Página {page + 1}</span>
          <button className="disabled:opacity-40" disabled={!hasNext || isLoading} onClick={() => setPage(p => p + 1)}>Siguiente</button>
        </div>
      )}
    </div>
  );
}
