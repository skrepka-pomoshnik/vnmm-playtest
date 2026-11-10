// Integer image-cell contract, checked against render::host_text in WASM.
struct Grid { columns:u32, rows:u32, braille:u32, unused:u32 }
struct Cell { code:u32, foreground:u32, background:u32 }
@group(0) @binding(0) var image:texture_2d<f32>;
@group(0) @binding(1) var<storage,read_write> cells:array<Cell>;
@group(0) @binding(2) var<uniform> grid:Grid;
fn pixel(p:vec2u)->vec3u {return vec3u(round(textureLoad(image,vec2i(p),0).rgb*255.0));}
fn luma(p:vec3u)->u32 {return (77u*p.r+150u*p.g+29u*p.b+128u)>>8u;}
fn pack(p:vec3u)->u32 {return (p.r<<16u)|(p.g<<8u)|p.b;}
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u) {
  if id.x>=grid.columns||id.y>=grid.rows {return;}
  let index=id.y*grid.columns+id.x;
  if grid.braille==0u {
    // Each ASCII cell maps the mean of its 2x4 samples, as host_text.rs does.
    var sum=vec3u(0);for(var i=0u;i<8u;i++){sum+=pixel(id.xy*vec2u(2,4)+vec2u(i%2u,i/2u));}
    let p=sum/8u;let peak=max(1u,max(p.r,max(p.g,p.b)));
    let ramp=array<u32,10>(32u,46u,44u,58u,59u,111u,120u,37u,35u,64u);
    let level=u32(clamp(i32(luma(p))-20,0,160));
    cells[index]=Cell(ramp[(level*9u+80u)/160u],pack(p*210u/peak),0xffffffffu);return;
  }
  let order=array<u32,8>(0u,4u,6u,2u,3u,7u,5u,1u);
  let bits=array<u32,8>(1u,8u,2u,16u,4u,32u,64u,128u);
  var pixels:array<vec3u,8>;var values:array<u32,8>;
  var sum=0u;var low=255u;var high=0u;
  for(var i=0u;i<8u;i++){
    pixels[i]=pixel(id.xy*vec2u(2,4)+vec2u(i%2u,i/2u));values[i]=luma(pixels[i]);
    sum+=values[i];low=min(low,values[i]);high=max(high,values[i]);
  }
  let edge=high-low>=32u;var foreground=vec3u(0);var background=vec3u(0);var lit=0u;var mask=0u;
  for(var i=0u;i<8u;i++){
    let on=select(values[i]*16u>order[i]*512u+256u,values[i]*8u>=sum,edge);
    if on {mask|=bits[i];foreground+=pixels[i];lit++;}else{background+=pixels[i];}
  }
  foreground=select(background/8u,foreground/max(1u,lit),lit>0u);
  background=select(background/max(1u,8u-lit),foreground,lit==8u);
  cells[index]=Cell(select(0x2800u+mask,32u,mask==0u),pack(foreground),pack(background));
}
