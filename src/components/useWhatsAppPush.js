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
  if (error || !data?.ok) {
    const body = error?.context instanceof Response ? await error.context.json().catch(() => null) : data;
    throw new Error(body?.code || 'push');
  }
  return data;
};
export function useWhatsAppPush(adminId) {
  const [state, setState] = useState('off');
  const [testState, setTestState] = useState('');
  const key = adminId ? `keloke-wa-push-confirmed:${adminId}` : '';
  useEffect(() => {
    if (!adminId || !supported() || Notification.permission !== 'granted') return;
    let alive = true;
    async function check() {
      const worker = await navigator.serviceWorker.getRegistration(path);
      const subscription = await worker?.pushManager.getSubscription();
      if (!subscription || !alive || localStorage.getItem(key) !== 'yes') return;
      const { active } = await call({ op:'status', endpoint:subscription.endpoint });
      if (alive) setState(active ? 'on' : 'stale');
    }
    const verify = () => void check().catch(() => {});
    verify();
    window.addEventListener('focus',verify);
    return () => { alive = false; window.removeEventListener('focus',verify); };
  }, [adminId, key]);

  const toggle = async () => {
    if (!supported() || state === 'busy') return;
    const wasOn = state === 'on';
    setState('busy');
    setTestState('');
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
      if (subscription) {
        const { active } = await call({ op:'status', endpoint:subscription.endpoint });
        if (!active) {
          await subscription.unsubscribe();
          subscription = await worker.pushManager.getSubscription();
          if (subscription) throw new Error('could_not_replace');
        }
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
  const test = async () => {
    if (state !== 'on' || testState === 'sending') return;
    setTestState('sending');
    try {
      const worker = await findWorker();
      const subscription = await worker.pushManager.getSubscription();
      if (!subscription) throw new Error('device_missing');
      await call({ op:'test', endpoint:subscription.endpoint });
      setTestState('accepted');
    } catch (e) {
      if (['device_missing','device_expired'].includes(e.message)) {
        setState('stale');
        setTestState('');
      } else setTestState('failed');
    }
  };
  const localTest = async () => {
    if (!supported() || !adminId) return;
    if (Notification.permission !== 'granted') {
      setTestState('local-permission');
      return;
    }
    try {
      const worker = await findWorker();
      await worker.showNotification('Prueba local · Keloke', {
        body: 'Este aviso se generó en el teléfono, sin Internet.',
        icon: '/keloke-inbox-192.png',
        tag: 'keloke-local-notification-test',
        data: { target:'/whatsapp' },
      });
      setTestState('local-accepted');
    } catch (error) {
      setTestState(error?.name === 'NotAllowedError' ? 'local-permission' : 'local-failed');
    }
  };
  return { state, toggle, test, localTest, testState, supported: supported() };
}
