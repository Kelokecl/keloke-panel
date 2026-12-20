import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {X, ZoomIn, ZoomOut, ChevronLeft, ChevronRight, Download} from 'lucide-react';

export function formatOf(name='', mime='') {
  const ext = name.toLowerCase().match(/\.([a-z0-9]{1,8})$/)?.[1];
  const m = (mime||'').toLowerCase().split(';')[0];
  const simple = {'image/jpeg':'jpg','image/png':'png','application/pdf':'pdf','text/plain':'txt',
    'image/webp':'webp','application/msword':'doc','audio/mpeg':'mp3','audio/mp4':'m4a'};
  return simple[m] || ext || m.split('/')[1]?.slice(0,10) || 'archivo';
}
const previewDocs=['pdf','txt','csv','docx','xlsx','pptx'];
export const canPreview = ext => previewDocs.includes(ext);
export const sizeOf = n => n>0 ? (n>=1048576 ? (n/1048576).toFixed(1)+' MB' : Math.ceil(n/1024)+' KB') : '';

function Pdf({url,zoom}) {
  const [pdf,setPdf]=useState(null), [page,setPage]=useState(1), [failed,setFailed]=useState(false);
  const canvas=useRef(null);
  useEffect(()=>{
    let task,alive=true;
    (async()=>{
      const [lib,worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'),import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]);
      if(!alive)return;
      lib.GlobalWorkerOptions.workerSrc=worker.default;
      task=lib.getDocument({url,isEvalSupported:false,enableXfa:false,maxImageSize:16000000,stopAtErrors:false});
      task.onPassword=()=>{if(alive)setFailed(true)};
      const doc=await task.promise;
      if(alive)setPdf(doc);
    })().catch(()=>{if(alive)setFailed(true)});
    return ()=>{alive=false;task?.destroy().catch(()=>{})};
  },[url]);
  useEffect(()=>{
    if(!pdf)return;
    let render,active=true;
    pdf.getPage(page).then(p=>{
      if(!active || !canvas.current)return;
      const box=p.getViewport({scale:1});
      const viewport=p.getViewport({scale:Math.min(1850/box.width,2600/box.height)});
      const el=canvas.current;
      el.width=viewport.width;el.height=viewport.height;
      render=p.render({canvas:el,viewport,canvasContext:el.getContext('2d')});
      return render.promise;
    }).catch(()=>{if(active)setFailed(true)});
    return ()=>{active=false;render?.cancel()};
  },[pdf,page]);
  if(failed)return <p role="alert">PDF protegido o ilegible. Descárgalo para abrirlo en tu lector.</p>;
  if(!pdf)return <p role="status">Abriendo PDF…</p>;
  return <><div className="kw-stage"><canvas ref={canvas} aria-label={'Página '+page} style={{width:zoom+'%',maxWidth:zoom*9+'px'}}/></div>
    <div className="kw-controls"><button aria-label="Página anterior" disabled={page===1} onClick={()=>setPage(page-1)}><ChevronLeft/></button>
    <span aria-live="polite">{page} / {pdf.numPages}</span>
    <button aria-label="Página siguiente" disabled={page===pdf.numPages} onClick={()=>setPage(page+1)}><ChevronRight/></button></div></>;
}

// Extract plain text only. Never render document HTML or send private files to an external viewer.
async function officeText(bytes,ext) {
  const {unzipSync,strFromU8}=await import('fflate');
  let remaining=6*1024*1024, count=0;
  const files=unzipSync(bytes,{filter:f=>{
    if(!/^(word\/document|ppt\/slides\/slide\d+|xl\/(sharedStrings|worksheets\/sheet\d+))\.xml$/.test(f.name))return false;
    if(++count>60 || (remaining-=f.originalSize)<0 || f.originalSize>150*f.size)throw Error();
    return true;
  }});
  const parse=k=>{
    const str=strFromU8(files[k]);
    if(/<!DOCTYPE/i.test(str))throw Error();
    return new DOMParser().parseFromString(str,'application/xml');
  };
  const tags=(node,n)=>Array.from(node.getElementsByTagNameNS('*',n));
  const strings=files['xl/sharedStrings.xml']?tags(parse('xl/sharedStrings.xml'),'si').map(e=>e.textContent):[];
  return Object.keys(files).filter(k=>!k.includes('sharedStrings')).sort((a,b)=>a.localeCompare(b,'es',{numeric:true})).map(k=>{
    const doc=parse(k);
    if(ext==='xlsx')return tags(doc,'row').map(row=>tags(row,'c').map(c=>c.getAttribute('t')==='s'?strings[tags(c,'v')[0]?.textContent]:c.textContent).join(' | ')).join('\n');
    return tags(doc,'p').map(p=>tags(p,'t').map(t=>t.textContent).join('')).join('\n');
  }).join('\n\n').trim();
}
function DocumentText({url,ext,zoom}) {
  const [text,setText]=useState('Cargando…');
  useEffect(()=>{
    const abort=new AbortController();
    (async()=>{
      const response=await fetch(url,{signal:abort.signal});
      if(!response.ok||Number(response.headers.get('content-length'))>16*1024*1024)throw Error();
      const bytes=new Uint8Array(await response.arrayBuffer());
      const content=['txt','csv'].includes(ext)?new TextDecoder().decode(bytes):await officeText(bytes,ext);
      if(!content)throw Error();
      if(!abort.signal.aborted)setText(content.slice(0,100000)+(content.length>100000?'\n… Vista recortada':''));
    })().catch(()=>{if(!abort.signal.aborted)setText('No se pudo extraer el texto. Descarga el documento para verlo completo.')});
    return ()=>abort.abort();
  },[url,ext]);
  return <div className="kw-stage"><pre className="kw-text" style={{fontSize:zoom*.16}}>Vista de texto · {ext.toUpperCase()}{'\n\n'}{text}</pre></div>;
}

export default function AttachmentViewer({url,name,ext,download,onClose}) {
  const dialog=useRef(null);
  const [zoom,setZoom]=useState(100);
  useEffect(()=>{const el=dialog.current;el.showModal();return ()=>el.close()},[]);
  return createPortal(<dialog className="kw-view" ref={dialog} onCancel={onClose} aria-label={'Vista previa de '+name}>
    <header><button aria-label="Cerrar vista previa" onClick={onClose}><X/></button>
    <strong className="truncate flex-1">{name}</strong>
    <button aria-label="Alejar" disabled={zoom<=50} onClick={()=>setZoom(zoom-25)}><ZoomOut/></button>
    <button aria-label="Acercar" disabled={zoom>=300} onClick={()=>setZoom(zoom+25)}><ZoomIn/></button>
    <a href={download||url} rel="noreferrer" download={name} aria-label="Descargar archivo"><Download/></a></header>
    {ext==='pdf'?<Pdf url={url} zoom={zoom}/>:canPreview(ext)?<DocumentText url={url} ext={ext} zoom={zoom}/>:
      <div className="kw-stage"><img alt={name} src={url} style={{width:zoom+'%',maxHeight:zoom===100?'100%':'none'}}/></div>}
  </dialog>,document.body);
}
