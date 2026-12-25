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

export function physicalDisplaySize(width,height,pixelRatio) {
  if(![width,height,pixelRatio].every(v=>Number.isFinite(v)&&v>0))throw Error('Invalid display dimensions or pixel ratio');
  const w=Math.round(width*pixelRatio),h=Math.round(height*pixelRatio);
  if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1)throw Error('Invalid physical display size');
  return {width:w,height:h};
}

export class DisplayCalibration {
  #fontCalibration = null;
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
    let pixelRatio=window.devicePixelRatio;
    const updatePixelRatio=()=>{
      if(pixelRatio===window.devicePixelRatio)return;
      pixelRatio=window.devicePixelRatio;this.prepareFont();onChange();
    };
    window.addEventListener('resize',updatePixelRatio);
    const watchPixelRatio=()=>{
      const query=window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      query.addEventListener('change',()=>{updatePixelRatio();watchPixelRatio();},{once:true});
    };
    watchPixelRatio();
  }
  open(open){this.panel.hidden=!open;this.toggle.setAttribute('aria-expanded',String(open));if(open)document.querySelector('#font').focus();}
  prepareFont() {
    let size=this.settings.font;
    const mode=this.mode.value;
    if(this.gpuGlyphs&&mode!=='rgb'){
      const style=getComputedStyle(this.pre),ratio=window.devicePixelRatio;
      const key=JSON.stringify([size,mode,ratio,style.fontFamily,style.fontStyle,style.fontWeight]);
      // The ready promise tracks loading. Face identities also catch swaps of loaded fonts.
      const fonts=document.fonts,ready=fonts.status==='loaded'?fonts.ready:null;
      const faces=ready?Array.from(fonts):[];
      const cached=this.#fontCalibration;
      if(ready&&cached?.key===key&&cached.ready===ready&&
         cached.faces.length===faces.length&&faces.every((face,i)=>face===cached.faces[i])){
        size=cached.size;
      }else{
        this.pre.style.fontSize=`${size}px`;
        const baseStyle=getComputedStyle(this.pre),ctx=document.createElement('canvas').getContext('2d');
        if(!ctx)throw Error('Font measurement is unavailable');
        ctx.font=`${baseStyle.fontStyle} ${baseStyle.fontWeight} ${baseStyle.fontSize} ${baseStyle.fontFamily}`;
        const sample=mode==='braille'?'\u28ff':'M';
        const width=ctx.measureText(sample).width;
        if(!Number.isFinite(width)||width<=0||!Number.isFinite(ratio)||ratio<=0)throw Error('Invalid display font or pixel ratio');
        const target=Math.max(1,Math.round(width*ratio));
        const estimate=size*target/(width*ratio);let bestError=Infinity;
        for(let offset=-16;offset<=16;offset++){
          const candidate=estimate+offset/128;
          this.pre.style.fontSize=`${candidate}px`;
          const measured=getComputedStyle(this.pre);
          ctx.font=`${measured.fontStyle} ${measured.fontWeight} ${measured.fontSize} ${measured.fontFamily}`;
          const error=Math.abs(ctx.measureText(sample).width*ratio-target);
          if(error<bestError){bestError=error;size=candidate;}
        }
        this.#fontCalibration=ready&&fonts.status==='loaded'&&fonts.ready===ready?{key,ready,faces,size}:null;
      }
    }
    this.pre.style.fontSize=`${size}px`;
    this.pre.style.lineHeight=`${size}px`;
  }
  apply() {
    this.prepareFont();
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
