// GPU text cells, not a glyph-shaped RGB display: readback is Unicode + colors.
export class GpuTextEncoder {
  static async create(device,source,nativeSource){
    const compile=async(code,label,constants={})=>{
    const module=device.createShaderModule({code,label});
    const info=await module.getCompilationInfo(),errors=info.messages.filter(m=>m.type==='error');
    if(errors.length)throw Error(errors.map(m=>m.message).join('\n'));
    return device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main',constants}});
    };
    return new GpuTextEncoder(device,await compile(source,'ludus image text'),nativeSource?await compile(nativeSource,'ludus native ASCII'):null,nativeSource?await compile(nativeSource,'ludus native Braille',{CACHE_SAMPLES:true,GROUP_ROWS:4}):null);
  }
  constructor(device,pipeline,nativePipeline,tiledNativePipeline){this.device=device;this.pipeline=pipeline;this.nativePipeline=nativePipeline;this.tiledNativePipeline=tiledNativePipeline;this.uniform=device.createBuffer({size:32,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});}
  setSurfaceParameters(words){
    // 5448 native table words, then the ASCII glyph codebook: count + 5 words per glyph.
    if(!(words instanceof Uint32Array)||words.length<5449||words.length!==5449+5*words[5448]||words[31]!==1)throw Error('Unsupported native text table ABI');
    this.parameters??=this.device.createBuffer({size:words.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
    this.device.queue.writeBuffer(this.parameters,0,words);
    this.historyValid=false;
    const floats=new Float32Array(words.buffer,words.byteOffset,28);this.fullMatch=floats[26]>=.5&&floats[22]<.6;
  }
  supportsSurface(mode){return !!this.nativePipeline&&!!this.parameters&&(mode==='ascii'||this.fullMatch);}
  configure(texture,columns,rows,mode){
    if(!Number.isInteger(columns)||!Number.isInteger(rows)||columns<1||rows<1||columns>1024||rows>512||!['ascii','braille'].includes(mode))throw Error('Invalid text grid or mode');
    const scale=[2,4]; // Both modes trace 2x4 samples per cell.
    if(texture.width!==columns*scale[0]||texture.height!==rows*scale[1])throw Error('Text grid does not match trace dimensions');
    if(this.texture===texture&&this.columns===columns&&this.rows===rows&&this.mode===mode)return;
    if(this.reading)throw Error('Cannot reconfigure text during readback');
    if(this.columns!==columns||this.rows!==rows){
      this.cells?.destroy();this.read?.destroy();const bytes=columns*rows*12;
      this.cells=this.device.createBuffer({size:bytes,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST});
      this.read=this.device.createBuffer({size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});this.values=new Uint32Array(columns*rows*3);
    }
    this.texture=texture;this.columns=columns;this.rows=rows;this.mode=mode;
    this.historyValid=false;
    this.historyTexture?.destroy();this.historyGeometry?.destroy();
    this.historyTexture=this.device.createTexture({size:[texture.width,texture.height],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
    this.historyGeometry=this.device.createBuffer({size:texture.width*texture.height*8,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
    this.nativeBind=null;
    this.device.queue.writeBuffer(this.uniform,0,new Uint32Array([columns,rows,mode==='braille'?1:0,0]));
    this.bind=this.device.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:texture.createView()},{binding:1,resource:{buffer:this.cells}},{binding:2,resource:{buffer:this.uniform}}]});
  }
  encode(encoder,{readback=true,native=false,geometry,projection,timestampWrites,reuse=false,retain=false}={}){
    if(this.reading)throw Error('Text readback is still in flight');
    const tiled=native&&this.mode==='braille'&&!!this.tiledNativePipeline,pipeline=native?(tiled?this.tiledNativePipeline:this.nativePipeline):this.pipeline;
    if(native){
      const same=this.nativeGeometry===geometry&&this.projection?.[0]===projection[0]&&this.projection?.[1]===projection[1];
      this.device.queue.writeBuffer(this.uniform,12,new Uint32Array([Number(reuse&&this.historyValid&&same)]));
      this.device.queue.writeBuffer(this.uniform,16,new Float32Array([projection[0],projection[1],0,0]));
      if(!this.nativeBind||this.nativeGeometry!==geometry){this.nativeGeometry=geometry;this.nativeBind=this.device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:this.texture.createView()},{binding:1,resource:{buffer:this.cells}},{binding:2,resource:{buffer:this.uniform}},{binding:3,resource:{buffer:this.parameters}},{binding:4,resource:{buffer:geometry}},{binding:5,resource:this.historyTexture.createView()},{binding:6,resource:{buffer:this.historyGeometry}}]});}
      this.projection=[projection[0],projection[1]];
    }
    const pass=encoder.beginComputePass({timestampWrites});pass.setPipeline(pipeline);pass.setBindGroup(0,native?this.nativeBind:this.bind);pass.dispatchWorkgroups(Math.ceil(this.columns/8),Math.ceil(this.rows/(tiled?4:8)));pass.end();
    // Publish only after every invocation has read the old snapshot. Updating
    // history inside the cell pass would race neighbor/halo readers.
    if(native&&retain){
      encoder.copyTextureToTexture({texture:this.texture},{texture:this.historyTexture},[this.texture.width,this.texture.height]);
      encoder.copyBufferToBuffer(geometry,0,this.historyGeometry,0,this.texture.width*this.texture.height*8);
      this.historyValid=true;
    }else this.historyValid=false;
    if(readback)this.copy(encoder);
  }
  copy(encoder){encoder.copyBufferToBuffer(this.cells,0,this.read,0,this.values.byteLength);}
  async readCells(){
    if(this.reading)throw Error('Text readback already in flight');this.reading=true;
    try{await this.read.mapAsync(GPUMapMode.READ);this.values.set(new Uint32Array(this.read.getMappedRange()));return this.values;}
    finally{this.read.unmap();this.reading=false;}
  }
  invalidateHistory(){this.historyValid=false;}
  destroy(){this.uniform.destroy();this.cells?.destroy();this.read?.destroy();this.parameters?.destroy();this.historyTexture?.destroy();this.historyGeometry?.destroy();}
}
