import {createPortal} from 'react-dom';
import {useEffect,useState} from 'react';
import {Volume2, VolumeX} from 'lucide-react';

let context, last=0;
const soundUrl='/Keloke.wav';
let decoded,loading;
function preloadTone(){
  if(!context||decoded||loading)return;
  loading=fetch(soundUrl).then(r=>{if(!r.ok)throw Error('audio');return r.arrayBuffer()})
    .then(bytes=>context.decodeAudioData(bytes)).then(buffer=>{decoded=buffer})
    .catch(()=>{}).finally(()=>{loading=null});
}
const key='keloke-inbox-sound';
function enabled(){try{return localStorage.getItem(key)!=='off'}catch{return true}}
function unlock(){
  try {
    context ||= new AudioContext();
    preloadTone();
    if(context.state==='suspended')void context.resume().catch(()=>{});
  }catch{/* No WebAudio on this device */}
}
export function incomingTone(force=false){
  if(!force && (document.hidden || !enabled() || Date.now()-last<900))return;
  unlock();
  if(!context)return;
  last=Date.now();
  if(decoded){
    const src=context.createBufferSource();src.buffer=decoded;
    src.connect(context.destination);src.start();return;
  }
  // Fallback while the WAV loads, or if the phone is offline.
  [659.25,987.77,1318.51].forEach((hz,i)=>{
    const t=context.currentTime+i*.094;
    const osc=context.createOscillator(),volume=context.createGain();
    osc.frequency.value=hz;
    volume.gain.setValueAtTime(.0001,t);
    volume.gain.exponentialRampToValueAtTime(.15,t+.012);
    volume.gain.exponentialRampToValueAtTime(.0001,t+.32);
    osc.connect(volume).connect(context.destination);
    osc.start(t);osc.stop(t+.34);
  });
}
export default function KelokeTone(){
  const [open,setOpen]=useState(false);
  const [on,setOn]=useState(enabled);
  useEffect(()=>{
    if(enabled())unlock();
    const start=()=>{if(enabled())unlock()};
    window.addEventListener('pointerdown',start);
    window.addEventListener('keydown',start);
    return ()=>{window.removeEventListener('pointerdown',start);window.removeEventListener('keydown',start)};
  },[]);
  return <div className="flex flex-wrap items-center gap-2">
    <button aria-pressed={on} onClick={()=>{try{localStorage.setItem(key,on?'off':'on')}catch{}setOn(!on);if(!on)incomingTone(true)}}
     className="flex gap-1 items-center" title="Sonido con la aplicación abierta">{on?<Volume2 size={16}/>:<VolumeX size={16}/>} {on?'Sonido':'Silencio'}</button>
    <button className="underline" onClick={()=>incomingTone(true)}>Probar tono</button>
  </div>
}
