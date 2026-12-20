import {useState,useEffect,useRef} from 'react';
import {Camera,UserRound,Download,X} from 'lucide-react';
import {supabase} from '../../lib/supabase';
import {withProfile} from './addressBook';

async function resize(file){
  if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>10000000)throw Error();
  const img=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=180;
    const ctx=canvas.getContext('2d'),s=Math.min(img.width,img.height);
    ctx.fillStyle='#fff';ctx.fillRect(0,0,180,180);
    ctx.drawImage(img,(img.width-s)/2,(img.height-s)/2,s,s,0,0,180,180);
    return canvas.toDataURL('image/jpeg',.76);
  }finally{img.close()}
}
function downloadCard(name,phone,email){
  const clean=s=>s.replace(/[\r\n]/g,' ').replace(/([\\,;])/g,'\\$1');
  const lines=['BEGIN:VCARD','VERSION:3.0','FN:'+clean(name),'N:;'+clean(name)+';;;','TEL;TYPE=CELL:+'+phone.replace(/\D/g,'')];
  if(email)lines.push('EMAIL:'+clean(email));
  const url=URL.createObjectURL(new Blob([[...lines,'END:VCARD',''].join('\r\n')],{type:'text/vcard'}));
  const a=document.createElement('a');a.href=url;a.download='Contacto-Keloke.vcf';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

export default function WhatsAppClientModal({contact,onClose,onSave}){
  const dialog=useRef(null),picker=useRef(null);
  const [data,set]=useState(null),[error,warn]=useState(''),[busy,setBusy]=useState(false),[retry,again]=useState(0);
  const phone=contact.phone_number;
  useEffect(()=>{const d=dialog.current;d.showModal();return ()=>d.close()},[]);
  useEffect(()=>{
    let active=true;
    warn('');
    (async()=>{
      const {data:row,error}=await supabase.from('keloke_address_book').select('*').eq('phone_number',phone).maybeSingle();
      if(error)throw error;
      if(active)set(row||{display_name:contact.contact_name||'',email:'',address:'',notes:'',marketing:'pending',evidence:'',photo:null});
    })().catch(()=>{if(active)warn('No pudimos consultar la ficha.')});
    return ()=>{active=false};
  },[phone,retry]);
  const bind=k=>({value:data[k],onChange:e=>set({...data,[k]:e.target.value})});
  async function save(e){
    e.preventDefault();if(busy)return;
    const {updated_at,decision_recorded_at,...fields}=data;
    fields.display_name=fields.display_name.trim();fields.evidence=fields.evidence.trim();
    if(!fields.display_name)return warn('Escribe el nombre del contacto.');
    if(fields.marketing==='granted'&&fields.evidence.length<5)return warn('Indica cuándo y cómo autorizó las promociones.');
    setBusy(true);warn('');
    try{
      const q=supabase.from('keloke_address_book');
      const {data:row,error}=await (updated_at?q.update(fields).eq('phone_number',phone).eq('updated_at',updated_at):q.insert({...fields,phone_number:phone})).select('*').single();
      if(error||!row)throw error;
      onSave(withProfile(contact,row));onClose();
    }catch{warn('No se guardó. Revisa la conexión o vuelve a abrir la ficha para comprobar si cambió.')}
    finally{setBusy(false)}
  }
  return <dialog ref={dialog} className="kw-card" onCancel={e=>{e.preventDefault();if(!busy)onClose()}}>
    <form onSubmit={save}>
      <header><strong>{data?.updated_at?'Editar contacto':'Guardar contacto'}</strong><button type="button" disabled={busy} aria-label="Cerrar ficha" onClick={onClose}><X/></button></header>
      {!data&&!error&&<p>Abriendo ficha…</p>}
      {data&&<fieldset disabled={busy}>
        <div className="kw-face">{data.photo?<img src={data.photo} alt="Foto del contacto"/>:<UserRound size={42}/>}</div>
        <input hidden type="file" ref={picker} accept="image/jpeg,image/png,image/webp" aria-label="Archivo de foto" onChange={async e=>{
          const f=e.target.files?.[0];e.target.value='';if(!f)return;setBusy(true);warn('');
          try{const photo=await resize(f);set({...data,photo})}catch{warn('Usa JPG, PNG o WebP de hasta 10 MB.')}finally{setBusy(false)}
        }}/>
        <div className="kw-card-actions"><button type="button" onClick={()=>picker.current.click()}><Camera size={17}/>{data.photo?'Cambiar foto':'Añadir foto'}</button>
        {data.photo&&<button type="button" onClick={()=>set({...data,photo:null})}>Quitar foto</button>}</div>
        <p>+{phone.replace(/\D/g,'')} · {contact.original_name||contact.contact_name||'WhatsApp'}</p>
        <label>Nombre del contacto<input required maxLength={100} {...bind('display_name')}/></label>
        <label>Correo electrónico<input type="email" maxLength={254} {...bind('email')}/></label>
        <label>Dirección<input maxLength={300} {...bind('address')}/></label>
        <label>Notas privadas<textarea maxLength={1500} rows={2} {...bind('notes')}/></label>
        <label>Promociones por WhatsApp<select value={data.marketing} onChange={e=>set({...data,marketing:e.target.value,evidence:''})}>
          <option value="pending">Sin autorización registrada</option><option value="granted">Autorizó recibir promociones</option><option value="withdrawn">No enviar publicidad</option>
        </select></label>
        {data.marketing!=='pending'&&<label>Fecha y origen del permiso o baja<input maxLength={400} required={data.marketing==='granted'} placeholder="Fecha y referencia del mensaje" {...bind('evidence')}/></label>}
        <small>Registra solo permisos expresos. Guarda aquí también las solicitudes de baja. Esta ficha no envía mensajes.</small>
        {data.updated_at&&<button type="button" onClick={()=>downloadCard(data.display_name,phone,data.email)}><Download size={16}/> Descargar contacto (.vcf)</button>}
      </fieldset>}
      {error&&<p role="alert">{error}</p>}
      {data?<footer><button type="submit" disabled={busy}>{busy?'Procesando…':'Guardar en Keloke'}</button></footer>:error&&<button type="button" onClick={()=>again(x=>x+1)}>Reintentar</button>}
    </form>
  </dialog>
}
