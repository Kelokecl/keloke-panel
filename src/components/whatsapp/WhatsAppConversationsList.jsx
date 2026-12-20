import {profiles,withProfile} from './addressBook';
import {ContactRound,UserPlus} from 'lucide-react';
import { useState, useEffect } from 'react';
import { Search, Loader, RefreshCw, Archive, Star, Bot, Settings, MessageCircle, Clock3, EllipsisVertical, ArchiveRestore, X, SquarePen } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import WhatsAppConversationItem from './WhatsAppConversationItem';

const PAGE_SIZE = 25;
const REFRESH_MS = 30_000;

export default function WhatsAppConversationsList({ onSelectContact, selectedContact, onAI, bookVersion, onProfile }) {
  const [marks,setMarks]=useState(()=>{try{return JSON.parse(localStorage.getItem("kw-marks-v1"))||{}}catch{return {}}});
  const [bookError,setBookError]=useState(false);
  const [menu,setMenu]=useState(null);
  const [storageError,setStorageError]=useState(false);
  function mark(id,field){
    const next={...marks,[id]:{...marks[id],[field]:!marks[id]?.[field]}};
    setMarks(next);setMenu(null);
    try{localStorage.setItem('kw-marks-v1',JSON.stringify(next))}catch{setStorageError(true)}
  }
  const [contacts, setContacts] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const directory=['saved','allowed','blocked'].includes(filter);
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
        if(directory){
          const start=page*PAGE_SIZE;
          let req=supabase.from('keloke_address_book').select('display_name,phone_number,photo,marketing').order('display_name').order('phone_number');
          if(filter!=='saved')req=req.eq('marketing',filter==='allowed'?'granted':'withdrawn');
          if(query){
            const byNumber=/^[+0-9 ()-]+$/.test(query);
            req=req.ilike(byNumber?'phone_number':'display_name','%'+(byNumber?query.replace(/\D/g,''):query.replace(/[%_]/g,''))+'%');
          }
          const {data,error}=await req.range(0,start+PAGE_SIZE).abortSignal(controller.signal);
          if(error)throw error;
          if(disposed)return;
          setContacts(data.slice(0,start+PAGE_SIZE).map(r=>({contact:withProfile({id:r.phone_number,phone_number:r.phone_number},r)})));
          setHasNext(data.length>start+PAGE_SIZE);setLoadError(false);setBookError(false);return;
        }
        const triage=['unread','pending'].includes(filter);
        const rows=[];
        let offset=0,more=true;
        // Scan further only when a local filter hides part of the requested page.
        while(more && rows.length<=(page+1)*PAGE_SIZE){
          const {data,error}=await supabase.rpc(triage?'keloke_whatsapp_triage_page':'keloke_whatsapp_inbox_page',{
            ...(triage?{p_filter:filter}:{}),p_search:query,p_offset:offset,p_limit:PAGE_SIZE+1
          }).abortSignal(controller.signal);
          if(disposed)return;
          if(error)throw error;
          more=data.length>PAGE_SIZE;
          offset+=PAGE_SIZE;
          for(const row of data.slice(0,PAGE_SIZE)){
            const flag=marks[row.contact.id]||{};
            if(filter==='favorites'?!flag.star:filter==='archive'?!flag.archive:filter==='all'&&!query&&flag.archive&&!Number(row.unread_count))continue;
            rows.push(row);
          }
        }
        const visible=rows.slice(0,(page+1)*PAGE_SIZE);
        let saved=new Map();
        try{
          for(let i=0;i<visible.length;i+=25){
            const found=await profiles(visible.slice(i,i+25).map(r=>r.contact.phone_number),controller.signal);
            found.forEach((v,k)=>saved.set(k,v));
          }
          if(!disposed)setBookError(false);
        }catch{if(!disposed)setBookError(true)}
        if(disposed)return;
        setContacts(visible.map(r=>({...r,contact:withProfile(r.contact,saved.get(r.contact.phone_number))})));
        setHasNext(rows.length>(page+1)*PAGE_SIZE||more);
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

    setIsLoading(page===0);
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
  }, [page, query, retry, filter, marks,bookVersion]);

  const choose=value=>{setFilter(value);setContacts([]);setPage(0);setRetry(x=>x+1);setMenu(null)};
  const settings=()=>window.dispatchEvent(new Event('kw-settings'));
  const archived=Object.values(marks).filter(m=>m.archive).length;
  return (
    <section className="kw-list">
      <header><h1>{directory?'Contactos':<>Keloke <span>Atención</span></>}</h1>
        <button title="Actualizar bandeja" onClick={()=>setRetry(x=>x+1)}><RefreshCw size={19}/></button>
        <button title="Más opciones" onClick={settings}><EllipsisVertical/></button>
      </header>
      <label className="kw-find"><Search size={21}/><input type="search" placeholder="Buscar por nombre o teléfono" aria-label="Buscar chats" value={searchTerm} onChange={e=>setSearchTerm(e.target.value)}/></label>
      <div className="kw-chips" aria-label="Filtros de conversaciones">
        {(directory?[['saved','Guardados'],['allowed','Con permiso'],['blocked','No enviar']]:[['all','Todos'],['unread','No leídos'],['favorites','Favoritos'],['pending','Por atender']]).map(([value,label])=>(
          <button key={value} aria-pressed={filter===value} onClick={()=>choose(value)}>{label}</button>))}
      </div>
      <div className="kw-rows" key={filter+query}>
        {bookError&&<p role="alert">Agenda sin actualizar. Los chats siguen disponibles.</p>}
        {!directory&&<button className="kw-archive" aria-pressed={filter==='archive'} onClick={()=>choose(filter==='archive'?'all':'archive')}><Archive size={18}/>Archivados {archived>0&&<small>{archived}</small>}{filter==='archive'&&<X size={16}/>}</button>}
        {storageError&&<p role="alert">No se pudo guardar en este dispositivo.</p>}
        {loadError && (
          <div role="alert" className="p-3 text-sm text-amber-900 bg-amber-50">
            No pudimos actualizar la bandeja.
            <button className="inline-flex items-center gap-1 ml-2 underline" onClick={() => setRetry(x => x + 1)}>
              <RefreshCw className="w-3 h-3" /> Reintentar
            </button>
          </div>
        )}
        {isLoading && !page ? (
          <div role="status" aria-label="Cargando conversaciones" className="p-6 flex justify-center">
            <Loader className="w-6 h-6 animate-spin text-green-500" />
          </div>
        ) : contacts.length === 0 && !loadError ? (
          <div className="text-center py-12 px-4">
            <p className="text-gray-500">
              {directory?(query?'Sin coincidencias':filter==='allowed'?'Sin permisos registrados':filter==='blocked'?'Sin bajas registradas':'Abre un chat y toca el nombre para guardar el contacto.'):filter==='favorites'?'Usa ⋮ junto a un chat para añadirlo a favoritos.':filter==='archive'?'No hay chats archivados en este dispositivo.':query ? 'No se encontraron conversaciones' : filter === 'pending' ? 'No hay chats por atender' : filter === 'unread' ? 'No hay chats no leídos' : 'No hay conversaciones activas'}
            </p>
          </div>
        ) : (
          contacts.map(({ contact, last_message, unread_count }) => (
            <div key={contact.id} className="kw-row">
              <WhatsAppConversationItem contact={contact} lastMessage={directory?{message:'+'+contact.phone_number+' · '+({granted:'Con permiso',withdrawn:'No enviar',pending:'Sin permiso'}[contact.marketing])}:last_message} unreadCount={unread_count}
                isActive={selectedContact?.phone_number===contact.phone_number} onClick={()=>onSelectContact(contact)}/>
              {directory?<button title="Editar contacto" onClick={()=>onProfile(contact)}><ContactRound size={20}/></button>:<button title="Opciones de chat" onClick={()=>setMenu(contact)}>{marks[contact.id]?.star?<Star size={15} fill="currentColor"/>:<EllipsisVertical size={17}/>}</button>}
            </div>
          ))
        )}
        {hasNext&&<button className="kw-more" onClick={()=>setPage(p=>p+1)}>Ver más conversaciones</button>}
      </div>
      <nav className="kw-tabs">
        {[[MessageCircle,'Chats',()=>{choose('all');setSearchTerm('')},!directory&&filter!=='pending'],[Clock3,'Pendientes',()=>choose('pending'),filter==='pending'],[ContactRound,'Contactos',()=>{choose('saved');setSearchTerm('')},directory],[Bot,'Asistente',onAI,false],[Settings,'Ajustes',settings,false]].map(([Icon,label,action,selected])=>
          <button key={label} onClick={action} aria-pressed={selected}><i><Icon size={21}/></i>{label}</button>)}
      </nav>
      {menu&&<div className="kw-mask" onClick={()=>setMenu(null)} onKeyDown={e=>{if(e.key==='Escape')setMenu(null)}}>
        <div role="dialog" aria-label="Opciones de conversación" onClick={e=>e.stopPropagation()}>
          <strong>{menu.contact_name||menu.phone_number}</strong>
          <button autoFocus onClick={()=>{onProfile(menu);setMenu(null)}}><UserPlus size={19}/>{menu.saved?'Editar contacto':'Guardar contacto'}</button>
          <button onClick={()=>mark(menu.id,'star')}><Star size={19}/>{marks[menu.id]?.star?'Quitar de favoritos':'Añadir a favoritos'}</button>
          <button onClick={()=>mark(menu.id,'archive')}><ArchiveRestore size={19}/>{marks[menu.id]?.archive?'Desarchivar':'Archivar'}</button>
          <small>Solo en este dispositivo. Los chats con mensajes sin leer siguen visibles.</small>
          <button onClick={()=>setMenu(null)}>Cerrar</button>
        </div>
      </div>}
    </section>
  );
}
