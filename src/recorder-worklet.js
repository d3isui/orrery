class Rec extends AudioWorkletProcessor {
    constructor(){ super(); this.on=false; this.bufL=new Float32Array(8192); this.bufR=new Float32Array(8192); this.n=0;
      this.port.onmessage=(e)=>{ if(e.data==='start'){this.on=true;this.n=0;} else if(e.data==='stop'){ this.flush(); this.on=false; this.port.postMessage({done:true}); } }; }
    flush(){ if(this.n>0){ this.port.postMessage({l:this.bufL.slice(0,this.n), r:this.bufR.slice(0,this.n)}); this.n=0; } }
    process(inputs){ const inp=inputs[0]; if(this.on && inp && inp.length){ const l=inp[0], r=inp[1]||inp[0];
        for(let i=0;i<l.length;i++){ this.bufL[this.n]=l[i]; this.bufR[this.n]=r[i]; this.n++; if(this.n===this.bufL.length) this.flush(); } }
      return true; }
  }
  registerProcessor('orrery-rec', Rec);
