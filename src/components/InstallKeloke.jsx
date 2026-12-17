import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

let pendingPrompt;
let installed = false;
const listeners = new Set();
const update = () => listeners.forEach(sync => sync());
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    pendingPrompt = event;
    update();
  });
  window.addEventListener('appinstalled', () => {
    pendingPrompt = undefined;
    installed = true;
    update();
  });
}

export default function InstallKeloke() {
  const [isInstalled, setInstalled] = useState(installed);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const sync = () => setInstalled(installed || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true);
    listeners.add(sync);
    sync();
    return () => listeners.delete(sync);
  }, []);
  if (isInstalled) return null;

  async function install() {
    if (!pendingPrompt) {
      setHelp(value => !value);
      return;
    }
    const prompt = pendingPrompt;
    pendingPrompt = undefined;
    setBusy(true);
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch {
      setHelp(true);
    } finally {
      setBusy(false);
    }
  }

  return <div className="mt-2">
    <button type="button" className="subtle-button" disabled={busy} onClick={install} aria-expanded={help}>
      <Download size={15} /> {busy ? 'Instalando…' : 'Instalar app Keloke'}
    </button>
    {help && <p role="status" className="mt-2 max-w-xs text-xs text-slate-600">
      En Android, abre esta página en Chrome y toca ⋮ → Instalar aplicación o Añadir a pantalla de inicio.
      En iPhone, usa Safari → Compartir → Agregar a inicio.
    </p>}
  </div>;
}
