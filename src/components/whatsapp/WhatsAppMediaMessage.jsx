import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Download } from 'lucide-react';

const isPrivatePath = (path) => typeof path === 'string' && /^(incoming|outgoing)\/[a-f0-9-]{36}$/.test(path);

export default function WhatsAppMediaMessage({ message }) {
  const type = message.message_type || 'text';
  const details = message.platform_response || {};
  const path = details.keloke_private_media;
  const legacyPath = details.storage_path;
  const [archive, setArchive] = useState(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const fileName = (message.media_filename || 'archivo').replace(/[\u0000-\u001f/\\]/g, '_');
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
        if (alive) setArchive({ path, view: view.data?.signedUrl, download: download.data?.signedUrl });
      } catch {
        if (alive) setArchive({ path });
      }
    };
    void sign();
    const timer = setInterval(() => void sign(), 45 * 60 * 1000);
    return () => { alive = false; clearInterval(timer); };
  }, [path, fileName]);

  const entry = archive?.path === path ? archive : null;
  const url = isPrivatePath(path) ? entry?.view : message.media_url;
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
    return <div className="text-sm"><p>{reason}</p>{caption && <p>{caption}</p>}</div>;
  }

  return (
    <div className="max-w-xs space-y-2">
      {!previewFailed && ['image', 'sticker'].includes(type) &&
        <img src={url} alt={type === 'sticker' ? 'Sticker' : 'Imagen adjunta'} loading="lazy"
          className={type === 'sticker' ? 'w-28 h-28 object-contain' : 'rounded-lg max-w-full h-auto'}
          onError={() => setPreviewFailed(true)} />}
      {!previewFailed && type === 'video' &&
        <video controls playsInline className="rounded-lg w-full" preload="metadata" src={url} onError={() => setPreviewFailed(true)} />}
      {!previewFailed && ['audio', 'voice'].includes(type) &&
        <audio controls className="w-full" preload="metadata" src={url} onError={() => setPreviewFailed(true)} />}
      {previewFailed && <p className="text-xs">Sin vista previa. Puedes intentar descargarlo.</p>}
      {caption && <p className="text-sm whitespace-pre-wrap break-words">{caption}</p>}
      <a href={downloadUrl} download={fileName} rel="noopener noreferrer"
        className="flex items-center gap-2 text-sm underline break-all">
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        Descargar {fileName}
      </a>
    </div>
  );
}
