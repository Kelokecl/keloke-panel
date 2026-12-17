import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

const path = '/keloke-alerts/';
const supported = () => typeof Notification !== 'undefined' &&
  'serviceWorker' in navigator && 'PushManager' in window;
const findWorker = async () => {
  const worker = await navigator.serviceWorker.register('/keloke-notification-worker.js', { scope: path });
  if (worker.active && !worker.waiting) return worker;
  return new Promise((resolve, reject) => {
    const candidate = worker.installing || worker.waiting;
    if (!candidate) return worker.active ? resolve(worker) : reject(new Error('worker'));
    const timer = setTimeout(() => { candidate.removeEventListener('statechange', check); reject(new Error('worker')); }, 8000);
    function check() {
      if (candidate.state !== 'activated' && candidate.state !== 'redundant') return;
      clearTimeout(timer);
      candidate.removeEventListener('statechange', check);
      candidate.state === 'activated' ? resolve(worker) : reject(new Error('worker'));
    }
    candidate.addEventListener('statechange', check);
    check();
  });
};
const call = async (body) => {
  const { data, error } = await supabase.functions.invoke('whatsapp-push', { body });
  if (error || !data?.ok) throw new Error('push');
  return data;
};
export function useWhatsAppPush(adminId) {
  const [state, setState] = useState('off');
  const key = adminId ? `keloke-wa-push-confirmed:${adminId}` : '';
  useEffect(() => {
    if (!adminId || !supported() || Notification.permission !== 'granted') return;
    let alive = true;
    (async () => {
      const worker = await navigator.serviceWorker.getRegistration(path);
      const subscription = await worker?.pushManager.getSubscription();
      if (!subscription || !alive || localStorage.getItem(key) !== 'yes') return;
      if (alive) setState('on');
    })().catch(() => {});
    return () => { alive = false; };
  }, [adminId, key]);

  const toggle = async () => {
    if (!supported() || state === 'busy') return;
    const wasOn = state === 'on';
    setState('busy');
    try {
      if (!wasOn && await Notification.requestPermission() !== 'granted') {
        setState('denied');
        return;
      }
      if (!adminId) return;
      const worker = await findWorker();
      let subscription = await worker.pushManager.getSubscription();
      if (wasOn) {
        if (subscription) {
          await call({ op: 'unsubscribe', endpoint: subscription.endpoint });
          await subscription.unsubscribe();
        }
        localStorage.removeItem(key);
        setState('off');
        return;
      }
      if (!subscription) {
        const { publicKey } = await call({ op: 'key' });
        const bytes = Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/') + '='.repeat((4 - publicKey.length % 4) % 4)), c => c.charCodeAt(0));
        subscription = await worker.pushManager.subscribe({ applicationServerKey: bytes, userVisibleOnly: true });
      }
      await call({ op: 'subscribe', subscription: subscription.toJSON() });
      localStorage.setItem(key, 'yes');
      setState('on');
    } catch {
      setState(wasOn ? 'on' : 'failed');
    }
  };
  return { state, toggle, supported: supported() };
}
