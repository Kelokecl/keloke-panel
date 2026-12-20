import {useState,useRef,useEffect} from 'react';
import {createPortal} from 'react-dom';
import {Video} from 'lucide-react';
import {supabase} from '../../lib/supabase';

const current=new Map();
export default function KelokeVideo({phone,closed,add}){
 const [open,setOpen]=useState(false),[room,setRoom]=useState(()=>current.get(phone)),[note,setNote]=useState(''),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 const valid=room && Date.parse(room.expires)>Date.now();
 const url=location.origin+'/sala.html#';
 const invite=valid?url+'g.'+room.id+'.'+room.guest:'';
 const enter=valid?url+'h.'+room.id+'.'+room.host:'';
 useEffect(()=>{if(!room)return;const t=setTimeout(()=>{if(current.get(phone)===room)current.delete(phone);setRoom(null)},Math.max(0,Date.parse(room.expires)-Date.now()));return()=>clearTimeout(t)},[room,phone]);
 async function create(){
  if(lock.current)return;setBusy(true);lock.current=true;setNote('');
  try{const {data,error}=await supabase.rpc('keloke_video_start');
   if(error||!data?.host||!data?.guest)throw Error();
   current.set(phone,data);setRoom(data)
  }catch{setNote('No se pudo crear la sala. Revisa la sesión de administrador o espera a que caduquen las salas anteriores.')}
  finally{lock.current=false;setBusy(false)}
 }
 async function closeRoom(){
  if(!valid||busy)return;
  setBusy(true);
  try{
   const {error,data}=await supabase.rpc('keloke_video_signal',{room:room.id,ticket:room.host,device:room.host,op:'end'});
   if(error||data?.state!=='closed')throw Error();
   current.delete(phone);setRoom(null);setNote('Sala cerrada. El enlace anterior ya no funciona.');
  }catch{setNote('No se pudo confirmar el cierre. Vuelve a intentar.')}finally{setBusy(false)}
 }
 const primary={display:'block',background:'#087763',color:'#fff',fontWeight:600,padding:'12px',width:'100%',textAlign:'center',borderRadius:14,margin:'10px 0'};
 return <><button type="button" title="Videollamada privada" aria-label="Videollamada privada" className="kw-btn" onClick={()=>{setOpen(true);setNote('')}}><Video size={19}/></button>
 {open&&createPortal(<div style={{position:'fixed',inset:0,zIndex:2147483000,background:'#061f25a8',display:'grid',placeItems:'center',padding:16}} onClick={()=>setOpen(false)}>
 <section onClick={e=>e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Videollamada privada" style={{maxWidth:400,width:'100%',background:'white',color:'#133430',fontSize:15,lineHeight:1.5,padding:22,borderRadius:22,maxHeight:'90dvh',overflow:'auto'}}>
 <div style={{display:'flex',justifyContent:'space-between',marginBottom:14}}><strong style={{fontSize:19}}>Videollamada privada</strong><button type="button" onClick={()=>setOpen(false)}>Cerrar</button></div>
 {valid?<><p>Invita al cliente antes de las {new Date(room.expires).toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'})}. Entra a la sala y admite su solicitud.</p>
 <button style={primary} disabled={closed||busy} onClick={()=>{if(add('Te invito a una videollamada privada con Keloke. Puedes entrar con cámara o solo audio desde tu navegador. El enlace vence a las '+new Date(room.expires).toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit',timeZone:'America/Santiago'})+' (hora de Chile).\n'+invite))setOpen(false);else setNote('No hay espacio en tu borrador o el enlace ya está incluido.')}}>{closed?'Ventana de WhatsApp cerrada':'Añadir invitación al borrador'}</button>
 <a href={enter} target="_blank" rel="noopener noreferrer" style={{...primary,background:'#e1f5ee',color:'#065846'}}>Entrar como anfitrión</a>
 <p style={{fontSize:13}}>Si la app no abre la sala, usa el enlace de anfitrión en Chrome. Solo tú debes usarlo.</p>
 <button onClick={async()=>{try{await navigator.clipboard.writeText(enter);setNote('Enlace privado del anfitrión copiado. No lo compartas.')}catch{setNote('Mantén pulsado Entrar como anfitrión para copiar el enlace.')}}} style={{textDecoration:'underline',margin:'10px 0'}}>Copiar mi acceso privado</button>
 <button disabled={busy} style={{...primary,color:'#a82d38',background:'#fff1ef'}} onClick={closeRoom}>Finalizar sala</button></>:<><p>Una sala para ti y un cliente. La invitación vence en 15 minutos y requiere tu admisión. No se envía ningún mensaje automáticamente.</p>
 <button disabled={busy||closed} style={primary} onClick={create}>{closed?'Ventana de WhatsApp cerrada':busy?'Preparando…':'Crear sala'}</button></>}
 {note&&<p role="status">{note}</p>}</section></div>,document.body)}</>
}