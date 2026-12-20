import {useEffect,useRef,useState} from 'react';
import {supabase} from '../../lib/supabase';

async function request(body){
  const {data,error}=await supabase.functions.invoke('whatsapp-manual-reply',{body});
  if(error?.context instanceof Response)return error.context.json();
  return data;
}
export default function ResumeChat({phone,onClose,onSent}){
  const modal=useRef(null),lock=useRef(false);
  const [items,setItems]=useState(null),[permission,setPermission]=useState('pending');
  const [firstName,setName]=useState('');
  const [choice,select]=useState(null),[confirmed,confirm]=useState(false),[busy,sending]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    const d=modal.current;d.showModal();let alive=true;
    request({op:'list_templates',phone}).then(r=>{
      if(!alive)return;
      if(!r?.ok)throw Error();
      setItems(r.templates||[]);setPermission(r.marketing);
    }).catch(()=>{if(alive)setError('No se pudieron consultar las plantillas. Revisa los permisos de WhatsApp en Meta o vuelve a intentar.')});
    return ()=>{alive=false;d.close()};
  },[phone]);
  const personal=choice?.text.includes("{{1}}");
  const valid=!personal||/^[\p{L}][\p{L}\p{M} '’-]{0,39}$/u.test(firstName.trim());
  async function send(){
    if(!valid||!choice||!confirmed||lock.current)return;
    lock.current=true;sending(true);
    try{
      const result=await request({op:'template',phone,...choice,firstName:firstName.trim(),confirmed:true});
      if(!result?.ok){
        const errors={permission:'Este contacto no tiene el permiso requerido.',invalid_template:'La plantilla cambió. Abre de nuevo el selector.',rejected:'WhatsApp rechazó la plantilla.',templates_unavailable:'No se pudo validar la plantilla.'};
        setError(errors[result?.code]||'No se confirmó el envío. Revisa el chat antes de intentarlo otra vez.');
      }else onSent(result.saved);
    }catch{setError('No se confirmó el envío. Revisa el chat antes de volver a intentar.')}
    finally{sending(false)}
  }
  return <dialog className="kw-card" ref={modal} onCancel={e=>{e.preventDefault();if(!busy)onClose()}}>
    <header><strong>Retomar conversación</strong><button disabled={busy} onClick={onClose}>Cerrar</button></header>
    <section style={{padding:'12px 18px 20px'}}>
      <p>+{phone.replace(/\D/g,'')} · El borrador se conserva. Podrás enviarlo cuando el cliente responda.</p>
      {error?<p role="alert">{error}</p>:!items?<p>Consultando Meta…</p>:permission==='withdrawn'?<p>Marcado como «No enviar».</p>:!items.length?<p className="mt-4">No hay plantillas aprobadas compatibles. Puedes crear una en el administrador de WhatsApp.</p>:<>
        {items.map(t=>{
          const blocked=t.category==='MARKETING'&&permission!=='granted';
          return <button key={t.name+t.language} disabled={blocked||busy} style={{display:'block',width:'100%',textAlign:'left',marginTop:12,padding:12,borderRadius:12,border:'1px solid '+(choice===t?'#28d478':'#435354')}} onClick={()=>{select(t);confirm(false)}}>
            {t.category==='UTILITY'?'Servicio':'Marketing'} · {t.language} {blocked?'· Falta permiso':''}
            <span className="block mt-2 text-white whitespace-pre-wrap">{t.text}</span>
          </button>
        })}
        {personal&&<fieldset><label>Nombre del cliente<input maxLength={40} value={firstName} onChange={e=>{setName(e.target.value);confirm(false)}}/></label><p>{choice.text.replace('{{1}}',firstName.trim()||'…')}</p></fieldset>}
        {choice&&<><label style={{display:'flex',gap:10,alignItems:'center'}}><input type="checkbox" style={{width:20,flexShrink:0}} checked={confirmed} onChange={e=>confirm(e.target.checked)}/>Confirmo que tengo autorización y que este mensaje corresponde a la conversación. Meta puede cobrar el envío.</label>
        <footer><button disabled={!valid||!confirmed||busy} onClick={send}>{busy?'Enviando…':'Enviar solo esta plantilla'}</button></footer></>}
      </>}
      <a className="block mt-4 underline text-emerald-300" href="https://business.facebook.com/wa/manage/message-templates/" target="_blank" rel="noopener noreferrer">Administrar plantillas en Meta</a>
    </section>
  </dialog>
}
