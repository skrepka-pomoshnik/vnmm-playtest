// Two retained snapshots, at most one future frame. No simulation queue.
export class DeferredText {
  constructor(renderer,{immediateGlyphs=false}={}){this.renderer=renderer;this.immediateGlyphs=immediateGlyphs;this.slots=[];this.pending=null;this.sequence=0;this.active=false;}
  get pendingFrames(){return this.pending?1:0;}
  eligible(options){return options?.text?.glyphs===true&&options.text.surface===true&&this.renderer.textEncoder?.supportsSurface(options.text.mode);}
  #configure(bytes){
    if(this.bytes===bytes)return;
    if(this.pending)throw Error('Drain text pipeline before changing its grid');
    for(const slot of this.slots){slot.cells?.destroy();slot.read.destroy();}
    const d=this.renderer.device;
    this.slots=Array.from({length:2},()=>({busy:false,
      cells:this.immediateGlyphs?null:d.createBuffer({size:bytes,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),
      read:d.createBuffer({size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),
      values:new Uint32Array(bytes/4)}));
    this.bytes=bytes;
  }
  #checkFrame(presenter,packet){
    if(packet.scene!==this.renderer.scene||packet.output!==this.renderer.output||packet.columns!==presenter.columns||packet.rows!==presenter.rows||packet.mode!==presenter.mode)throw Error('Drain text pipeline before changing scene or display');
  }
  async #publish(presenter,packet){
    const stages=await presenter.draw(this.renderer,packet);
    this.publishedId=packet.id;
    packet.unicodeReadyAt=performance.now();
    return stages;
  }
  #enqueue(presenter,options){
    const r=this.renderer,{columns,rows,mode}=options.text;
    if(!Number.isInteger(columns)||columns<1||columns>1024||!Number.isInteger(rows)||rows<1||rows>512)throw Error('Invalid deferred text grid');
    const sourceAt=options.sourceAt??performance.now();
    if(!Number.isFinite(sourceAt)||sourceAt<0||sourceAt>performance.now())throw Error('Invalid deferred source timestamp');
    this.#configure(columns*rows*12);
    const slot=this.slots.find(s=>!s.busy);if(!slot)throw Error('Text pipeline exceeded its two-slot bound');
    slot.busy=true;
    const packet={slot,id:++this.sequence,columns,rows,mode,scene:r.scene,output:r.output,immediateGlyphs:this.immediateGlyphs,
      sourceAt,submittedAt:performance.now()};
    try{packet.stats=r.render({...options,deferred:packet});}
    catch(error){slot.busy=false;throw error;}
    if(packet.immediateGlyphs)packet.glyphSubmittedAt=performance.now();
    packet.ready=slot.read.mapAsync(GPUMapMode.READ).then(()=>{
      try{slot.values.set(new Uint32Array(slot.read.getMappedRange()));}
      finally{slot.read.unmap();}
      packet.completedAt=performance.now();
      // Immediate glyphs already belong to this packet. Publish as soon as
      // mapped words are available, even if the host has stopped drawing.
      if(packet.immediateGlyphs&&this.pending===packet){
        this.#checkFrame(presenter,packet);
        return this.#publish(presenter,packet).then(stages=>{packet.stages=stages;});
      }
    }).catch(error=>{packet.error=error;});
    this.pending=packet;
  }
  // For hosts with a latest-view queue: submit the complete visible frame
  // synchronously, then resolve only when its matching Unicode is available.
  // The host may replace the scene or grid after awaiting this promise.
  async presentImmediate(presenter,options){
    if(!this.immediateGlyphs||!this.eligible(options))throw Error('Immediate presentation requires native GPU glyphs');
    if(this.active||this.pending)throw Error('Previous text snapshot still in flight');
    const {columns,rows,mode}=options.text;
    if(columns!==presenter.columns||rows!==presenter.rows||mode!==presenter.mode)throw Error('Text grid does not match presenter');
    this.#enqueue(presenter,options);
    return this.cycle(presenter);
  }
  async cycle(presenter,options=null){
    if(this.active)throw Error('Text pipeline cycle already in flight');
    if(options&&!this.eligible(options))throw Error('Deferred presentation requires native GPU glyphs');
    this.active=true;
    const old=this.pending;
    try{
      const waitStart=performance.now();
      if(old){
        await old.ready;this.pending=null;
        if(old.error)throw old.error;
        this.#checkFrame(presenter,old);
        if(!old.immediateGlyphs){
          this.renderer.presentTextFrame(old);
          old.glyphSubmittedAt=performance.now();
        }
      }
      const readbackMs=performance.now()-waitStart;
      let failure;
      if(options)try{this.#enqueue(presenter,options);}catch(error){failure={error};}
      if(!old){if(failure)throw failure.error;return null;}
      // Submission N+1 can reject input. Still finish Unicode N once its
      // glyphs have been submitted, then propagate the error to the host.
      const stages=old.stages??await this.#publish(presenter,old);
      if(failure)throw failure.error;
      return {...stages,readbackMs,submitMs:old.stats.submitMs,reuseMode:old.stats.reuseMode,
        pipeline:true,frameId:old.id,pendingFrames:this.pendingFrames,
        sourceAt:old.sourceAt,
        glyphSubmitLatencyMs:old.glyphSubmittedAt-old.sourceAt,
        unicodeReadyLatencyMs:old.unicodeReadyAt-old.sourceAt,
        completionMs:old.completedAt-old.submittedAt,latencyMs:performance.now()-old.sourceAt};
    }finally{if(old)old.slot.busy=false;this.active=false;}
  }
  async #releasePending(){
    const old=this.pending;this.pending=null;
    if(old){await old.ready;old.slot.busy=false;}
  }
  async discard(){
    if(this.active)throw Error('Cannot discard while the text pipeline is active');
    if(!this.pending)return;
    this.active=true;
    try{await this.#releasePending();}finally{this.active=false;}
  }
  async destroy(){
    if(this.active)throw Error('Cannot destroy while the text pipeline is active');
    this.active=true;
    try{
      await this.#releasePending();
      for(const slot of this.slots){slot.cells?.destroy();slot.read.destroy();}
      this.slots=[];this.bytes=undefined;
    }finally{this.active=false;}
  }
}
