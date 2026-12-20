import {useState} from 'react';
import {X,Smile,Zap} from 'lucide-react';
const groups={
  Frecuentes:'😊 🙏 👍 ❤️ 😍 🙌 ✅ 🎉 👋 😃 😉 🤝 👌 😁 😅 😂 💚 ⭐ 🔥 💪 🥰 ✨ 📌 🚀',
  Caras:'😀 😄 🤗 😇 🥳 🫡 🥹 😎 😋 🤩 😘 😌 🧐 🤔 😐 😮 😢 😭 😓 😔 😬 😴 🤣 😜',
  Ventas:'🛍️ 🛒 📦 🚚 🏠 📍 🗺️ ⏳ 📆 🕐 💳 💸 🧾 🏦 🎁 🏷️ 💰 📲 💻 📷 🖨️ 🇨🇱 ⚠️ ❌',
  Gestos:'👋 👍 👎 👏 💪 ✌️ 👉 👇 👆 🤞 🫶 ✋ 🙋 🙇 💡 🥇 💯 🌟 💕 💙 💛 🧡 💜 🤍'
};
const shortcuts=[
 ['Saludo','¡Hola! 😊 Gracias por escribir a Keloke. ¿Qué producto te interesa?'],
 ['Despacho','¿En qué comuna necesitas recibirlo? Así te confirmo las opciones de despacho. 🚚'],
 ['Disponibilidad','¿Qué modelo y cuántas unidades necesitas? Te confirmo la disponibilidad.'],
 ['Compra','¿Quieres que te envíe el enlace de compra por aquí?'],
 ['Factura','¿Necesitas boleta o factura para tu compra?'],
 ['Seguimiento','¡Hola! ¿Pudiste revisar la información que te envié? Si tienes alguna duda, te ayudo. 😊']
];
export default function ChatTools({insert}){
  const [group,setGroup]=useState('Frecuentes'),[tab,setTab]=useState('');
  function pick(s){insert(s);if(tab==='quick')setTab('')}
  return <>
    {tab && <div className="kw-tools" onKeyDown={e=>{if(e.key==='Escape')setTab('')}}>
      <div className="flex items-center justify-between mb-2">
        <strong>{tab==='quick'?'Respuestas rápidas':'Emojis'}</strong>
        <button aria-label="Cerrar panel" onClick={()=>setTab('')}><X size={18}/></button>
      </div>
      {tab==='quick'?shortcuts.map(([title,body])=><button key={title} className="kw-shortcut" onClick={()=>pick(body)}>
        <strong>{title}</strong><span>{body}</span></button>):<>
        <div className="flex gap-1 flex-wrap">{Object.keys(groups).map(k=><button key={k} aria-pressed={group===k} className="kw-chip" onClick={()=>setGroup(k)}>{k}</button>)}</div>
        <div className="kw-grid">{groups[group].split(' ').map(s=><button key={s} onClick={()=>pick(s)}>{s}</button>)}</div>
      </>}
    </div>}
    <button type="button" title="Emojis" aria-expanded={tab==='emoji'} className="kw-btn" onClick={()=>setTab(tab==='emoji'?'':'emoji')}><Smile size={22}/></button>
    <button type="button" title="Respuestas rápidas" aria-expanded={tab==='quick'} className="kw-btn" onClick={()=>setTab(tab==='quick'?'':'quick')}><Zap size={19}/></button>
  </>
}
