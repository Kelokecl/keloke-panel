import VoiceNote from './VoiceNote';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import AttachmentViewer,{formatOf,canPreview,sizeOf} from './AttachmentViewer';
import { Download, FileText } from 'lucide-react';

const isPrivatePath = (path) => typeof path === 'string' && /^(incoming|outgoing)\/[a-f0-9-]{36}$/.test(path);

export default function WhatsAppMediaMessage({ message }) {
  const type = message.message_type || 'text';
  const details = message.platform_response || {};
  const path = details.keloke_private_media;
  const legacyPath = details.storage_path;
  const [archive, setArchive] = useState(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [open,setOpen]=useState(false);
  const [retry,setRetry]=useState(0);
  const ext=formatOf(message.media_filename||'',message.media_mime_type);
  const fileName = (message.media_filename || ('archivo.'+ext)).replace(/[\u0000-\u001f/\\]/g, '_');
  useEffect(() => {
    if (!isPrivatePath(path)) return;
    let alive = true;
    const sign = async () => {
      try {
        const bucket = supabase.storage.from('keloke-wa-private');
        const [view, download] = await Promise.all([
          bucket.createSignedUrl(path, 3600),
          bucket.createSignedUrl(path, 3600, { download: fileName }),
        ]);
        if (alive) {setPreviewFailed(false);setArchive({ path, view: view.data?.signedUrl, download: download.data?.signedUrl });}
      } catch {
        if (alive) setArchive({ path });
      }
    };
    void sign();
    const timer = setInterval(() => void sign(), 45 * 60 * 1000);
    return () => { alive = false; clearInterval(timer); };
  }, [path, fileName,retry]);

  const entry = archive?.path === path ? archive : null;
  const url = isPrivatePath(path) ? entry?.view : (/^https:\/\//i.test(message.media_url||'') ? message.media_url : null);
  const downloadUrl = entry?.download || (url && typeof legacyPath === 'string' && /^inbound\/[0-9]+\/[\w.-]+$/.test(legacyPath)
    ? supabase.storage.from('whatsapp-media').getPublicUrl(legacyPath, { download: fileName }).data?.publicUrl
    : url);
  const caption = (message.message || '').trim().replace(/^\[(?:image|video|audio|voice|sticker|document)\](?:\s*|(?=\s))/i, '');
  if (['text', 'interactive', 'button', 'location'].includes(type)) {
    return <p className="text-sm whitespace-pre-wrap break-words">{message.message}</p>;
  }
  if (type === 'reaction') {
    return message.message && message.message !== '[reaction]'
      ? <p className="text-sm">Reaccionó: {message.message}</p>
      : <p className="text-sm opacity-75">Reacción sin emoji disponible</p>;
  }
  if (!url) {
    const reason = details.note === 'file_too_large' ? 'El adjunto supera el límite de archivo del panel.'
      : isPrivatePath(path) && !entry ? 'Abriendo adjunto…' : 'Adjunto no disponible en el historial.';
    return <div className="text-sm"><strong>{fileName}</strong><p>{reason}</p>{isPrivatePath(path)&&entry&&<button className="underline" onClick={()=>setRetry(v=>v+1)}>Reintentar</button>}{caption && <p>{caption}</p>}</div>;
  }

  if(!previewFailed&&['voice','audio'].includes(type))return <VoiceNote key={url} url={url} download={downloadUrl} name={fileName} fail={()=>setPreviewFailed(true)}/>;
  return (
    <div className="kw-media">
      {open && <AttachmentViewer key={url} url={url} download={downloadUrl} ext={ext} name={fileName} onClose={()=>setOpen(false)}/>}
      {!previewFailed && (['image','sticker'].includes(type)||['jpg','jpeg','png','webp','gif'].includes(ext)) &&
        <button className="block w-full" aria-label={'Ampliar '+fileName} onClick={()=>setOpen(true)}>
          <img src={url} alt={fileName} loading="lazy" className={type==='sticker'?'w-28 h-28 object-contain':'kw-photo'} onError={()=>setPreviewFailed(true)}/>
        </button>}
      {!previewFailed && type==='video' && <video controls playsInline preload="metadata" src={url} onError={()=>setPreviewFailed(true)}/>}
      {!previewFailed && ['voice','audio'].includes(type) && <audio controls preload="metadata" src={url} onError={()=>setPreviewFailed(true)}/>}
      {previewFailed && <p className="text-xs">Sin vista previa. Puedes descargar el archivo.</p>}
      <div className="kw-doc">
        <span className="kw-ext" data-pdf={ext==='pdf'}>{ext.toUpperCase().slice(0,5)}</span>
        <div className="min-w-0 flex-1"><strong className="block truncate" title={fileName}>{fileName}</strong>
          {sizeOf(message.media_size)} {canPreview(ext)&&<button className="inline-flex gap-1 items-center underline" onClick={()=>setOpen(true)}><FileText size={13}/>Ver {ext==='pdf'?'PDF':'texto'}</button>}
        </div>
        <a href={downloadUrl} download={fileName} rel="noopener noreferrer" aria-label={'Descargar '+fileName} className="p-2"><Download size={19}/></a>
      </div>
      {caption && caption!==fileName && <p className="text-sm whitespace-pre-wrap break-words">{caption}</p>}
    </div>
  );
}
