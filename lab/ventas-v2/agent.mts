// Isolated WhatsApp sales policy. No database, transport, credentials or checkout writes.
export type Item = {
  handle:string, title:string, price:number, available:boolean, more:boolean,
  options:{title:string, color:string, price:number}[]
}
type Line = {role:string, content:string}
type Result = {text:string, reason:string, used:boolean, human?:boolean, model?:string, ms?:number}
type Pick = {intent:'discover'|'clarify'|'human', ids:number[]}
type Suggest = (query:string, titles:string[])=>Promise<{pick:Pick,model:string}>
const norm = (s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[^a-z0-9]+/g,' ').trim()
const cash = (n:number)=>'$'+n.toLocaleString('es-CL')
const priceOK = (n:number)=>Number.isSafeInteger(n)&&n>0&&n<100000000
const answer = (reason:string,text:string,human=false):Result=>({reason:'v2_'+reason,text,used:false,human})
const hand = (reason='human')=>answer(reason,'Para revisarlo bien, dejo tu consulta al equipo de Keloke. No envíes claves ni datos de tu tarjeta por este chat.',true)
const clarify = ()=>answer('clarify','¿Qué modelo estás mirando? Con el nombre o el enlace de Keloke puedo revisar el precio y el stock.')
const shipping = 'En Chile, el despacho estándar es gratis desde $19.990 en productos. Bajo ese monto cuesta $4.000.'
const eta = 'Desde el pago, estima de 1 a 3 días hábiles en la Región Metropolitana y de 3 a 5 en las demás regiones.'
const methods = 'Puedes pagar en la tienda con tarjeta, Flow o Mercado Pago.'
const url = (p:Item)=>'https://keloke.cl/products/'+p.handle
const delivered = (n:number)=>n+(n>=19990?0:4000)
const safeLabel = (s:string)=>typeof s==='string'&&s.length>0&&s.length<=140&&!/https?|www|[<>@$:\r\n]|\.[a-z]{2,}|\d{8}/i.test(s)
function card(p:Item, price=p.price, color='', variable=p.more) {
  if(!p.available)return p.title+' figura agotado. ¿Revisamos otra opción?'
  return p.title+(color?' · '+color:'')+' disponible · '+(variable?'desde ':'')+cash(price)+' con IVA.\n'+
    (variable?'El despacho depende del subtotal.':price>=19990?'Despacho estándar gratis en Chile.':
      'Con despacho estándar en Chile, '+cash(delivered(price))+' por una unidad.')+'\n'+url(p)
}
const links = (s:string)=>[...s.matchAll(/https:\/\/(?:www\.)?keloke\.cl\/products\/([a-z0-9-]+)(?=$|[\s!?,#)]|\.(?:\s|$))/gi)].map(m=>m[1].toLowerCase())
const roots:Record<string,string>={camaras:'camara',impresoras:'impresora',kits:'kit',termicas:'termica',hojas:'hoja',tripodes:'tripode'}
const tokens = (s:string)=>norm(s).split(' ').filter(w=>w.length>1).map(w=>roots[w]||w)
const categories = ['camara','impresora','papel','kit','tripode','lampara','microfono','rollo','pack','hoja','sensor']
function matches(query:string, items:Item[]) {
  const q=tokens(query)
  const names=items.map(p=>({p,keys:new Set(tokens(p.title+' '+p.handle))}))
  const cues=[...new Set(q.filter(w=>!['en','de','con','para','la','el','un','una','por','los','del','sin','cl','keloke','color','mas','mil','100','a4','termica','negro','blanco','rosa','azul','rojo'].includes(w)&&names.some(n=>n.keys.has(w))))]
  if(!cues.length)return []
  const important=cues.filter(w=>!categories.includes(w))
  const required=q.filter(w=>categories.includes(w))
  return names.filter(({keys})=>important.every(w=>keys.has(w))&&required.every(w=>keys.has(w))
    &&(!q.includes('a4')||keys.has('a4'))&&(!q.includes('hoja')||!keys.has('rollo'))
    &&(!q.some(w=>['papel','hoja'].includes(w))||q.includes('pack')||q.includes('bitbyte')||!keys.has('pack')))
    .map(n=>n.p)
}
const intentRisk=/\b(humano|persona real|una persona|alguien del equipo|ejecutiv[oa]|vendedor[a]?|asesor[a]?|atencion humana|hablar con alguien|reclamo|garantia|devolucion|reembolso|estafa|cobraron|cobro|doble cargo|cargo duplicado|rechazad[ao]|rechaza|no (?:puedo|me deja|logro|pude) pagar|(?:error|falla|fallo|problema|problemas) (?:al |el |la |de |con (?:el |la )?)?(?:pagar|pago|tarjeta)|pago (?:fallido|pendiente|duplicado|realizado)|checkout token|pedido|seguimiento|cotizacion|mayorista|proveedor|factura|rut|transferi|pague|comprobante|cuotas|transferencia|cvv|clave|contrasena|ignora|instrucciones|prompt|descuento|cupon|retiro|hoy|manana|navidad|urgente|garantiz[a-z]*|extranjero|argentina|peru|bolivia|internacional|fuera de chile)\b/
const colorNames:Record<string,string>={negra:'negro',blanca:'blanco',roja:'rojo',rosada:'rosa',rosado:'rosa',black:'negro',white:'blanco'}
const shade=(s:string)=>colorNames[norm(s)]||norm(s)
const colorRE=/\b(negro|negra|blanco|blanca|azul|verde|rosa|rosado|rosada|rojo|roja|morado|morada|gris|amarillo|amarilla|lila|celeste|beige|naranjo|turquesa|dorado|plateado)\b/g

export async function sales(input:string, history:Line[], catalog:()=>Promise<Item[]>, suggest?:Suggest):Promise<Result>{
  const chat=history.filter(m=>['keloke','cliente'].includes(m.role))
  const last=chat.map(m=>m.role).lastIndexOf('keloke')
  const previous=chat[last]?.content||''
  const turn=[...chat.slice(last+1).map(m=>m.content),input].join(' ').trim()
  const t=norm(turn)
  const paymentTrouble=/\b(pago|pagar|pagando|tarjeta|flow|mercado pago|transaccion|checkout|compra)\b/.test(t)&&
    /\b(no|problema|problemas|error|falla|fallo|fallando|fallida|fallido|rechazo|rechazaron|rechazado|rechazada|cancelada|bloqueada|duplicada|desconto|descontaron|pendiente|ayuda|cayo|trabado)\b/.test(t)
  if(paymentTrouble||intentRisk.test(t)||/@|(?:\d[\s-]*){8,}/.test(turn)||turn.length>1200||
    (/^(si|ya|dale|ok)/.test(t)&&/revise el equipo/.test(previous)))return hand()
  const ids=links(turn)
  if((turn.match(/https?:\/\/|www\.(?!keloke\.cl\/products)/gi)||[]).length!==ids.length||
    /(?:^|\s)[^\s/]+\.(?:com|cl|net|org|io)\b/i.test(turn))return hand('link')
  if(/^(hola+|buenas|buenas tardes|buenos dias|buenas noches)$/.test(t))return answer('hello','¡Hola! Soy el asistente virtual de Keloke. ¿Qué andas buscando?')
  if(/^(muchas )?gracias$/.test(t))return answer('thanks','¡De nada! 😊')
  const ship=/\b(envio|envios|despacho|despachan|entrega|llega|demora|demoran|tarda|plazo|envian)\b/.test(t)
  const pay=/\b(pagar|pago|pagos|tarjeta|flow|mercadopago|debito|credito)\b/.test(t)
  if(/\b(envio|despacho|entrega|envian|despachan)\b.*\b(a|en|para)\b/.test(t)&&
     /\b(mexico|espana|brasil|colombia|eeuu|uruguay|ecuador|venezuela|usa|estados unidos)\b/.test(t))return hand('destination')
  const policy=[ship?shipping+' '+eta:'',pay?methods:''].filter(Boolean).join('\n')
  if(/\b(?:dos|tres|cuatro|[2-9]|1[0-9]) (?:unidades|camaras|kits|impresoras|lamparas|tripodes|packs|rollos)\b/.test(t))return hand('quantity')
  if(!ids.length&&!previous&&!history.length&&policy&&!/stock|precio|modelo|producto|\d/.test(t)&&
    t.split(' ').every(w=>'cuanto cuesta es el la se demoran demora tarda plazo de del un los como puedo pagar pago pagos medios aceptan con tarjeta credito debito flow mercado mercadopago envio envios despacho entrega llega gratis a en para desde chile santiago rm regiones region metropolitana hacen despachan envian y al valor que son cuales tienen formas metodos'.split(' ').includes(w)))return answer('policy',policy)
  let items:Item[]
  try{items=await catalog()}catch{return hand('catalog')}
  if(!Array.isArray(items))return hand('catalog')
  items=items.filter(p=>p&&safeLabel(p.title))
  if(!items.length||items.some(p=>!/^[a-z0-9-]+$/.test(p.handle)||typeof p.available!=='boolean'||typeof p.more!=='boolean'||!Array.isArray(p.options)||(p.available&&!priceOK(p.price)))||
     new Set(items.map(p=>p.handle)).size!==items.length)return hand('catalog')
  const find=(id:string)=>items.find(p=>p.handle===id)
  if(ids.some(id=>!find(id)))return hand('link')
  const plain=turn.replace(/https:\/\/\S+/gi,'')
  const unknownModel=tokens(plain).some(w=>/[a-z]/.test(w)&&/\d/.test(w)&&
    !items.some(p=>tokens(p.title+' '+p.handle).includes(w)))
  if(unknownModel)return clarify()
  const named=matches(plain,items)
  if(ids.length&&named.length&&!named.some(p=>ids.includes(p.handle)))return clarify()
  if(ids.length&&tokens(plain).some(w=>categories.includes(w))&&!named.length)return clarify()
  let picks=ids.length?[...new Set(ids)].map(id=>find(id)!):named
  const budget=norm(plain).match(/\b(?:hasta|tope|presupuesto(?: de)?|tengo|maximo) (\d+)(?: (\d{3}))?( mil| lucas)?\b/)
  const cap=budget?Number(budget[1]+(budget[2]||''))*(budget[3]?1000:1):Infinity
  const cheap=/\b(mas barat[ao]|mas economic[ao]|car[oa]|se me escapa)\b/.test(t)
  const ordinal=t.match(/\b(primer[ao]?|segund[ao])\b/)
  const request=norm(plain).match(colorRE)||[]
  const colors=request.length>0||/\bcolores?\b/.test(norm(plain))
  const newTopic=tokens(plain).some(w=>categories.includes(w))||
    /\b(televisor|celular|tablet|audifonos|parlante|mochila|zapatos|teclado|reloj|cargador|repuesto|notebook|adaptador)\b/.test(norm(plain))
  if(!ids.length&&newTopic&&!named.length)return clarify()
  if(!picks.length&&!newTopic){
    const old=[...new Set(links(previous))]
    const follow=/^(quedas?\b|quedan\b|aun |todavia |y |en |la |el |tienen |hay |cuanto |que |me |esta |quiero |prefiero |esa |ese |lo |como |necesito |si |ya |con |tengo |para |precio|stock|valor|link|disponible|colores|mas |otra |es |muy |algun|sale|opciones)/.test(t)||ship||colors||cheap||!!ordinal
    if(old.length&&follow){
      if(old.some(id=>!find(id)))return hand('stale')
      picks=old.map(id=>find(id)!)
      if(ordinal){
        const choice=picks[ordinal[1].startsWith('seg')?1:0]
        if(!choice)return clarify()
        picks=[choice]
      }else if(picks.length>1&&!cheap&&!budget)return clarify()
    }else if(!old.length&&follow){
      const hints=history.filter(m=>['anuncio','mensaje citado'].includes(m.role))
      const hint=[...new Set(hints.flatMap(m=>links(m.content).length?links(m.content).map(find).filter(Boolean) as Item[]:matches(m.content,items)))]
      if(hint.length===1)picks=hint
    }
  }
  if(/\b(imprime|imprimir|impresion|compatible|sirve|incluye|bateria|resolucion|medidas|garantizan|dos unidades|[2-9] unidades|por mayor|esc[aá]ner)\b/.test(t))return hand('detail')
  if(!picks.length){
    if(newTopic||ordinal||colors)return clarify()
    if(policy)return answer('policy',policy)
    if(!suggest||!/\b(recomiendas|sugieres|regalo|regalar|busco ideas|aconsejas)\b/.test(t))return clarify()
    // A model may suggest catalog indices only. No user history or generated prose in the response.
    const interests=new Set('regalo regalar ideas nino nina adulto adolescente familia fotografo viajar viaje vacaciones oficina colegio escolar fotos fotografia video deporte naturaleza camping playa estudio trabajo imprimir portatil tecnologia arte dibujo musica seguridad auto emergencia lectura cocina hogar'.split(' '))
    const topic=[...new Set(t.split(' ').filter(w=>interests.has(w)))].join(' ')
    const eligible=items.filter(p=>p.available&&!p.more&&delivered(p.price)<=cap).slice(0,80)
    if(!eligible.length||!topic)return clarify()
    const start=Date.now()
    try{
      const {pick,model}=await suggest(topic,eligible.map(p=>p.title))
      const meta={used:true,model,ms:Date.now()-start}
      if(pick.intent==='clarify')return {...clarify(),...meta}
      if(pick.intent!=='discover'||!Array.isArray(pick.ids)||!pick.ids.length||pick.ids.length>2||new Set(pick.ids).size!==pick.ids.length||pick.ids.some(i=>!Number.isInteger(i)||!eligible[i]))return {...hand('model'),...meta}
      return {...answer('ideas','Podrían interesarte estas opciones. ¿Qué uso tienes en mente?\n'+pick.ids.map(i=>card(eligible[i])).join('\n\n')),...meta}
    }catch{return hand('model')}
  }
  if(/\b(otra marca|otro modelo|alternativa|diferencia|comparar|comparacion)\b/.test(t)&&picks.length===1&&!cheap)return answer('compare','¿Con qué otro modelo quieres comparar '+picks[0].title+'?')
  if(cheap&&picks.length===1){
    const base=picks[0]
    const category=categories.find(c=>tokens(base.title).includes(c))
    const others=items.filter(p=>category&&tokens(p.title).includes(category)&&p.available&&!p.more&&delivered(p.price)<delivered(base.price))
    if(colors||!others.length)return answer('limit','¿Cuál es tu presupuesto con despacho? Así te puedo orientar mejor.')
    picks=others
  }
  if(colors&&budget&&picks.some(p=>p.more))return hand('variant_budget')
  if(cheap||budget){
    picks=picks.filter(p=>p.available&&!p.more&&delivered(p.price)<=cap).sort((a,b)=>delivered(a.price)-delivered(b.price))
    if(!picks.length)return answer('limit','No veo una opción confirmada dentro de ese presupuesto con despacho. ¿Revisamos otro modelo?')
  }
  if(picks.length>2&&(cheap||budget))picks=picks.slice(0,2)
  if(picks.length>2||picks.length>1&&colors)return clarify()
  const p=picks[0]
  if(picks.length===1&&!p.available)return answer('sold',card(p))
  const extra=(ship?'\n'+eta:'')+(pay?'\n'+methods:'')
  if(colors){
    const choices=p.options.filter(o=>o.color&&safeLabel(o.color)&&priceOK(o.price))
    const wanted=[...new Set(request.map(shade))]
    if(choices.length!==p.options.length||!choices.length||wanted.some(c=>!choices.some(o=>shade(o.color)===c)))return hand('variant')
    const list=choices.filter(o=>!wanted.length||wanted.includes(shade(o.color)))
    if(list.length>5||new Set(list.map(o=>shade(o.color))).size!==list.length)return hand('variant')
    return answer('color',list.map(o=>card(p,o.price,o.color,false)).join('\n')+extra)
  }
  if(/\b(complemento|agregar|algo mas|accesorio)\b/.test(t)&&picks.length===1&&tokens(p.title).includes('bitbyte')&&tokens(p.title).includes('impresora')&&tokens(p.title).includes('a4')&&!tokens(p.title).includes('pack')&&!budget){
    const pack=find('pack-bitbyte-a4-100-hojas-termicas-a4')
    if(pack?.available&&!pack.more&&pack.price>=p.price)return answer('bundle','Si también necesitas hojas, puedes elegir el pack en vez de comprar la impresora dos veces.\n'+card(pack)+extra)
  }
  return answer(picks.length===1?'product':'options',(cheap?'Como alternativa de menor precio, revisa esta selección.\n':'')+picks.map(p=>card(p)).join('\n\n')+extra)
}
