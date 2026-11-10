// Exposure multiplies the scene's authored exposure.
const LIMITS={font:[5,16,8],exposure:[0.2,1.6,1],sharpness:[1,2,1]};

export function displaySettings(search='') {
  const params=new URLSearchParams(search),settings={};
  for(const [name,[min,max,fallback]] of Object.entries(LIMITS)){
    const raw=params.get(name),value=raw===null?fallback:Number(raw);
    if(raw!==null&&(!raw.trim()||!Number.isFinite(value)||value<min||value>max))throw Error(`${name} must be ${min}..${max}`);
    settings[name]=value;
  }
  settings.dither=params.get('dither')||'full';if(!['plain','full','hard'].includes(settings.dither))throw Error('Invalid dither style');
  return settings;
}

// The external text ABI is bounded. Oversized views retain centered native
// cells instead of stretching glyphs or allocating unbounded GPU buffers.
export function textGrid(width,height,cellWidth,lineHeight) {
  if(![width,height,cellWidth,lineHeight].every(v=>Number.isFinite(v)&&v>0))throw Error('Invalid display dimensions');
  return {columns:Math.max(1,Math.min(1024,Math.floor(width/cellWidth))),rows:Math.max(1,Math.min(512,Math.floor(height/lineHeight)))};
}

export class DisplayCalibration {
  constructor(pre,mode,gpuGlyphs,onChange) {
    this.pre=pre;this.mode=mode;this.gpuGlyphs=gpuGlyphs;this.revision=0;
    this.settings=displaySettings(location.search);
    this.panel=document.querySelector('#calibration');this.toggle=document.querySelector('#display');
    this.toggle.onclick=()=>this.open(this.panel.hidden);
    document.querySelector('#close-display').onclick=()=>this.open(false);
    this.panel.addEventListener('keydown',event=>{if(event.key==='Escape'){this.open(false);this.toggle.focus();}});
    for(const name of Object.keys(LIMITS))document.querySelector(`#${name}`).oninput=event=>{
      this.settings[name]=Number(event.target.value);this.apply();onChange();
    };
    document.querySelector('#dither').onchange=event=>{this.settings.dither=event.target.value;this.apply();onChange();};
    document.querySelector('#reset-display').onclick=()=>{this.settings=displaySettings();this.apply();onChange(true);};
    this.apply();
  }
  open(open){this.panel.hidden=!open;this.toggle.setAttribute('aria-expanded',String(open));if(open)document.querySelector('#font').focus();}
  apply() {
    this.pre.style.fontSize=`${this.settings.font}px`;this.pre.style.lineHeight=`${this.settings.font}px`;
    for(const name of Object.keys(LIMITS)){const value=this.settings[name];
      document.querySelector(`#${name}`).value=value;
      document.querySelector(`#${name}-value`).value=name==='font'?`${value} px`:`${value.toFixed(2)}x`;
    }
    document.querySelector('#dither').value=this.settings.dither;
    this.invalidateMeasurement();
    const url=new URL(location.href);for(const [name,value] of Object.entries(this.settings))url.searchParams.set(name,value);
    url.searchParams.set('mode',this.mode.value);
    history.replaceState(null,'',url);
    this.updateMode();
  }
  updateMode() {
    const rgb=this.mode.value==='rgb';
    document.querySelector('#font').disabled=rgb;
    document.querySelector('#sharpness').disabled=rgb||!this.gpuGlyphs;
    document.querySelector('#measure').disabled=rgb;
    document.querySelector('#dither').disabled=this.mode.value!=='braille'||new URLSearchParams(location.search).get('mapper')==='image';
    document.querySelector('#autotune').disabled=this.mode.value!=='braille'||new URLSearchParams(location.search).get('mapper')==='image';
  }
  invalidateMeasurement(){this.revision++;document.querySelector('#quality').textContent='--';}
  async measure(text,renderer) {
    // Offline cell reconstruction metric, not a glyph legibility score or an
    // FPS measurement. Reuse the Rust quality evaluator, never another JS one.
    const revision=this.revision;if(renderer.surfaceGpu)await text.surfaceCells(renderer,false);else if(!renderer.surfaceText)await text.referenceCells(renderer);
    const ptr=text.wasm.text_measure();if(!ptr)throw Error('Quality evaluator is unavailable');
    const [crispness,edgeF1]=new Float32Array(text.wasm.memory.buffer,ptr,4);
    if(revision===this.revision)document.querySelector('#quality').textContent=`Reference crispness ${crispness.toFixed(3)} | edge F1 ${edgeF1.toFixed(3)}`;
    return {crispness,edgeF1};
  }
}
