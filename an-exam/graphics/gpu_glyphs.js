// Browser font rasterization happens once per font/DPR, never per frame.
const MAX_GLYPH_PIXELS=16777216;

// Each Braille cell encodes eight scene samples. Keep their centres on the
// ray grid even at small sizes, where font hinting can erase thin edges.
const DOT_BITS = [1, 8, 2, 16, 4, 32, 64, 128];
function drawDots(ctx, mask, x, y, width, height, fill) {
  const dx = width / 2, dy = height / 4;
  const radius = Math.min(dx, dy) * fill * 0.32;
  ctx.beginPath();
  for (let i = 0; i < DOT_BITS.length; i++) {
    if (!(mask & DOT_BITS[i])) continue;
    ctx.roundRect(x + ((i % 2) + (1 - fill) / 2) * dx,
      y + ((i >> 1) + (1 - fill) / 2) * dy, dx * fill, dy * fill, radius);
  }
  ctx.fill();
}

export function fitPixelRatio(width,height,requested,maxDimension,maxPixels=MAX_GLYPH_PIXELS) {
  if(![width,height,requested,maxDimension,maxPixels].every(Number.isFinite)
    ||width<=0||height<=0||requested<=0||maxDimension<1||maxPixels<1)throw Error('Invalid adaptive glyph dimensions');
  return Math.min(requested,maxDimension/width,maxDimension/height,Math.sqrt(maxPixels/(width*height)));
}

export class GpuGlyphPresenter {
  static async create(device,format,source) {
    const module=device.createShaderModule({code:source,label:'ludus Unicode glyphs'});
    const info=await module.getCompilationInfo(),errors=info.messages.filter(m=>m.type==='error');
    if(errors.length)throw Error(errors.map(m=>m.message).join('\n'));
    const pipeline=await device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'vertex'},fragment:{module,entryPoint:'fragment',targets:[{format}]},primitive:{topology:'triangle-list'}});
    return new GpuGlyphPresenter(device,pipeline);
  }
  constructor(device,pipeline) {
    this.device=device;this.pipeline=pipeline;this.padding=2;
    this.uniform=device.createBuffer({size:80,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
    // Glyphs are rasterized at the output pixel ratio. Nearest sampling keeps
    // their strokes on that grid instead of softening them at low resolution.
    this.sampler=device.createSampler({magFilter:'nearest',minFilter:'nearest'});
  }
  configure(canvas,{columns,rows,cellWidth,lineHeight,font,width,height,pixelRatio=1,sharpness=1,snapAdvance=false,background=[11/255,16/255,13/255],foreground=[189/255,201/255,173/255]}) {
    if(!Number.isInteger(columns)||!Number.isInteger(rows)||columns<1||rows<1||columns>1024||rows>512)throw Error('Invalid glyph grid');
    if(![cellWidth,lineHeight,width,height,pixelRatio].every(v=>Number.isFinite(v)&&v>0)||typeof font!=='string'||!font)throw Error('Invalid glyph font or dimensions');
    if(![background,foreground].every(c=>c?.length===3&&c.every(v=>Number.isFinite(v)&&v>=0&&v<=1)))throw Error('Invalid glyph colors');
    if(!Number.isFinite(sharpness)||sharpness<1||sharpness>2)throw Error('Glyph sharpness must be 1..2');
    const scale=fitPixelRatio(width,height,pixelRatio,this.device.limits.maxTextureDimension2D);
    const w=Math.max(1,Math.floor(width*scale)),h=Math.max(1,Math.floor(height*scale));
    const key=JSON.stringify([font,cellWidth,lineHeight,scale,this.dotFill ?? 0]);
    if(key!==this.fontKey){this.buildAtlas(font,cellWidth,lineHeight,scale);this.fontKey=key;}
    this.effectivePixelRatio=scale;
    const sx=w/width,sy=h/height,advance=cellWidth*scale,rounded=Math.round(advance);
    // A clamped display uses a different scale from the one measured by the
    // text presenter. Do not snap based on the original device pixel ratio.
    const snap=snapAdvance&&scale===pixelRatio&&rounded>=1&&Math.abs(advance-rounded)<0.01;
    const cellPixels=snap?rounded:cellWidth*sx;
    this.grid=new Float32Array([w,h,(w-columns*cellPixels)/2,(height-rows*lineHeight)*sy/2,cellPixels,lineHeight*sy,this.tileWidth,this.tileHeight,columns,rows,this.padding,sharpness,...background,1,...foreground,1]);
    this.columns=columns;this.rows=rows;
    this.device.queue.writeBuffer(this.uniform,0,this.grid);
    if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
    this.bindings=new WeakMap();
  }
  buildAtlas(font,cellWidth,lineHeight,pixelRatio) {
    if(!document.fonts.check(font))throw Error('Glyph font must be loaded before configuring presentation');
    const tileWidth=Math.ceil(cellWidth*pixelRatio)+this.padding*2,tileHeight=Math.ceil(lineHeight*pixelRatio)+this.padding*2;
    const atlasColumns=32,atlasRows=20;
    const width=tileWidth*atlasColumns,height=tileHeight*atlasRows;
    if(width>this.device.limits.maxTextureDimension2D||height>this.device.limits.maxTextureDimension2D||width*height>4194304)throw Error('Glyph atlas exceeds adapter or 4M-pixel limit');
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Canvas font rasterization is unavailable');
    ctx.scale(pixelRatio,pixelRatio);ctx.font=font;ctx.fontKerning='none';ctx.fillStyle='#fff';
    const metrics=ctx.measureText('M'),ascent=metrics.fontBoundingBoxAscent??metrics.actualBoundingBoxAscent,descent=metrics.fontBoundingBoxDescent??metrics.actualBoundingBoxDescent;
    const baseline=(lineHeight-ascent-descent)/2+ascent;
    for(let i=32;i<640;i++){
      if(i===127)continue;
      const code=i<128?i:i<384?0x2800+i-128:0x0400+i-384;
      const x=((i%atlasColumns)*tileWidth+this.padding)/pixelRatio;
      const y=(Math.floor(i/atlasColumns)*tileHeight+this.padding)/pixelRatio;
      if(this.dotFill && i>=128 && i<384) drawDots(ctx,i-128,x,y,cellWidth,lineHeight,this.dotFill);
      else ctx.fillText(String.fromCodePoint(code),x,y+baseline);
    }
    const pixels=ctx.getImageData(0,0,width,height);
    const texture=this.device.createTexture({size:[width,height],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
    this.device.queue.writeTexture({texture},pixels.data,{bytesPerRow:width*4},[width,height]);
    this.atlas?.destroy();this.atlas=texture;this.tileWidth=tileWidth;this.tileHeight=tileHeight;
    this.atlasPixels=pixels;this.bindings=new WeakMap();
  }
  encode(encoder,target,cells,columns,rows,timestampWrites) {
    if(!this.grid||columns!==this.columns||rows!==this.rows)throw Error('Configure glyph layout for the current text grid');
    let bind=this.bindings.get(cells);
    if(!bind){bind=this.device.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:cells}},{binding:1,resource:this.atlas.createView()},{binding:2,resource:this.sampler},{binding:3,resource:{buffer:this.uniform}}]});this.bindings.set(cells,bind);}
    const pass=encoder.beginRenderPass({timestampWrites,colorAttachments:[{view:target,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,1]}]});
    pass.setPipeline(this.pipeline);pass.setBindGroup(0,bind);pass.draw(3);pass.end();
  }
  destroy(){this.uniform.destroy();this.atlas?.destroy();}
}
