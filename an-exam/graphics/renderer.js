// Browser WebGPU host for the dependency-free Rust scene packet ABI.
import {GpuTextEncoder} from './gpu_text.js';
import {GpuGlyphPresenter} from './gpu_glyphs.js';
// Damage boxes per frame; trace.wgsl's Frame.damage holds 2 vec4f per box.
export const DAMAGE_BOXES=4;
// RGB study can use a native 4K grid; radiance consumes 16 bytes per pixel.
const MAX_RENDER_PIXELS=8388608;
const MOVERS_PER_GROUP=8;
const TIMING_QUERIES=8;
const TIMING_BYTES=TIMING_QUERIES*BigUint64Array.BYTES_PER_ELEMENT;
// Half surface area of the union of two damage boxes (a===b: one box's own).
function unionArea(boxes,a,b){
  const x=Math.max(boxes[a*8+4],boxes[b*8+4])-Math.min(boxes[a*8],boxes[b*8]);
  const y=Math.max(boxes[a*8+5],boxes[b*8+5])-Math.min(boxes[a*8+1],boxes[b*8+1]);
  const z=Math.max(boxes[a*8+6],boxes[b*8+6])-Math.min(boxes[a*8+2],boxes[b*8+2]);
  return x*y+y*z+z*x;
}
function refitNode(tree,node){
  const left=node+1,right=tree[left*8+7];
  for(let axis=0;axis<3;axis++){
    tree[node*8+axis]=Math.min(tree[left*8+axis],tree[right*8+axis]);
    tree[node*8+4+axis]=Math.max(tree[left*8+4+axis],tree[right*8+4+axis]);
  }
}
const descending=(a,b)=>b-a;
// Unit axes, mutually perpendicular within float32 pose tolerance: the trace
// derives local coordinates by dot products, so a skewed frame would shear.
export function orthonormalBasis(basis) {
  const axes=[basis?.right,basis?.up,basis?.forward];
  if(!axes.every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)))return false;
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  return axes.every(v=>Math.abs(dot(v,v)-1)<1e-3)&&Math.abs(dot(axes[0],axes[1]))<1e-3&&Math.abs(dot(axes[0],axes[2]))<1e-3&&Math.abs(dot(axes[1],axes[2]))<1e-3;
}

export function decodeScene(packet) {
  if (!(packet instanceof ArrayBuffer) || packet.byteLength < 160) throw Error('Truncated scene packet');
  const header = new DataView(packet, 0, 32);
  const version=header.getUint32(4,true);
  if (header.getUint32(0, true) !== 0x3152474c || ![2,3].includes(version)) throw Error('Unsupported scene ABI');
  const [objects, nodes, lights, width, height, columns] = [8,12,16,20,24,28].map(i => header.getUint32(i, true));
  // Static objects own a 2s-1 node tree; each dynamic object adds one leaf.
  if (!objects || objects > 65535 || nodes < objects || nodes > objects * 2 - 1 || lights > 16 || !width || !height || width > 8192 || height > 8192 || !columns || width % columns) throw Error('Invalid scene dimensions or counts');
  const objectsOffset = 160, nodesOffset = objectsOffset + objects * 96;
  const lightsOffset = nodesOffset + nodes * 32, atlasOffset = lightsOffset + lights * 32;
  // sRGB atlas levels halve each tile while both tile dimensions stay even.
  const levels=[];for(let tile=width/columns,h=height,w=width,offset=atlasOffset;;tile/=2,h/=2,w/=2){levels.push({width:w,height:h,offset});offset+=w*h*4;if(tile%2||h%2)break;}
  const last=levels.at(-1);
  const bandOffset=last.offset+last.width*last.height*4;
  if (packet.byteLength !== bandOffset+(version===3?80:0)) throw Error('Scene packet length mismatch');
  let band=null;
  if(version===3){
    band=new Float32Array(packet,bandOffset,20);
    const normalLength=band[12]**2+band[13]**2+band[14]**2,axisLength=band[8]**2+band[9]**2+band[10]**2;
    if(!band.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e6)||[0,1,2].some(i=>band[i]>band[i+4])||Math.abs(normalLength-1)>0.001||axisLength<1e-8
      ||band[7]<-1||band[7]>1||band[11]<Math.fround(1e-6)||band[17]<0||band[18]<=band[17]||band[18]>band[11]*0.5||band[3]<0||band[3]>1||band[19]!==0)throw Error('Invalid light band');
  }
  const words = new Float32Array(packet, 32, (atlasOffset - 32) / 4);
  if (!words.every(Number.isFinite)) throw Error('Scene contains non-finite data');
  const detailFlags=(words[30]-Math.floor(words[30]))*8;
  if(!Number.isInteger(detailFlags)||(detailFlags&3)>2)throw Error('Invalid face detail flags');
  const objectData = new Float32Array(packet, objectsOffset, objects * 24);
  const ids = new Set();
  for (let i=0;i<objects;i++) {
    const at = i*24, id = objectData[at+22];
    if (!Number.isInteger(id) || id < 1 || id > 0xffffff || ids.has(id) || ![0,1,2,3,4,5,6].includes(objectData[at+3])
        || [7,11,15].some(j=>objectData[at+j]<=0.00001) || ![0,1].includes(objectData[at+23])) throw Error('Invalid scene object');
    ids.add(id);
  }
  const tree = new Float32Array(packet,nodesOffset,nodes*8);
  const seen = new Uint8Array(objects), ancestors = [];
  for(let i=0;i<nodes;i++) {
    const leaf=tree[i*8+3], escape=tree[i*8+7];
    if (!Number.isInteger(leaf)||leaf<0||leaf>objects||!Number.isInteger(escape)||escape<=i||escape>nodes) throw Error('Invalid BVH escape link or leaf');
    while(ancestors.length && ancestors.at(-1).escape===i) {
      if(ancestors.pop().children!==2)throw Error('Invalid BVH topology');
    }
    const parent=ancestors.at(-1);
    if(parent) {
      if(escape>parent.escape || ++parent.children>2)throw Error('Invalid BVH topology');
      for(let axis=0;axis<3;axis++)if(tree[i*8+axis]<tree[parent.index*8+axis] || tree[i*8+4+axis]>tree[parent.index*8+4+axis])throw Error('BVH child outside parent');
    }
    for(let axis=0;axis<3;axis++)if(tree[i*8+axis]>tree[i*8+4+axis])throw Error('Invalid BVH bounds');
    if(leaf) {
      if(escape!==i+1 || seen[leaf-1])throw Error('Invalid BVH leaf');
      seen[leaf-1]=1;
    } else ancestors.push({index:i,escape,children:0});
  }
  while(ancestors.length && ancestors.at(-1).escape===nodes)if(ancestors.pop().children!==2)throw Error('Invalid BVH topology');
  if(ancestors.length || seen.some(v=>!v))throw Error('Invalid BVH topology or missing leaf');
  return {packet,objects,nodes,lights,width,height,columns,levels,objectsOffset,nodesOffset,lightsOffset,atlasOffset,band};
}

export class WebGpuRenderer {
  static async create(canvas, shader, {timestamps=false,textShader,glyphShader,nativeTextShader}={}) {
    if (!navigator.gpu) throw Error('WebGPU is unavailable in this browser');
    const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
    if (!adapter) throw Error('No WebGPU adapter is available');
    const device=await adapter.requestDevice({requiredFeatures:timestamps&&adapter.features.has('timestamp-query')?['timestamp-query']:[]});
    let renderer;
    try {
    renderer=new WebGpuRenderer(canvas,adapter,device);
    renderer.localBandDamage=/\bfn\s+moving_band_hits\s*\(/.test(shader);
    device.pushErrorScope('validation');
    const module=device.createShaderModule({code:shader,label:'ludus analytic trace'});
    const info=await module.getCompilationInfo();
    const errors=info.messages.filter(m=>m.type==='error');
    if(errors.length) throw Error(errors.map(m=>`${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));
    if(/\boverride\s+HAS_FACE\s*:/.test(shader)&&/\boverride\s+HAS_BAND\s*:/.test(shader)&&/\boverride\s+HAS_FACE_LOD\s*:/.test(shader)) {
      [renderer.analyticCompute,renderer.faceCompute,renderer.bandCompute,renderer.faceBandCompute,renderer.faceLodCompute,renderer.faceBandLodCompute]=await Promise.all(
        [[false,false,false],[true,false,false],[false,true,false],[true,true,false],[true,false,true],[true,true,true]].map(([HAS_FACE,HAS_BAND,HAS_FACE_LOD])=>
          device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main',constants:{HAS_FACE,HAS_BAND,HAS_FACE_LOD}}})));
    } else if(/\boverride\s+HAS_FACE\s*:/.test(shader)&&/\boverride\s+HAS_BAND\s*:/.test(shader)) {
      [renderer.analyticCompute,renderer.faceCompute,renderer.bandCompute,renderer.faceBandCompute]=await Promise.all([[false,false],[true,false],[false,true],[true,true]].map(([HAS_FACE,HAS_BAND])=>
        device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main',constants:{HAS_FACE,HAS_BAND}}})));
    } else if(/\boverride\s+HAS_FACE\s*:/.test(shader)) {
      [renderer.analyticCompute,renderer.faceCompute]=await Promise.all([false,true].map(HAS_FACE=>
        device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main',constants:{HAS_FACE}}})));
    } else renderer.analyticCompute=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
    renderer.compute=renderer.analyticCompute;
    const presentation=device.createShaderModule({code:`
      @group(0) @binding(0) var source:texture_2d<f32>;
      @vertex fn vertex(@builtin(vertex_index) index:u32)->@builtin(position) vec4f {
        let p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));
        return vec4f(p[index],0,1);
      }
      @fragment fn fragment(@builtin(position) position:vec4f)->@location(0) vec4f {
        return textureLoad(source,vec2i(position.xy),0);
      }`});
    renderer.present=await device.createRenderPipelineAsync({layout:'auto',vertex:{module:presentation,entryPoint:'vertex'},
      fragment:{module:presentation,entryPoint:'fragment',targets:[{format:renderer.format}]},primitive:{topology:'triangle-list'}});
    const validation=await device.popErrorScope();
    if(validation) throw Error(validation.message);
    if(textShader)renderer.textEncoder=await GpuTextEncoder.create(device,textShader,nativeTextShader);
    if(glyphShader)renderer.glyphs=await GpuGlyphPresenter.create(device,renderer.format,glyphShader);
    device.lost.then(info=>{if(info.reason==='destroyed')return;renderer.lost=info.message||info.reason||'unknown reason'; renderer.onError?.(Error(`WebGPU device lost: ${renderer.lost}`));});
    device.addEventListener('uncapturederror',event=>{renderer.onError?.(event.error);});
    return renderer;
    } catch(error) {if(renderer)renderer.destroy();else device.destroy();throw error;}
  }

  constructor(canvas,adapter,device) {
    this.canvas=canvas;this.adapter=adapter;this.device=device;
    this.context=canvas.getContext('webgpu');
    if(!this.context) throw Error('Could not create a WebGPU canvas context');
    this.format=navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({device,format:this.format,alphaMode:'opaque'});
    this.resources=[];this.width=0;this.height=0;
    // Up to DAMAGE_BOXES world boxes (plus one merge slot): lo xyz, w, hi xyz, w.
    // Box 0's w words carry the reuse mode and box count to the shader.
    this.damage=new Float32Array((DAMAGE_BOXES+1)*8);this.damageCount=0;this.previousFrame=new Float32Array(32);
    this.objectScratch=new Float32Array(24);
    this.boundsScratch=new Float32Array(6);this.oldBoundsScratch=new Float32Array(6);
    this.historyValid=false;
    if(device.features.has('timestamp-query')) {
      this.timingQueries=device.createQuerySet({type:'timestamp',count:TIMING_QUERIES});
      this.timingBuffer=device.createBuffer({size:TIMING_BYTES,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
    }
  }

  setScene(packet) {
    const scene=decodeScene(packet.slice(0)), d=this.device;packet=scene.packet;
    if(scene.width>d.limits.maxTextureDimension2D || scene.height>d.limits.maxTextureDimension2D) throw Error('Atlas exceeds adapter limits');
    if(this.readingPixels)throw Error('Cannot replace scene during pixel readback');
    const incomingObjects=new Float32Array(packet,scene.objectsOffset,scene.objects*24);
    let hasFace=false;for(let i=3;i<incomingObjects.length;i+=24)if(incomingObjects[i]>=2){hasFace=true;break;}
    const flags=Math.round((new Float32Array(packet,32,32)[30]%1)*8),mode=flags&3;
    if(hasFace&&!this.faceCompute)throw Error('Shader does not support face objects');
    if(scene.band&&!(hasFace?this.faceBandCompute:this.bandCompute))throw Error('Shader does not support light bands');
    if(hasFace&&mode!==0&&!(scene.band?this.faceBandLodCompute:this.faceLodCompute))throw Error('Shader does not support adaptive face detail');
    for(const resource of this.resources) resource.destroy();
    this.resources=[]; this.scene=scene;this.sceneRevision=(this.sceneRevision??0)+1;
    this.objectData=incomingObjects;
    this.hasFace=hasFace;
    this.compute=this.computeFor(hasFace,!!scene.band,mode);
    this.nodeData=new Float32Array(packet,scene.nodesOffset,scene.nodes*8);
    this.historyValid=false;this.damageCount=0;
    // Extreme coordinates retain full tracing, not approximate cache rejection.
    this.reuseSupported=this.nodeData.every(v=>Math.abs(v)<=1e6)
      &&new Float32Array(packet,scene.lightsOffset,scene.lights*8).every(v=>Math.abs(v)<=1e6);
    this.objectIndices=new Map();this.leaves=new Int32Array(scene.objects).fill(-1);this.parents=new Int32Array(scene.nodes).fill(-1);
    this.dirtyAncestors=new Uint8Array(scene.nodes);this.dirtyAncestorList=[];
    for(let i=0;i<scene.objects;i++)this.objectIndices.set(this.objectData[i*24+22],i);
    const ancestors=[];
    for(let i=0;i<scene.nodes;i++){
      while(ancestors.length&&this.nodeData[ancestors.at(-1)*8+7]<=i)ancestors.pop();
      this.parents[i]=ancestors.at(-1)??-1;
      const leaf=this.nodeData[i*8+3];if(leaf)this.leaves[leaf-1]=i;else ancestors.push(i);
    }
    if(this.leaves.some(leaf=>leaf<0))throw Error('Every scene object needs one BVH leaf');
    let movingStart=scene.nodes;
    while(movingStart>0&&this.parents[movingStart-1]<0&&this.nodeData[(movingStart-1)*8+3]>0)movingStart--;
    const movers=scene.nodes-movingStart;
    // Keep the wire tree and its refit indices intact. Only the GPU upload
    // inserts parents over consecutive root leaves in the moving suffix.
    const groupedWords=(scene.nodes+Math.ceil(movers/MOVERS_PER_GROUP))*8;
    const storageLimit=Math.min(d.limits.maxStorageBufferBindingSize,d.limits.maxBufferSize);
    this.groupedNodes=movers>MOVERS_PER_GROUP&&groupedWords*4<=storageLimit
      ?{start:movingStart,data:new Float32Array(groupedWords)}:null;
    this.frameUpload=new Float32Array(32+DAMAGE_BOXES*8+20);this.frame=this.frameUpload.subarray(0,32);
    if(scene.band)this.frameUpload.set(scene.band,32+DAMAGE_BOXES*8);
    this.frame.set(new Float32Array(packet,32,32));this.sceneExposure=this.frame[7];
    this.lightFlicker=(flags&4)===0;this.faceDetail=flags&3;
    const buffer=(offset,length,usage,capacity=length)=>{
      const result=d.createBuffer({size:Math.max(capacity,32),usage:usage|GPUBufferUsage.COPY_DST});
      if(length)d.queue.writeBuffer(result,0,packet,offset,length);
      this.resources.push(result);return result;
    };
    this.uniform=buffer(32,128,GPUBufferUsage.UNIFORM,this.frameUpload.byteLength);
    this.objects=buffer(scene.objectsOffset,scene.objects*96,GPUBufferUsage.STORAGE);
    if(this.groupedNodes){
      this.nodes=buffer(0,0,GPUBufferUsage.STORAGE,this.groupedNodes.data.byteLength);
      this.uploadNodes(0,scene.nodes);
    }else this.nodes=buffer(scene.nodesOffset,scene.nodes*32,GPUBufferUsage.STORAGE);
    this.lights=buffer(scene.lightsOffset,scene.lights*32,GPUBufferUsage.STORAGE);
    this.atlasFilter??=d.createSampler({magFilter:'linear',minFilter:'linear',mipmapFilter:'linear',addressModeU:'clamp-to-edge',addressModeV:'clamp-to-edge'});
    this.atlas=d.createTexture({size:[scene.width,scene.height],mipLevelCount:scene.levels.length,format:'rgba8unorm-srgb',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
    this.resources.push(this.atlas);
    scene.levels.forEach((level,mipLevel)=>d.queue.writeTexture({texture:this.atlas,mipLevel},new Uint8Array(packet,level.offset,level.width*level.height*4),{bytesPerRow:level.width*4},[level.width,level.height]));
    if(this.width)this.resize(this.width,this.height,true);
  }

  resize(width,height,force=false) {
    const limits=this.device.limits;
    const maxPixels=Math.min(MAX_RENDER_PIXELS,Math.floor(limits.maxBufferSize/16),Math.floor(limits.maxStorageBufferBindingSize/16));
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>maxPixels
      ||width>limits.maxTextureDimension2D||height>limits.maxTextureDimension2D) throw Error(`Render size exceeds the ${maxPixels}-pixel or adapter limit`);
    if(!this.scene) throw Error('Set a scene before resizing');
    if(!force&&this.bind&&width===this.width&&height===this.height)return;
    if(this.readingPixels)throw Error('Cannot resize during pixel readback');
    this.pixelRead?.destroy();this.pixelRead=null;this.geometryRead?.destroy();this.geometryRead=null;
    this.output?.destroy();this.geometry?.destroy();this.radiance?.destroy();
    this.width=width;this.height=height;this.canvas.width=width;this.canvas.height=height;
    this.historyValid=false;
    const d=this.device;
    this.output=d.createTexture({size:[width,height],format:'rgba8unorm',usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_SRC});
    this.geometry=d.createBuffer({size:width*height*8,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
    this.radiance=d.createBuffer({size:width*height*16,usage:GPUBufferUsage.STORAGE});
    this.bindCache=new Map();this.bind=this.bindFor(this.compute);
    this.presentBind=d.createBindGroup({layout:this.present.getBindGroupLayout(0),entries:[{binding:0,resource:this.output.createView()}]});
    this.frame[11]=width/height;this.frame[24]=width;this.frame[25]=height;
  }

  computeFor(hasFace,hasBand,mode) {
    if(hasFace&&mode!==0)return hasBand?this.faceBandLodCompute:this.faceLodCompute;
    return hasBand?(hasFace?this.faceBandCompute:this.bandCompute):(hasFace?this.faceCompute:this.analyticCompute);
  }

  bindFor(pipeline) {
    if(this.bindCache.has(pipeline))return this.bindCache.get(pipeline);
    const bind=this.device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
      {binding:0,resource:{buffer:this.uniform}},{binding:1,resource:{buffer:this.objects}},
      {binding:2,resource:{buffer:this.nodes}},{binding:3,resource:{buffer:this.lights}},
      {binding:4,resource:this.atlas.createView()},{binding:5,resource:this.output.createView()},
      {binding:6,resource:{buffer:this.geometry}},{binding:7,resource:{buffer:this.radiance}},{binding:8,resource:this.atlasFilter}]});
    this.bindCache.set(pipeline,bind);return bind;
  }

  render({time=0,selected=0,shadowLights=2,present=true,text,reuse=true,deferred,profile=true,faceDetail}={}) {
    if(this.lost) throw Error(this.lost);
    if(!this.bind) throw Error('Set scene and render size before rendering');
    if(!Number.isFinite(time)||!Number.isInteger(selected)||selected<0||selected>0xffffff
      ||!Number.isInteger(shadowLights)||shadowLights<0||shadowLights>16||typeof reuse!=='boolean'
      ||faceDetail!==undefined&&!['full','adaptive','ellipsoid'].includes(faceDetail)) throw Error('Invalid frame options');
    const hud=text?.hud;
    if(hud!==undefined&&(!(hud instanceof Uint32Array)||hud.length!==text.columns*text.rows*3||
      !text.glyphs||!this.glyphs||!text.surface||!this.textEncoder?.supportsSurface(text.mode))){
      throw Error('HUD composition requires native GPU glyphs and three HUD words per cell');
    }
    const mode=faceDetail===undefined?this.faceDetail:['full','adaptive','ellipsoid'].indexOf(faceDetail);
    const pipeline=this.computeFor(this.hasFace,!!this.scene.band,mode);
    if(!pipeline)throw Error('Shader does not support adaptive face detail');
    const time32=Math.fround(time);
    if(this.scene.band){const drift=Math.fround(time32*this.scene.band[15]);if(!Number.isFinite(drift)||!Number.isFinite(Math.fround(drift/this.scene.band[11])))throw Error('Render time exceeds light-band numeric range');}
    if(pipeline!==this.compute){this.compute=pipeline;this.bind=this.bindFor(pipeline);}
    const movingBand=this.historyValid&&!this.lightFlicker&&this.scene.band&&this.scene.band[15]!==0&&time32!==this.previousFrame[15];
    const localBand=movingBand&&this.localBandDamage;
    if(movingBand&&!localBand){
      // Older band shaders use the conservative damage box.
      const b=this.scene.band,bounds=this.boundsScratch;
      for(let i=0;i<3;i++){bounds[i]=b[i];bounds[i+3]=b[i+4];}this.includeBounds(bounds);
    }
    // A selection change only re-shades the two objects' pixels: damage them.
    if(this.historyValid&&selected!==this.previousFrame[29])for(const id of [this.previousFrame[29],selected]){
      const index=this.objectIndices.get(id);
      if(index!==undefined&&!this.objectData[index*24+23]){this.objectBounds(this.objectData,index*24,this.boundsScratch);this.includeBounds(this.boundsScratch);}
    }
    this.frame[15]=time;this.frame[29]=selected;this.frame[30]=shadowLights+(this.lightFlicker?0:0.5)+mode*0.125;
    const start=performance.now(),d=this.device;
    const same=this.historyValid&&this.previousFrame.every((v,i)=>i===7||i===29||(i===15&&!this.lightFlicker)||v===this.frame[i]);
    const retone=this.previousFrame[7]!==this.frame[7];
    const bounded=this.reuseSupported&&[0,1,2,23].every(i=>Math.abs(this.frame[i])<=1e6);
    const rayReuse=reuse&&same&&bounded;
    const dirty=this.damageCount>0||localBand;
    this.damage[3]=rayReuse?(retone?2:1):0;this.damage[7]=this.damageCount;
    this.damage[11]=localBand?1:0;
    const reuseMode=!reuse?'disabled':!rayReuse?'full':dirty?(retone?'bounded-retone':'bounded'):(retone?'retone':'unchanged');
    this.frameUpload.set(this.damage.subarray(0,DAMAGE_BOXES*8),32);
    if(this.groupedNodes){
      // writeBuffer copies the bytes synchronously. Keep the CPU frame's
      // canonical count for history, diagnostics and native packet capture.
      const count=this.frame[27];this.frame[27]=this.groupedNodes.data.length/8;
      try{d.queue.writeBuffer(this.uniform,0,this.frameUpload);}
      finally{this.frame[27]=count;}
    }else d.queue.writeBuffer(this.uniform,0,this.frameUpload);
    const encoder=d.createCommandEncoder();
    // Deferred trace and presentation belong to different frame IDs. Measure
    // their stages only in the separate synchronous diagnostic path.
    const timestamps=index=>this.timingQueries&&profile&&!deferred?{querySet:this.timingQueries,beginningOfPassWriteIndex:index,endOfPassWriteIndex:index+1}:undefined;
    const pass=encoder.beginComputePass({timestampWrites:timestamps(0)});pass.setPipeline(this.compute);pass.setBindGroup(0,this.bind);
    pass.dispatchWorkgroups(Math.ceil(this.width/8),Math.ceil(this.height/8));pass.end();
    this.surfaceText=text?.surface===true;
    this.surfaceGpu=this.surfaceText&&this.textEncoder?.supportsSurface(text.mode);
    this.surfaceCpu=this.surfaceText&&!this.surfaceGpu;
    if(text){if(!this.textEncoder)throw Error('Text shader was not installed');this.textEncoder.configure(this.output,text.columns,text.rows,text.mode);if(!this.surfaceCpu)this.textEncoder.encode(encoder,{readback:!text.glyphs,native:this.surfaceGpu,geometry:this.geometry,projection:[this.frame[3],this.frame[11]],timestampWrites:timestamps(4),reuse:text.reuse!==false&&reuseMode!=='full'&&reuseMode!=='disabled',retain:true});}
    this.presentingGlyphs=text?.glyphs===true&&!this.surfaceCpu;
    this.surfaceGlyphs=this.surfaceCpu&&text?.glyphs===true;
    const sceneCells=this.textEncoder?.cells;
    const glyphCells=hud===undefined?sceneCells:this.textEncoder.composeHud(encoder,hud,timestamps(6));
    if(deferred&&(!this.presentingGlyphs||!this.surfaceGpu))throw Error('Deferred frame requires native GPU glyphs');
    if(this.presentingGlyphs&&(!deferred||deferred.immediateGlyphs)){
      if(!this.glyphs)throw Error('Glyph shader was not installed');
      this.glyphs.encode(encoder,this.context.getCurrentTexture().createView(),glyphCells,text.columns,text.rows,timestamps(2));
      if(!deferred)this.textEncoder.copy(encoder,glyphCells);
    }
    if(deferred){
      if(!deferred.immediateGlyphs)encoder.copyBufferToBuffer(glyphCells,0,deferred.slot.cells,0,deferred.slot.values.byteLength);
      encoder.copyBufferToBuffer(glyphCells,0,deferred.slot.read,0,deferred.slot.values.byteLength);
    }
    else if(!this.presentingGlyphs&&present&&!this.surfaceText){const presentation=encoder.beginRenderPass({timestampWrites:timestamps(2),colorAttachments:[{view:this.context.getCurrentTexture().createView(),loadOp:'clear',storeOp:'store',clearValue:[0,0,0,1]}]});
    presentation.setPipeline(this.present);presentation.setBindGroup(0,this.presentBind);presentation.draw(3);presentation.end();
    }
    this.timingStages=null;
    if(this.timingQueries&&profile&&!deferred){
      this.timingStages={encode:!!text&&!this.surfaceCpu,presentation:present&&!this.surfaceText||this.presentingGlyphs,hud:glyphCells!==sceneCells};
      encoder.resolveQuerySet(this.timingQueries,0,TIMING_QUERIES,this.timingBuffer,0);
    }
    d.queue.submit([encoder.finish()]);
    if(deferred?.immediateGlyphs)this.glyphFrameId=deferred.id;
    this.previousFrame.set(this.frame);this.historyValid=true;this.damageCount=0;
    return {submitMs:performance.now()-start,width:this.width,height:this.height,reuseMode,
      hudUploadBytes:hud===undefined?0:this.textEncoder.hud.uploadBytes};
  }

  presentTextFrame(packet){
    if(packet.scene!==this.scene||packet.output!==this.output)throw Error('Deferred text source was replaced');
    const encoder=this.device.createCommandEncoder();
    this.glyphs.encode(encoder,this.context.getCurrentTexture().createView(),packet.slot.cells,packet.columns,packet.rows);
    this.device.queue.submit([encoder.finish()]);this.glyphFrameId=packet.id;
  }

  // Call after custom GPU uploads outside setScene/updateObject/frame edits.
  invalidateHistory(){this.historyValid=false;}

  // Damage is a few world boxes covering every bound whose pixels or shadows
  // may change. Separate movers (a dragged card, the dealer) keep separate
  // boxes; past DAMAGE_BOXES the pair whose union adds the least surface area
  // merges. Any cover is exact for reuse, and the order is deterministic.
  includeBounds(bounds) {
    const boxes=this.damage;let count=this.damageCount;
    for(let axis=0;axis<3;axis++){
      const lo=bounds[axis],hi=bounds[3+axis];
      if(!Number.isFinite(lo)||!Number.isFinite(hi)||Math.max(Math.abs(lo),Math.abs(hi))>1e6)this.reuseSupported=false;
      boxes[count*8+axis]=lo;boxes[count*8+4+axis]=hi;
    }
    // Already covered (a small move inside an earlier box): nothing to merge.
    for(let box=0;box<count;box++)if(boxes[box*8]<=bounds[0]&&boxes[box*8+1]<=bounds[1]&&boxes[box*8+2]<=bounds[2]
      &&boxes[box*8+4]>=bounds[3]&&boxes[box*8+5]>=bounds[4]&&boxes[box*8+6]>=bounds[5])return;
    if(++count>DAMAGE_BOXES){
      let best=Infinity,first=0,second=1;
      for(let a=0;a<count;a++)for(let b=a+1;b<count;b++){
        const cost=unionArea(boxes,a,b)-unionArea(boxes,a,a)-unionArea(boxes,b,b);
        if(cost<best){best=cost;first=a;second=b;}
      }
      for(let axis=0;axis<3;axis++){
        boxes[first*8+axis]=Math.min(boxes[first*8+axis],boxes[second*8+axis]);
        boxes[first*8+4+axis]=Math.max(boxes[first*8+4+axis],boxes[second*8+4+axis]);
      }
      count--;
      if(second!==count)for(const axis of [0,1,2,4,5,6])boxes[second*8+axis]=boxes[count*8+axis];
    }
    this.damageCount=count;
  }

  // Same box/ellipsoid extents as scene/bvh.rs, from one 24-float object.
  objectBounds(data,at,out) {
    for(let axis=0;axis<3;axis++){
      const a=data[at+4+axis]*data[at+7],b=data[at+8+axis]*data[at+11],c=data[at+12+axis]*data[at+15];
      const radius=data[at+3]===1?Math.hypot(a,b,c):Math.abs(a)+Math.abs(b)+Math.abs(c);
      out[axis]=data[at+axis]-radius;out[3+axis]=data[at+axis]+radius;
    }
    return out;
  }

  setCamera({eye,target,up=[0,1,0],fovY=2*Math.atan(this.frame[3])}) {
    if(![eye,target,up].every(v=>v?.length===3&&v.every(Number.isFinite))||!Number.isFinite(fovY)||fovY<=0.05||fovY>=3) throw Error('Invalid camera');
    const forward=target.map((v,i)=>v-eye[i]),length=Math.hypot(...forward);
    if(length<0.0001) throw Error('Camera eye and target coincide');
    forward.forEach((v,i)=>forward[i]=v/length);
    const right=[forward[1]*up[2]-forward[2]*up[1],forward[2]*up[0]-forward[0]*up[2],forward[0]*up[1]-forward[1]*up[0]];
    const size=Math.hypot(...right);if(size<0.0001) throw Error('Camera up is parallel to view');
    right.forEach((v,i)=>right[i]=v/size);
    const vertical=[right[1]*forward[2]-right[2]*forward[1],right[2]*forward[0]-right[0]*forward[2],right[0]*forward[1]-right[1]*forward[0]];
    this.frame.set(eye,0);this.frame[3]=Math.tan(fovY/2);this.frame.set(forward,4);this.frame.set(right,8);this.frame.set(vertical,12);
  }

  // Includes hidden objects; returns false before a scene is loaded or after destruction.
  hasObject(id) {
    return this.objectIndices?.has(id)??false;
  }

  // basis {right,up,forward}: an explicit orthonormal frame (e.g. a pose
  // solved elsewhere); exclusive with Euler `rotation`.
  updateObject(id,{center,halfSize,rotation,basis,art,pattern,color,visible}={}) {
    const index=this.objectIndices.get(id);if(index===undefined)throw Error(`Unknown object ${id}`);
    if(basis!==undefined&&(rotation!==undefined||!orthonormalBasis(basis)))throw Error('Invalid object basis');
    for(const value of [center,halfSize,rotation,color])if(value!==undefined&&(!Array.isArray(value)||value.length!==3||!value.every(Number.isFinite)))throw Error('Invalid object transform or color');
    if(halfSize?.some(v=>v<=0.00001)||color?.some(v=>v<0)||art!==undefined&&(!Number.isInteger(art)||art<0||art>=this.scene.columns)||pattern!==undefined&&(!Number.isInteger(pattern)||pattern<0||pattern>6)||visible!==undefined&&typeof visible!=='boolean')throw Error('Invalid object material, size or visibility');
    const at=index*24,data=this.objectData,next=this.objectScratch;
    for(let i=0;i<24;i++)next[i]=data[at+i];
    if(center)next.set(center,0);
    if(halfSize){next[7]=halfSize[0];next[11]=halfSize[1];next[15]=halfSize[2];}
    if(basis){next.set(basis.right,4);next.set(basis.up,8);next.set(basis.forward,12);}
    else if(rotation){
      const [yaw,pitch,roll]=rotation,sy=Math.sin(yaw),cy=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch),sr=Math.sin(roll),cr=Math.cos(roll);
      next[4]=cy*cr+sy*sp*sr;next[5]=cp*sr;next[6]=-sy*cr+cy*sp*sr;
      next[8]=-cy*sr+sy*sp*cr;next[9]=cp*cr;next[10]=sy*sr+cy*sp*cr;
      next[12]=sy*cp;next[13]=-sp;next[14]=cy*cp;
    }
    if(color)next.set(color,16);if(pattern!==undefined)next[20]=pattern;if(art!==undefined)next[21]=art;if(visible!==undefined)next[23]=visible?0:1;
    let unchanged=true;
    for(let i=0;i<24;i++){
      if(!Number.isFinite(next[i]))throw Error('Object values exceed finite float32 storage');
      if(next[i]!==data[at+i])unchanged=false;
    }
    if(unchanged)return false;
    const bounds=this.objectBounds(next,0,this.boundsScratch);
    if(!bounds.every(Number.isFinite))throw Error('Object bounds exceed finite float32 storage');
    // Old and new extents both change pixels, unless the object stays hidden.
    if(!(data[at+23]&&next[23])){this.includeBounds(this.objectBounds(data,at,this.oldBoundsScratch));this.includeBounds(bounds);}
    data.set(next,at);
    // Hidden objects collapse their leaf to the center, as in scene/bvh.rs.
    if(next[23])for(let axis=0;axis<3;axis++){bounds[axis]=next[axis];bounds[3+axis]=next[axis];}
    let node=this.leaves[index];const tree=this.nodeData,leaf=node;
    for(let axis=0;axis<3;axis++){tree[node*8+axis]=bounds[axis];tree[node*8+4+axis]=bounds[3+axis];}
    if(this.parents[leaf]<0){
      if(this.objectBatch){this.objectBatch.nodeStart=Math.min(this.objectBatch.nodeStart,leaf);this.objectBatch.nodeEnd=Math.max(this.objectBatch.nodeEnd,leaf+1);}
      else this.uploadNodes(leaf,leaf+1);
    }
    else {
      if(this.objectBatch){
        // The already-marked parent implies its ancestors are marked too.
        while(this.parents[node]>=0){node=this.parents[node];if(this.dirtyAncestors[node])break;this.dirtyAncestors[node]=1;this.dirtyAncestorList.push(node);}
        this.objectBatch.nodeStart=0;this.objectBatch.nodeEnd=Math.max(this.objectBatch.nodeEnd,leaf+1);
      } else {
        while(this.parents[node]>=0){node=this.parents[node];refitNode(tree,node);}
        this.uploadNodes(0,leaf+1);
      }
    }
    if(this.objectBatch){this.objectBatch.objectStart=Math.min(this.objectBatch.objectStart,index);this.objectBatch.objectEnd=Math.max(this.objectBatch.objectEnd,index+1);}
    else this.device.queue.writeBuffer(this.objects,index*96,data,at,24);
    this.sceneRevision++;
    return true;
  }

  // Apply the same ordered updates as updateObject, coalescing GPU uploads.
  // If an update fails, earlier successful edits are still uploaded.
  updateObjects(updates) {
    if(!Array.isArray(updates))throw Error('Object updates must be an array');
    if(this.objectBatch)throw Error('Object update batches cannot be nested');
    const batch={nodeStart:Infinity,nodeEnd:0,objectStart:Infinity,objectEnd:0};
    this.objectBatch=batch;
    let changed=0;
    try{
      for(const update of updates){
        if(!update||typeof update!=='object'||Array.isArray(update))throw Error('Invalid object update');
        // The record itself: both paths read the same (also inherited) fields.
        if(this.updateObject(update.id,update))changed++;
      }
    }finally{
      this.objectBatch=null;
      // Preorder indices put every parent before its children.
      if(this.dirtyAncestorList.length*16<batch.nodeEnd){
        this.dirtyAncestorList.sort(descending);
        for(const node of this.dirtyAncestorList){refitNode(this.nodeData,node);this.dirtyAncestors[node]=0;}
      } else {
        for(let node=batch.nodeEnd-1;node>=0;node--)if(this.dirtyAncestors[node]){refitNode(this.nodeData,node);this.dirtyAncestors[node]=0;}
      }
      this.dirtyAncestorList.length=0;
      if(batch.nodeEnd>batch.nodeStart)this.uploadNodes(batch.nodeStart,batch.nodeEnd);
      if(batch.objectEnd>batch.objectStart)this.device.queue.writeBuffer(this.objects,batch.objectStart*96,this.objectData,batch.objectStart*24,(batch.objectEnd-batch.objectStart)*24);
    }
    return changed;
  }

  uploadNodes(start,end) {
    const tree=this.nodeData,grouped=this.groupedNodes,queue=this.device.queue;
    if(!grouped){
      queue.writeBuffer(this.nodes,start*32,tree,start*8,(end-start)*8);
      return;
    }
    const split=grouped.start,data=grouped.data;
    if(start<split)data.set(tree.subarray(start*8,Math.min(end,split)*8),start*8);
    let gpuStart=start,gpuEnd=end;
    if(end>split){
      const firstGroup=Math.floor((Math.max(start,split)-split)/MOVERS_PER_GROUP);
      const lastGroup=Math.ceil((end-split)/MOVERS_PER_GROUP);
      if(start>=split)gpuStart=split+firstGroup*(MOVERS_PER_GROUP+1);
      for(let group=firstGroup;group<lastGroup;group++){
        const first=split+group*MOVERS_PER_GROUP;
        const last=Math.min(first+MOVERS_PER_GROUP,tree.length/8);
        const header=split+group*(MOVERS_PER_GROUP+1),at=header*8;
        gpuEnd=header+1+last-first;
        for(let axis=0;axis<3;axis++){data[at+axis]=Infinity;data[at+4+axis]=-Infinity;}
        data[at+3]=0;data[at+7]=gpuEnd;
        for(let node=first;node<last;node++){
          const src=node*8,dst=(header+1+node-first)*8;
          for(let axis=0;axis<3;axis++){
            const lo=tree[src+axis],hi=tree[src+4+axis];
            data[dst+axis]=lo;data[dst+4+axis]=hi;
            data[at+axis]=Math.min(data[at+axis],lo);
            data[at+4+axis]=Math.max(data[at+4+axis],hi);
          }
          data[dst+3]=tree[src+3];data[dst+7]=dst/8+1;
        }
      }
    }
    queue.writeBuffer(this.nodes,gpuStart*32,data,gpuStart*8,(gpuEnd-gpuStart)*8);
  }

  async readGeometry() {
    const length=this.width*this.height*8,d=this.device;
    const read=d.createBuffer({size:length,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    const encoder=d.createCommandEncoder();encoder.copyBufferToBuffer(this.geometry,0,read,0,length);
    d.queue.submit([encoder.finish()]);await read.mapAsync(GPUMapMode.READ);
    const data=new Float32Array(read.getMappedRange().slice(0));read.unmap();read.destroy();return data;
  }

  async readTimings() {
    if(!this.timingBuffer||!this.timingStages)return null;
    if(this.readingTimings)throw Error('Timing readback already in flight');
    this.readingTimings=true;
    const stages=this.timingStages,d=this.device;
    let read;
    try {
      read=this.timingRead??=d.createBuffer({size:TIMING_BYTES,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      const encoder=d.createCommandEncoder();encoder.copyBufferToBuffer(this.timingBuffer,0,read,0,TIMING_BYTES);
      d.queue.submit([encoder.finish()]);await read.mapAsync(GPUMapMode.READ);
      const values=new BigUint64Array(read.getMappedRange());
      // Some adapters timestamp the start of presentation during earlier
      // compute. The end markers bound the work after the HUD dispatch.
      const afterHud=stages.hud&&stages.presentation&&values[3]>=values[7];
      return {
        computeMs:Number(values[1]-values[0])/1e6,
        presentationMs:stages.presentation?Number(values[3]-values[2])/1e6:null,
        encodeMs:stages.encode?Number(values[5]-values[4])/1e6:null,
        hudMs:stages.hud?Number(values[7]-values[6])/1e6:null,
        hudToGlyphEndMs:afterHud?Number(values[3]-values[7])/1e6:null,
      };
    } finally {try{read?.unmap();}finally{this.readingTimings=false;}}
  }

  async readPixels() {
    return this.readPixelsInto(new Uint8Array(this.width*this.height*4));
  }

  async readPixelsInto(data,geometry) {
    if(!(data instanceof Uint8Array)||data.length!==this.width*this.height*4)throw Error('RGBA readback destination has wrong size');
    if(geometry!==undefined&&(!(geometry instanceof Float32Array)||geometry.length!==this.width*this.height*2))throw Error('Geometry readback destination has wrong size');
    if(this.readingPixels)throw Error('Pixel readback already in flight');
    this.readingPixels=true;
    let read,geometryRead;
    try {
    const stride=Math.ceil(this.width*4/256)*256,d=this.device;
    read=this.pixelRead??=d.createBuffer({size:stride*this.height,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    geometryRead=geometry?(this.geometryRead??=d.createBuffer({size:geometry.byteLength,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})):null;
    const encoder=d.createCommandEncoder();
    encoder.copyTextureToBuffer({texture:this.output},{buffer:read,bytesPerRow:stride},[this.width,this.height]);
    if(geometryRead)encoder.copyBufferToBuffer(this.geometry,0,geometryRead,0,geometry.byteLength);
    d.queue.submit([encoder.finish()]);await Promise.all([read.mapAsync(GPUMapMode.READ),...(geometryRead?[geometryRead.mapAsync(GPUMapMode.READ)]:[])]);
    const mapped=new Uint8Array(read.getMappedRange());
    for(let y=0;y<this.height;y++)data.set(mapped.subarray(y*stride,y*stride+this.width*4),y*this.width*4);
    if(geometryRead)geometry.set(new Float32Array(geometryRead.getMappedRange()));
    return data;
    } finally {try{read?.unmap();geometryRead?.unmap();}finally{this.readingPixels=false;}}
  }

  async presentSurfaceCells(cells,columns,rows) {
    this.presentingGlyphs=this.surfaceGlyphs;
    if(!this.presentingGlyphs)return;
    this.device.queue.writeBuffer(this.textEncoder.cells,0,cells);
    const encoder=this.device.createCommandEncoder();
    this.glyphs.encode(encoder,this.context.getCurrentTexture().createView(),this.textEncoder.cells,columns,rows,this.timingQueries?{querySet:this.timingQueries,beginningOfPassWriteIndex:2,endOfPassWriteIndex:3}:undefined);
    if(this.timingQueries){this.timingStages={encode:false,presentation:true};encoder.resolveQuerySet(this.timingQueries,0,TIMING_QUERIES,this.timingBuffer,0);}
    this.device.queue.submit([encoder.finish()]);await this.device.queue.onSubmittedWorkDone();
  }

  async pick(x,y) {
    if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=this.width||y>=this.height) throw Error('Pick outside render surface');
    const d=this.device,read=d.createBuffer({size:8,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    const encoder=d.createCommandEncoder();encoder.copyBufferToBuffer(this.geometry,(y*this.width+x)*8,read,0,8);
    d.queue.submit([encoder.finish()]);await read.mapAsync(GPUMapMode.READ);
    const values=new Float32Array(read.getMappedRange());const result={distance:values[0],id:values[1]};
    read.unmap();read.destroy();return result;
  }

  destroy() {
    this.objectIndices=null;
    for(const resource of this.resources) resource.destroy();
    this.output?.destroy();this.geometry?.destroy();this.radiance?.destroy();this.context.unconfigure();
    this.timingBuffer?.destroy();this.timingQueries?.destroy();
    this.timingRead?.destroy();
    this.pixelRead?.destroy();
    this.geometryRead?.destroy();
    this.textEncoder?.destroy();
    this.glyphs?.destroy();
    this.device.destroy();
  }
}
