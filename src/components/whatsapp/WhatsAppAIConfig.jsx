import {useEffect,useState,useRef} from 'react'
import {supabase} from '../../lib/supabase'
import {Bot,Send,RotateCcw} from 'lucide-react'

const fields='id,auto_reply_enabled,reply_outside_schedule,start_time,end_time,days_enabled,training_data,ai_model,updated_at'
const panel='rounded-2xl border border-slate-700 p-4 space-y-3 bg-[#162329]'
const field='w-full rounded-xl bg-[#0b141a] border border-slate-600 p-3 text-base text-white'
export default function WhatsAppAIConfig({onConfigUpdate}){
 const [cfg,set]=useState(null),[status,note]=useState('Cargando agente…'),[busy,wait]=useState(false)
 const [history,chat]=useState([]),[draft,write]=useState(''),[error,warn]=useState(''),[thinking,think]=useState(false)
 const list=useRef()
 useEffect(()=>{if(list.current)list.current.scrollTop=list.current.scrollHeight},[history,thinking])
 async function load(){
   const {data,error}=await supabase.from('whatsapp_ai_config').select(fields).order('id').limit(1).maybeSingle()
   if(error||!data)return note('No se pudo leer la configuración.')
   set(data);note('')
 }
 useEffect(()=>{load()},[])
 function change(key,value){set({...cfg,[key]:value});note('Cambios sin guardar')}
 async function save(){
   if(!cfg.reply_outside_schedule&&(!cfg.days_enabled?.length||!cfg.start_time||!cfg.end_time||cfg.start_time===cfg.end_time))return note('Elige días y un horario válido.')
   wait(true)
   const {id,updated_at,ai_model,...values}=cfg
   const {data,error}=await supabase.from('whatsapp_ai_config').update({...values,updated_at:new Date().toISOString()}).eq('id',id).eq('updated_at',updated_at).select(fields).maybeSingle()
   wait(false)
   if(error||!data)return note('No se guardó. Vuelve a abrir el panel para leer la versión actual.')
   set(data);note('Configuración guardada');onConfigUpdate?.()
 }
 async function preview(e){
   e.preventDefault()
   const text=draft.trim()
   if(!text||thinking)return
   warn('');think(true)
   try{
     const {data,error}=await supabase.functions.invoke('whatsapp-send',{body:{op:'preview',text,history:history.slice(-10)}})
     if(error||!data?.preview?.text)throw Error()
     const a=data.preview
     chat([...history,{role:'cliente',content:text},{role:'keloke',content:a.text,label:a.human?'Pasa al equipo':a.used?'Agente IA':'Respuesta directa'}])
     write('')
   }catch{warn('No se pudo simular. Revisa la sesión de administrador e inténtalo otra vez.')}
   finally{think(false)}
 }
 if(!cfg)return <button className="p-5" onClick={load}>{status} · Reintentar</button>
 return <div className="min-h-full bg-[#0b141a] text-slate-100 p-4">
 <div className="max-w-3xl mx-auto space-y-4 pb-16">
 <header className="flex items-center gap-3"><Bot size={30} color="#37dfad"/><div><h2 className="font-semibold text-xl">Agente de ventas</h2><p className="text-sm text-slate-300">Keloke · {cfg.ai_model}</p></div></header>
 <section className={panel}>
 {[['auto_reply_enabled','Responder mensajes entrantes'],['reply_outside_schedule','Atender las 24 horas']].map(([key,label])=><label key={key} className="flex items-center justify-between gap-2">{label}<input type="checkbox" className="accent-emerald-400 w-5 h-5" checked={!!cfg[key]} onChange={e=>change(key,e.target.checked)}/></label>)}
 {!cfg.reply_outside_schedule&&<div><p>Horario de Santiago</p><div className="flex gap-2 my-2">{['start_time','end_time'].map((key,i)=><input key={key} type="time" aria-label={i?'Fin':'Inicio'} className={field+' min-w-0'} value={cfg[key]?.slice(0,5)||''} onChange={e=>change(key,e.target.value)}/>)}</div>
 <div className="flex flex-wrap gap-2">{['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map((day,i)=>{
 const id=String(i+1),days=cfg.days_enabled||[],on=days.includes(id)
 return <button key={id} aria-pressed={on} className={'rounded-full px-3 py-2 '+(on?'bg-emerald-800':'bg-slate-700')} onClick={()=>change('days_enabled',on?days.filter(d=>d!==id):[...days,id])}>{day}</button>})}</div></div>}
 <p className="text-sm text-slate-300">Los chats que tomas quedan en pausa hasta que los devuelvas a la IA. El equipo atiende reclamos, problemas de pago y solicitudes de atención personal.</p>
 <label className="block">Estilo y orientación comercial<textarea className={field+' mt-2'} rows={4} maxLength={1400} value={cfg.training_data||''} onChange={e=>change('training_data',e.target.value)}/></label>
 <button className="bg-emerald-400 rounded-full px-5 py-2 text-slate-950 font-semibold" disabled={busy} onClick={save}>{busy?'Guardando…':'Guardar cambios'}</button>
 <p role="status" className="text-sm">{status}</p></section>
 <section className={panel}><div className="flex justify-between items-center"><h3 className="font-semibold text-lg">Probar conversación</h3><button disabled={thinking} onClick={()=>{chat([]);write('');warn('')}} aria-label="Reiniciar prueba"><RotateCcw size={19}/></button></div>
 <p className="text-sm text-slate-300">Usa datos ficticios. La prueba usa la configuración guardada y puede consumir saldo de la API. No envía mensajes a WhatsApp.</p>
 <div ref={list} aria-live="polite" className="max-h-80 overflow-y-auto space-y-2">{history.map((m,i)=><div key={i} className={'whitespace-pre-wrap rounded-xl p-3 max-w-[90%] '+(m.label?'bg-slate-700':'ml-auto bg-emerald-800')} style={{overflowWrap:'anywhere'}}>{m.label&&<small className="block text-emerald-200">{m.label}</small>}{m.content}</div>)}{thinking&&<span>Consultando…</span>}</div>
 {error&&<p role="alert">{error}</p>}
 <form onSubmit={preview} className="flex gap-3"><input aria-label="Mensaje de prueba" disabled={thinking} className={field+' min-w-0'} placeholder="¿Tienen impresoras A4?" maxLength={600} value={draft} onChange={e=>write(e.target.value)}/><button aria-label="Simular respuesta" disabled={thinking||!draft.trim()} className="text-emerald-300 p-2"><Send/></button></form></section>
 </div></div>
}
