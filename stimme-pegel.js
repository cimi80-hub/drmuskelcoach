/* Coach-Stimme gleichmäßig laut: Die Online-Stimmen schwanken im Satz um 5 bis 8 dB.
   Pegelt die fertige Tondatei vor dem Abspielen ein; bei jedem Fehler wird das Original gespielt. */
(function(g){
  const TARGET=-19, MAX=9, H=480;                      // Ziel in dBFS, höchste Korrektur in dB, Rahmen (20 ms bei 24 kHz)
  function level(x){
    const n=Math.ceil(x.length/H), e=new Float32Array(n), pk=new Float32Array(n); let top=0;
    for(let i=0;i<n;i++){ let s=0,p=0,k=0; for(let j=i*H;j<Math.min(x.length,(i+1)*H);j++,k++){ s+=x[j]*x[j]; const a=Math.abs(x[j]); if(a>p) p=a; } e[i]=s/(k||1); pk[i]=p; if(e[i]>top) top=e[i]; }
    if(top<1e-7) return x;
    const min=top*0.003, want=new Float32Array(n).fill(NaN);   // nur Sprache messen, Pausen (25 dB leiser) nicht anheben
    for(let i=0;i<n;i++){ let s=0,w=0; for(let k=-20;k<=20;k++){ const v=e[i+k]; if(v>min){ const c=1-Math.abs(k)/21; s+=v*c; w+=c; } } if(w>4) want[i]=Math.max(-MAX,Math.min(MAX,TARGET-10*Math.log10(s/w))); }
    let last=NaN; for(let i=0;i<n;i++) if(want[i]===want[i]){ last=want[i]; break; } if(last!==last) return x;
    for(let i=0;i<n;i++){ if(want[i]===want[i]) last=want[i]; else want[i]=last; }
    const G=new Float32Array(n+1);
    for(let i=0;i<n;i++){ let s=0,w=0; for(let k=-5;k<=5;k++) if(i+k>=0&&i+k<n){ s+=want[i+k]; w++; } G[i]=Math.pow(10,s/w/20); }
    for(let i=0;i<n;i++) G[i]=Math.min(G[i],0.95/(Math.max(pk[i-1]||0,pk[i],pk[i+1]||0)||1)); G[n]=G[n-1];   // nie übersteuern
    const y=new Float32Array(x.length); for(let j=0;j<x.length;j++){ const i=j/H|0, f=j/H-i; y[j]=x[j]*(G[i]*(1-f)+G[i+1]*f); } return y; }
  function wav(y,rate){ const b=new DataView(new ArrayBuffer(44+y.length*2)), t=(o,s)=>{ for(let i=0;i<s.length;i++) b.setUint8(o+i,s.charCodeAt(i)); };
    t(0,'RIFF'); b.setUint32(4,36+y.length*2,true); t(8,'WAVEfmt '); b.setUint32(16,16,true); b.setUint16(20,1,true); b.setUint16(22,1,true); b.setUint32(24,rate,true); b.setUint32(28,rate*2,true); b.setUint16(32,2,true); b.setUint16(34,16,true); t(36,'data'); b.setUint32(40,y.length*2,true);
    for(let i=0;i<y.length;i++) b.setInt16(44+i*2,Math.max(-1,Math.min(1,y[i]))*32767,true); return new Blob([b],{type:'audio/wav'}); }
  async function run(blob){ try{ const O=g.OfflineAudioContext||g.webkitOfflineAudioContext; const buf=await blob.arrayBuffer();
      const a=await Promise.race([new O(1,1,24000).decodeAudioData(buf),new Promise((_,no)=>setTimeout(()=>no(new Error('zu langsam')),1500))]);
      return wav(level(a.getChannelData(0)),a.sampleRate); }catch(e){ return blob; } }
  g.StimmePegel={level,run};
})(typeof window==='undefined'?globalThis:window);
