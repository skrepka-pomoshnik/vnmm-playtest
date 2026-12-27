// Production Rust surface mapping and real Unicode; GPU glyph presentation.
// Quiet time after the last GPU-glyph frame before its selectable text is written.
export const OVERLAY_SETTLE_MS=50;
export class TextPresenter {
  #fontMeasurement = null;
  static async create(element) {
    const response=await fetch('./text.wasm');if(!response.ok)throw Error('Text mapper is missing. Run make web-text, then restart the game.');
    const {instance}=await WebAssembly.instantiate(await response.arrayBuffer(),{});
    return new TextPresenter(element,instance.exports);
  }
  constructor(element,exports){
    this.element=element;this.wasm=exports;this.columns=0;this.rows=0;this.overlayStale=false;this.overlayTimer=0;
    // The transparent overlay only matters once someone can read it. Writing it
    // every moving frame re-shapes most rows and was the largest main-thread
    // cost of a card drag, so it syncs when motion settles and right before a
    // selection, pointer press or focus inside the text can observe it.
    const flush=()=>this.flushOverlay(true);
    element.addEventListener('pointerdown',flush,{capture:true});element.addEventListener('focusin',flush,{capture:true});
    document.addEventListener('selectstart',flush,{capture:true});
  }
  // Writes the latest published Unicode into the selectable GPU-glyph overlay.
  // `force` also replaces a selection the user is holding on stale text.
  flushOverlay(force=false){
    clearTimeout(this.overlayTimer);this.overlayTimer=0;
    if(!this.overlay||!this.overlayStale)return;
    const selection=document.getSelection();
    if(!force&&selection&&!selection.isCollapsed&&selection.rangeCount&&this.element.contains(selection.getRangeAt(0).commonAncestorContainer)){
      // Keep what the user is selecting; retry once the selection is released.
      this.overlayTimer=setTimeout(()=>this.flushOverlay(),OVERLAY_SETTLE_MS);return;
    }
    // Only changed lines need native text shaping; color runs stay on GPU.
    for(let y=0;y<this.rows;y++){const value=this.text.slice(y*(this.columns+1),(y+1)*(this.columns+1));if(this.overlay[y].node.data!==value)this.overlay[y].node.data=value;}
    this.overlayStale=false;this.overlayFrameId=this.frameId;
  }
  fontMetrics(mode=this.mode) {
    const style=getComputedStyle(this.element),font=`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const lineHeight=parseFloat(style.lineHeight),ratio=window.devicePixelRatio;
    const fonts=document.fonts,ready=fonts?.status==='loaded'?fonts.ready:null;
    const faces=ready?Array.from(fonts):[];
    const cached=this.#fontMeasurement;
    if(ready&&cached?.mode===mode&&cached.ratio===ratio&&cached.ready===ready&&
       cached.metrics.font===font&&cached.metrics.lineHeight===lineHeight&&
       cached.faces.length===faces.length&&faces.every((face,i)=>face===cached.faces[i])){
      return {...cached.metrics};
    }
    const ctx=document.createElement('canvas').getContext('2d');if(!ctx)throw Error('Font measurement is unavailable');ctx.font=font;
    const cellWidth=ctx.measureText(mode==='braille'?'\u28ff':'M').width,spaceWidth=ctx.measureText(' ').width;
    if(mode==='braille')for(let code=0x2800;code<=0x28ff;code++)if(Math.abs(ctx.measureText(String.fromCodePoint(code)).width-cellWidth)>.01)throw Error('Braille presentation requires uniform glyph advances');
    const metrics={font,cellWidth,lineHeight,spaceWidth};
    this.#fontMeasurement=ready&&fonts.status==='loaded'&&fonts.ready===ready?{mode,ratio,ready,faces,metrics:{...metrics}}:null;
    return metrics;
  }
  configureGlyphs(renderer,view,sharpness=1) {
    if(!renderer.glyphs)throw Error('GPU glyph presenter is not installed');
    const {font,cellWidth,lineHeight,spaceWidth}=this.fontMetrics(),rect=view.getBoundingClientRect();
    const advance=cellWidth*devicePixelRatio,snapAdvance=Math.abs(advance-Math.round(advance))<0.01;
    renderer.glyphs.configure(renderer.canvas,{columns:this.columns,rows:this.rows,cellWidth,lineHeight,font,width:rect.width,height:rect.height,pixelRatio:devicePixelRatio,sharpness,snapAdvance});
    this.element.style.width=`${this.columns*cellWidth}px`;this.element.style.height=`${this.rows*lineHeight}px`;
    // A browser may choose a wider fallback font for Braille than for spaces.
    this.element.style.wordSpacing=`${cellWidth-spaceWidth}px`;
  }
  resize(columns,rows,mode) {
    if(!Number.isInteger(columns)||!Number.isInteger(rows)||columns<1||rows<1||columns>1024||rows>512)throw Error('Invalid text grid');
    if(!['ascii','braille'].includes(mode))throw Error('Invalid text mode');
    if(this.columns===columns&&this.rows===rows&&this.mode===mode)return;
    if(!this.wasm.text_resize(columns,rows,mode==='braille'?1:0))throw Error(`Unsupported text grid ${columns}x${rows}`);
    if(this.overlayStyle){Object.assign(this.element.style,this.overlayStyle);this.overlayStyle=null;}clearTimeout(this.overlayTimer);this.overlayStale=false;this.overlay=null;
    this.columns=columns;this.rows=rows;this.mode=mode;
    this.width=this.wasm.text_width();this.height=this.wasm.text_height();
    this.previous=new Uint32Array(columns*rows*3).fill(0xffffffff);this.rowNodes=[];this.tiles=[];
    this.cpuCells=new Uint32Array(columns*rows*3);
    this.nativeRevision=null;
    this.characters=new Uint16Array((columns+1)*rows);
    this.decoder=new TextDecoder('utf-16le');
    for(let y=0;y<rows;y++){
      const row=document.createElement('span'),tiles=[];row.style.cssText='display:block;height:1lh';
      for(let x=0;x<columns;x+=16){const tile=document.createElement('span');tile.style.cssText=`display:inline-block;vertical-align:top;contain:strict;height:1lh;width:${Math.min(16,columns-x)}ch`;tiles.push({element:tile,runs:[],active:0});row.append(tile);}
      row.append(document.createTextNode('\n'));this.tiles.push(tiles);this.rowNodes.push(row);
      this.characters[y*(columns+1)+columns]=10;
    }
    this.element.replaceChildren(...this.rowNodes);
  }
  async referenceCells(renderer) {
    const start=performance.now();
    const pixels=new Uint8Array(this.wasm.memory.buffer,this.wasm.text_input_ptr(),this.width*this.height*4);
    await renderer.readPixelsInto(pixels);
    const mapStart=performance.now();
    const ptr=this.wasm.text_map();if(!ptr)throw Error('Text mapper is not initialized');
    const codes=new Uint32Array(this.wasm.memory.buffer,ptr,(this.columns+1)*this.rows);
    const colors=new Uint32Array(this.wasm.memory.buffer,this.wasm.text_colors_ptr(),this.columns*this.rows*2);
    for(let y=0;y<this.rows;y++)for(let x=0;x<this.columns;x++){
      const cell=y*this.columns+x,at=cell*3;this.cpuCells[at]=codes[y*(this.columns+1)+x];this.cpuCells[at+1]=colors[cell*2];this.cpuCells[at+2]=colors[cell*2+1];
    }
    this.referenceStats={readbackMs:mapStart-start,mapMs:performance.now()-mapStart};
    return this.cpuCells;
  }
  configureSurface(renderer) {
    if(!this.wasm.text_scene_style(this.surfaceStyle??1))throw Error('Invalid production dither style');
    const revision=this.wasm.text_gpu_revision();
    if(this.nativeRevision!==revision||this.nativeRenderer!==renderer){
      const ptr=this.wasm.text_gpu_tables_ptr(),length=this.wasm.text_gpu_tables_len();
      renderer.textEncoder.setSurfaceParameters(new Uint32Array(this.wasm.memory.buffer,ptr,length));
      this.nativeRevision=revision;this.nativeRenderer=renderer;
    }
  }
  async surfaceCells(renderer,present=true) {
    const start=performance.now(),geometryPtr=this.wasm.text_geometry_ptr();
    if(!geometryPtr)throw Error('Surface staging is unavailable');
    if(!this.wasm.text_scene_style(this.surfaceStyle??1))throw Error('Invalid production dither style');
    const pixels=new Uint8Array(this.wasm.memory.buffer,this.wasm.text_input_ptr(),this.width*this.height*4);
    const geometry=new Float32Array(this.wasm.memory.buffer,geometryPtr,this.width*this.height*2);
    await renderer.readPixelsInto(pixels,geometry);
    const mapStart=performance.now(),ptr=this.wasm.text_map_scene(renderer.frame[3],renderer.frame[11]);
    if(!ptr)throw Error('Surface mapping rejected the image/depth/camera state');
    const codes=new Uint32Array(this.wasm.memory.buffer,ptr,(this.columns+1)*this.rows);
    const colors=new Uint32Array(this.wasm.memory.buffer,this.wasm.text_colors_ptr(),this.columns*this.rows*2);
    for(let y=0;y<this.rows;y++)for(let x=0;x<this.columns;x++){
      const i=y*this.columns+x,at=i*3;this.cpuCells[at]=codes[y*(this.columns+1)+x];this.cpuCells[at+1]=colors[i*2];this.cpuCells[at+2]=colors[i*2+1];
    }
    const presentStart=performance.now();if(present)await renderer.presentSurfaceCells(this.cpuCells,this.columns,this.rows);
    this.referenceStats={readbackMs:mapStart-start,mapMs:presentStart-mapStart,presentationMs:performance.now()-presentStart,mappedCells:this.wasm.text_mapped_cells()};
    return this.cpuCells;
  }
  async draw(renderer,packet=null) {
    const start=performance.now(),surface=!packet&&renderer.surfaceCpu===true,gpu=!!renderer.textEncoder;
    const cells=packet?packet.slot.values:surface?await this.surfaceCells(renderer):gpu?await renderer.textEncoder.readCells():await this.referenceCells(renderer);
    if(!(cells instanceof Uint32Array)||cells.length!==this.columns*this.rows*3)throw Error('Invalid text cell buffer');
    if(packet||renderer.surfaceGpu)this.cpuCells.set(cells);
    const readbackMs=surface?this.referenceStats.readbackMs:gpu?performance.now()-start:this.referenceStats.readbackMs,mapMs=surface?this.referenceStats.mapMs:gpu?0:this.referenceStats.mapMs,domStart=performance.now();
    const css=c=>c===0xffffffff?'':'#'+c.toString(16).padStart(6,'0');
    // These modes contain only BMP codepoints. Decode once, rather than
    // creating a TypedArray iterator and string for every row and color run.
    for(let y=0;y<this.rows;y++)for(let x=0;x<this.columns;x++){
      const code=cells[(y*this.columns+x)*3];
      if(this.mode==='ascii'?code>127&&(code<0x0400||code>0x04ff):code>127&&((code<0x2800||code>0x28ff)&&(code<0x0400||code>0x04ff)))throw Error('Codepoint does not match text mode');
      this.characters[y*(this.columns+1)+x]=code;
    }
    this.text=this.decoder.decode(this.characters);
    if(packet||gpu&&renderer.presentingGlyphs){
      if(!this.overlay){
        this.overlayStyle={color:this.element.style.color,position:this.element.style.position,zIndex:this.element.style.zIndex};
        this.overlay=Array.from({length:this.rows},()=>{const row=document.createElement('span'),node=document.createTextNode('');row.style.cssText='display:block;contain:strict;width:100%;height:1lh';row.append(node);return {row,node};});
        this.element.replaceChildren(...this.overlay.map(item=>item.row));
        this.element.style.color='transparent';
        if(getComputedStyle(this.element).position==='static')this.element.style.position='relative';
        this.element.style.zIndex='1';
      }
      if(packet){if(renderer.glyphFrameId!==packet.id)throw Error('GPU and Unicode frame IDs diverged');this.frameId=packet.id;}
      // Another frame within OVERLAY_SETTLE_MS postpones the DOM write again.
      this.overlayStale=true;clearTimeout(this.overlayTimer);this.overlayTimer=setTimeout(()=>this.flushOverlay(),OVERLAY_SETTLE_MS);
      return {readbackMs,mapMs,domMs:performance.now()-domStart,backend:surface?'rust-surface-webgpu-glyphs':packet||renderer.surfaceGpu?'native-webgpu-glyphs':'webgpu-glyphs',...(surface?{presentationMs:this.referenceStats.presentationMs,mappedCells:this.referenceStats.mappedCells}:{})};
    }
    if(this.overlay){clearTimeout(this.overlayTimer);this.overlayStale=false;this.overlay=null;this.element.replaceChildren(...this.rowNodes);Object.assign(this.element.style,this.overlayStyle);this.overlayStyle=null;}
    for(let y=0;y<this.rows;y++){
      const row=y*(this.columns+1);
      // Stable 16-cell spans isolate card motion from otherwise static rows.
      for(let begin=0;begin<this.columns;begin+=16){
        const end=Math.min(this.columns,begin+16);let changed=false;
        for(let x=begin;x<end;x++){const at=(y*this.columns+x)*3,fg=cells[at+1],bg=cells[at+2];
          const code=this.characters[row+x];
          if(this.previous[at]!==code||this.previous[at+1]!==fg||this.previous[at+2]!==bg)changed=true;
          this.previous[at]=code;this.previous[at+1]=fg;this.previous[at+2]=bg;
        }
        if(!changed)continue;
        const tile=this.tiles[y][begin/16];let x=begin,run=0;
        while(x<end){const at=(y*this.columns+x)*3,fg=this.previous[at+1],bg=this.previous[at+2],start=x;
          while(x<end&&this.previous[(y*this.columns+x)*3+1]===fg&&this.previous[(y*this.columns+x)*3+2]===bg)x++;
          let item=tile.runs[run++];
          if(!item){const span=document.createElement('span'),node=document.createTextNode('');span.append(node);tile.element.append(span);item={span,node,fg:undefined,bg:undefined,value:''};tile.runs.push(item);}
          if(item.fg!==fg){item.span.style.color=css(fg);item.fg=fg;}if(item.bg!==bg){item.span.style.backgroundColor=css(bg);item.bg=bg;}
          const value=this.text.slice(row+start,row+x);if(item.value!==value){item.node.data=value;item.value=value;}
        }
        // Empty pooled runs have zero width. Keep their nodes for the next
        // boundary change instead of removing/recreating DOM children.
        for(let i=run;i<tile.active;i++){tile.runs[i].node.data='';tile.runs[i].value='';}
        tile.active=run;
      }
    }
    return {readbackMs,mapMs,domMs:performance.now()-domStart,backend:surface?'rust-surface-dom':gpu?'webgpu-text':'wasm-image'};
  }
}
