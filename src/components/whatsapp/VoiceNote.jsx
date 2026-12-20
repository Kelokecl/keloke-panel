import {useEffect,useRef,useState} from 'react';
import {Play,Pause,Mic,Download} from 'lucide-react';
const clock=t=>Number.isFinite(t)?Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0'):'–:––';
export default function VoiceNote({url,download,name,fail}){
  const ref=useRef(null);
  const [playing,play]=useState(false),[pos,seek]=useState(0),[length,duration]=useState(0),[speed,rate]=useState(1);
  const [wave,setWave]=useState(null);
  useEffect(()=>{
    const pause=e=>{if(e.target!==ref.current&&e.target instanceof HTMLMediaElement)ref.current?.pause()};
    document.addEventListener('play',pause,true);
    return ()=>document.removeEventListener('play',pause,true);
  },[]);
  useEffect(()=>{
    if(!playing||wave||!window.OfflineAudioContext)return;
    const abort=new AbortController();
    (async()=>{
      const r=await fetch(url,{signal:abort.signal});
      if(!r.ok||Number(r.headers.get('content-length'))>5000000)return;
      const buf=await r.arrayBuffer();
      if(buf.byteLength>5000000||abort.signal.aborted)return;
      const audio=await new OfflineAudioContext(1,1,16000).decodeAudioData(buf);
      const data=audio.getChannelData(0),n=data.length/42;
      const peaks=Array.from({length:42},(_,i)=>{
        let max=0;for(let j=Math.floor(i*n);j<(i+1)*n;j+=4)max=Math.max(max,Math.abs(data[j]));
        return max;
      });
      if(!abort.signal.aborted){duration(audio.duration);setWave(peaks)}
    })().catch(()=>{});
    return ()=>abort.abort();
  },[playing,url,wave]);
  return <div className="kw-voice">
    <audio ref={ref} preload="metadata" src={url} onError={fail} onPlay={()=>play(true)} onPause={()=>play(false)}
      onDurationChange={e=>{if(Number.isFinite(e.target.duration))duration(e.target.duration)}} onTimeUpdate={e=>seek(e.target.currentTime)}/>
    <button title={playing?'Pausar':'Reproducir audio'} onClick={()=>playing?ref.current.pause():ref.current.play().catch(fail)}>{playing?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}</button>
    <div className="kw-track">
      <div>{wave?.map((h,i)=><b key={i} style={{height:3+Math.sqrt(h)*24,background:i/42<pos/length?'#56c6eb':'#a0aeaf'}}/>)}
      <input type="range" aria-label="Posición del audio" min="0" max={length||1} step=".01" disabled={!length} value={pos} onChange={e=>{ref.current.currentTime=Number(e.target.value);seek(Number(e.target.value))}}/></div>
      <small><Mic size={13}/>{clock(pos)} / {clock(length)}</small>
    </div>
    <button title="Velocidad" onClick={()=>{const v=speed===2?1:speed+.5;rate(v);ref.current.playbackRate=v}}>{speed}×</button>
    <a href={download} download={name} title="Descargar audio"><Download size={16}/></a>
  </div>
}
