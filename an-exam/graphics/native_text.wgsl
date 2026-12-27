// Analytic SceneImage adapter + native dither/Full Match kernels. Prepared
// category curves, gamma and linearization tables come from Rust, not JS.
struct Grid { columns:u32, rows:u32, braille:u32, unused:u32, projection:vec4f }
struct Cell { code:u32, foreground:u32, background:u32 }
struct Sample { color:vec3f, brightness:f32, screen:vec2f, pattern:vec2f, distance:f32, sky:bool }
struct Frequency { pattern:f32, spacing:f32, stretch:f32, contrast:f32, texture:f32, low:f32, high:f32 }
struct Pattern { level:u32, scale:f32, tweak:f32 }
struct Kernel { lower:Pattern, upper:Pattern, blend:f32, contrast:f32, threshold_mix:f32, flat:f32, source_mix:f32 }
@group(0) @binding(0) var image:texture_2d<f32>;
@group(0) @binding(1) var<storage,read_write> cells:array<Cell>;
@group(0) @binding(2) var<uniform> grid:Grid;
@group(0) @binding(3) var<storage,read> tables:array<u32>;
@group(0) @binding(4) var<storage,read> geometry:array<vec2f>;
@group(0) @binding(5) var previous_image:texture_2d<f32>;
@group(0) @binding(6) var<storage,read> previous_geometry:array<vec2f>;
// Tiled kernels are always Braille. Untiled external callers can use either
// grid mode with the same pipeline, including the legacy constructor.
fn braille()->bool {return CACHE_SAMPLES || grid.braille!=0u;}
override CACHE_SAMPLES:bool=false;
override GROUP_ROWS:u32=8u;
// An 8x4-cell Braille tile plus its one-sample halo: 18x18 samples,
// under 8 KiB including reuse flags. ASCII specializes out this storage.
var<workgroup> tile_colors:array<vec4f,324>;
// x: exact f32 depth bits. y: sky bit 0, unchanged bit 1, RGB8 at bits 8..31.
// Object ids otherwise only determine Feature/Sky in this native adapter.
var<workgroup> tile_geometry:array<vec2u,324>;
var<workgroup> tile_origin:vec2i;
const EPS:f32=0.00000011920928955078125;
fn t(i:u32)->f32{return bitcast<f32>(tables[i]);}
fn category(s:Sample)->u32{return select(64u,580u,s.sky);}
fn luma(c:vec3f)->f32{return clamp(0.299*c.r+0.587*c.g+0.114*c.b,0.0,1.0);}
fn sample_at(p:vec2u)->Sample {
  let pixel=select(p*vec2u(2,4)+vec2u(1,2),p,braille());let size=textureDimensions(image);
  var color:vec4f;var g:vec2f;
  if CACHE_SAMPLES {
    let local=vec2u(vec2i(p)-tile_origin);let at=local.y*18u+local.x;
    color=tile_colors[at];let cached=tile_geometry[at];
    g=vec2f(bitcast<f32>(cached.x),select(1.0,0.0,(cached.y&1u)!=0u));
  }else{
    let encoded=vec3u(round(textureLoad(image,vec2i(pixel),0).rgb*255.0));
    let rgb=vec3f(t(5192u+encoded.r),t(5192u+encoded.g),t(5192u+encoded.b));
    color=vec4f(rgb,luma(rgb));g=geometry[pixel.y*size.x+pixel.x];
  }
  let screen=vec2f((2.0*(f32(pixel.x)+0.5)/f32(size.x)-1.0)*grid.projection.x*grid.projection.y,(1.0-2.0*(f32(pixel.y)+0.5)/f32(size.y))*grid.projection.x);
  return Sample(color.rgb,color.a,screen,screen*8.0,g.x,g.y==0.0);
}
fn compatible(a:Sample,b:Sample)->bool{return a.sky==b.sky&&abs(a.distance-b.distance)<=max(0.75,max(a.distance,b.distance)*0.22);}
// The native kernels' grid: Braille samples, or ASCII cells whose
// representative is column 1, row 2 of the cell's 2x4 samples.
fn native_size()->vec2u{return select(vec2u(grid.columns,grid.rows),textureDimensions(image),braille());}
fn native_sample(p:vec2u)->Sample{return sample_at(p);}
fn encoded_at(p:vec2u)->vec3u {
  if CACHE_SAMPLES {
    let local=vec2u(vec2i(p)-tile_origin);let packed=tile_geometry[local.y*18u+local.x].y;
    return vec3u((packed>>8u)&255u,(packed>>16u)&255u,packed>>24u);
  }
  return vec3u(round(textureLoad(image,vec2i(p),0).rgb*255.0));
}
fn axis_derivative(p:vec2u,s:Sample,horizontal:bool)->vec3f {
  let size=native_size();let axis=select(1u,0u,horizontal);var back=vec2f(0);var forward=vec2f(0);var has_back=false;var has_forward=false;
  if p[axis]>0u {var q=p;q[axis]--;let n=native_sample(q);if compatible(s,n){back=s.pattern-n.pattern;has_back=true;}}
  if p[axis]+1u<size[axis] {var q=p;q[axis]++;let n=native_sample(q);if compatible(s,n){forward=n.pattern-s.pattern;has_forward=true;}}
  var d=select(forward,back,has_back);if has_back&&has_forward {d=(back+forward)*0.5;}
  return vec3f(d,select(0.0,1.0,(has_back||has_forward)&&dot(d,d)>EPS));
}
fn texture_factor(p:vec2u,s:Sample)->f32 {
  let size=native_size();var sum=0.0;var count=0.0;
  for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){
    if x==0&&y==0 {continue;}let q=max(vec2i(0),vec2i(p)+vec2i(x,y));if any(q>=vec2i(size)){continue;}
    let n=native_sample(vec2u(q));if compatible(s,n){sum+=abs(s.brightness-n.brightness);count+=1.0;}
  }}return select(1.0,clamp(sum/max(count,1.0)*10.0,0.0,1.0),count>0.0);
}
fn adjusted_index(s:Sample,c:u32)->u32 {
  let b=select(s.brightness,1.0-s.brightness,t(23u)>=0.6);let remap=t(c+4u+u32(floor(b*255.0+0.5)));return u32(floor(remap*255.0+0.5));
}
fn frequency(p:vec2u,s:Sample,c:u32)->Frequency {
  let detail=1.0+t(10u)*clamp((s.distance-1.5)/18.0,0.0,1.0);
  let radial=clamp(1.0-t(15u)*clamp(length(s.screen),0.0,1.6)*0.34,0.7,1.2);
  let dx=axis_derivative(p,s,true);let dy=axis_derivative(p,s,false);let x=dx.xy*radial;let y=dy.xy*radial;
  let q=dot(x,x)+dot(y,y);let r=x.x*y.y-x.y*y.x;let discriminant=sqrt(max(q*q-4.0*r*r,0.0));
  let high=sqrt(max((q+discriminant)*0.5,0.0));let low=sqrt(max((q-discriminant)*0.5,0.0));
  let scale=t(c);let spacing_multiplier=t(c+260u+adjusted_index(s,c));
  if dx.z==0.0||dy.z==0.0||high<=EPS {
    let pattern=max(scale*radial*detail*max(s.distance,0.25),EPS);
    return Frequency(pattern,max(pattern*spacing_multiplier*1.35,1.0),1.0,scale*detail,1.0,pattern,pattern);
  }
  let pattern=max(low*scale*detail,EPS);
  return Frequency(pattern,max(pattern*spacing_multiplier*1.35,1.0),clamp(low/high,0.05,1.0),max(high*scale*detail,EPS),texture_factor(p,s),max(low,EPS),max(high,EPS));
}
fn level_from_spacing(spacing:f32,bias:f32)->f32{return clamp(log2(clamp(max(spacing,1.0)*exp2(bias),1.0,32.0)),0.0,5.0);}
fn pattern_sampling(base:f32,level_f:f32,level:u32)->Pattern {
  let total=f32(1u<<(level*2u));let sub=select(total*0.25,1.0,total<4.0);
  let fractional=select(clamp(level_f-f32(level),0.0,1.0),0.0,level==5u);
  let original=sub+(total-sub)*(1.0-fractional);let quantized=clamp(floor(original+0.5),sub,total);
  return Pattern(level,max(base,EPS)*f32(1u<<level),select(1.0,sqrt(quantized/original),t(27u)>=0.5&&original>0.0));
}
fn kernel(local:Frequency,c:u32)->Kernel {
  let span=clamp(log2(local.high/max(local.low,EPS)),0.0,3.0)/3.0;
  let fractal=clamp((1.0-local.stretch)*0.18+span*0.16+local.texture*0.08,0.0,0.4);
  let level=level_from_spacing(local.spacing,t(14u)+fractal);let lower=u32(floor(level));let upper=select(u32(ceil(level)),lower,t(27u)>=0.5);
  let plain_level=level_from_spacing(local.spacing,t(14u));
  let density=clamp(pow(local.high,0.7),0.8,3.6);let boost=clamp(density*(1.0+span*0.32),0.8,4.2);
  let contrast=(t(5u)*t(c+1u))*boost*clamp(pow(local.contrast,0.58),0.9,2.6)*clamp(pow(1.0/max(local.stretch,0.05),0.18),1.0,1.45)*(1.0-abs(fract(plain_level)-0.5)*0.06)*(0.68+local.texture*0.32)*0.1;
  let flatness=clamp((local.spacing-3.0)/9.0,0.0,1.0);
  let flat=clamp(pow(1.0-local.texture,1.18)*(0.66+flatness*0.46)*(1.0-span*0.18)*t(21u),0.0,0.95);
  let lower_pattern=pattern_sampling(local.pattern,plain_level,lower);var upper_pattern=lower_pattern;
  if upper!=lower {upper_pattern=pattern_sampling(local.pattern,plain_level,upper);}
  return Kernel(lower_pattern,upper_pattern,level-f32(lower),contrast,1.0-(1.0-local.texture)*0.12,flat,0.35+flatness*0.2);
}
fn threshold(level:u32,x:i32,y:i32)->f32 {
  if level==0u{return 0.5;}let order=array<u32,4>(0u,2u,3u,1u);let mask=(1u<<level)-1u;let px=u32(x)&mask;let py=u32(y)&mask;var rank=0u;
  for(var shift=i32(level)-1;shift>=0;shift--){rank=rank*4u+order[((py>>u32(shift))&1u)*2u+((px>>u32(shift))&1u)];}
  return (f32(rank)+0.5)/f32(1u<<(level*2u));
}
fn coverage_level(s:Sample,c:u32,k:Kernel,pattern:Pattern)->f32 {
  let brightness=select(s.brightness,1.0-s.brightness,t(23u)>=0.6);let adjusted=t(c+4u+u32(floor(brightness*255.0+0.5)));
  let p=vec2i(floor(s.pattern*pattern.scale));let th=threshold(pattern.level,p.x,p.y);
  let base_weight=clamp(1.05/(1.0+k.contrast),0.0,1.0);let base=0.5*(1.0-base_weight)+brightness*base_weight;
  let fill=select((t(8u)+t(9u)*clamp((s.distance-8.0)/20.0,0.0,1.0))*0.15,0.0,s.sky);
  let ordered=clamp((adjusted*pattern.tweak*k.threshold_mix-th)*k.contrast+base+fill,0.0,1.0);
  let gradient=adjusted*(1.0-k.source_mix)+brightness*k.source_mix;return clamp(ordered*(1.0-k.flat)+gradient*k.flat,0.0,1.0);
}
fn coverage(s:Sample,c:u32,k:Kernel)->f32 {
  var value=coverage_level(s,c,k,k.lower);if k.lower.level!=k.upper.level {value=value*(1.0-k.blend)+coverage_level(s,c,k,k.upper)*k.blend;}
  value=select(value,1.0-value,t(23u)>=0.6);return clamp((value-0.5)*t(6u)+0.5+t(7u),0.0,1.0);
}
fn ring(p:vec2u,value:f32,interior:bool)->f32 {
  if interior {
    let ortho=sample_at(p-vec2u(1,0)).brightness+sample_at(p+vec2u(1,0)).brightness+sample_at(p-vec2u(0,1)).brightness+sample_at(p+vec2u(0,1)).brightness;
    let diagonal=sample_at(p-vec2u(1,1)).brightness+sample_at(p+vec2u(1,0)-vec2u(0,1)).brightness+sample_at(p+vec2u(0,1)-vec2u(1,0)).brightness+sample_at(p+vec2u(1,1)).brightness;
    return clamp((value*0.60+ortho*0.04+diagonal*0.02)*(1.0/0.84),0.0,1.0);
  }
  let offsets=array<vec2i,8>(vec2i(-1,0),vec2i(1,0),vec2i(0,-1),vec2i(0,1),vec2i(-1,-1),vec2i(1,-1),vec2i(-1,1),vec2i(1,1));
  var sum=value*0.60;var weight=0.60;
  for(var i=0u;i<8u;i++){let q=vec2i(p)+offsets[i];if any(q<vec2i(0))||any(q>=vec2i(textureDimensions(image))){continue;}let w=select(0.01,0.04,i<4u);sum+=sample_at(vec2u(q)).brightness*w;weight+=w;}
  return clamp(sum/weight,0.0,1.0);
}
fn native_color(input:vec3f)->u32 {
  let color=clamp(input,vec3f(0),vec3f(1));let lum=luma(color);let graded_luma=clamp((lum-0.5)*1.08+0.5,0.0,1.0);
  let scale=select(0.0,graded_luma/max(lum,0.0001),lum>0.0001);let shadow=1.0-smoothstep(0.08,0.34,lum);let highlight=smoothstep(0.62,0.98,lum)*0.14;
  let graded=clamp(color*scale*(1.0-shadow*0.12)*(1.0-highlight)+vec3f(graded_luma)*highlight,vec3f(0),vec3f(1));
  let index=vec3u(floor(graded*4095.0+0.5));return (tables[1096u+index.r]<<16u)|(tables[1096u+index.g]<<8u)|tables[1096u+index.b];
}
fn unicode(mask:u32)->u32 {let m=(mask&0xe1u)|((mask&2u)<<2u)|((mask&4u)>>1u)|((mask&8u)<<1u)|((mask&16u)>>2u);return select(0x2800u+m,32u,mask==0u);}
fn background(c:vec3f,mask:u32)->u32{return native_color(c*clamp((0.82+f32(countOneBits(mask))*0.125*0.14)*clamp(t(19u),0.0,1.0),0.0,1.0));}
fn no_empty(mask:u32,color:vec3f,average:f32,peak:f32)->u32 {return select(mask,1u,mask==0u&&t(24u)>=0.5&&(average>=0.08||peak>=0.16||luma(color)>=0.08));}
fn match_mask(cov:array<f32,8>,brightness:array<f32,8>,sum:f32,low:f32,high:f32)->u32 {
  var min_b=1.0;var max_b=0.0;var sum_b=0.0;for(var i=0u;i<8u;i++){min_b=min(min_b,brightness[i]);max_b=max(max_b,brightness[i]);sum_b+=brightness[i];}
  let contrast=max(clamp(high-low,0.0,1.0),clamp(max_b-min_b,0.0,1.0));
  if contrast>=0.55 {
    var mask=0u;var ambiguous=0u;
    for(var i=0u;i<8u;i++){
      let a=cov[i];let b=brightness[i];let ac=a<0.10||a>0.90;let bc=b<0.10||b>0.90;var known=false;var on=false;
      if ac&&bc {known=(a>=0.5)==(b>=0.5);on=select(b>=0.5,a>=0.5,a>=b);}else if ac {known=true;on=a>=0.5;}else if bc {known=true;on=b>=0.5;}
      if known {if on {mask|=1u<<i;}}else{ambiguous++;}
    }if ambiguous<=1u{return mask;}
  }
  let average=sum*0.125;let avg_b=sum_b*0.125;let brightness_mix=clamp(0.18+contrast*0.32,0.18,0.50);var costs:array<f32,8>;var indices:array<u32,8>;var fill=0.0;
  for(var i=0u;i<8u;i++){
    let blended=cov[i]*(1.0-brightness_mix)+brightness[i]*brightness_mix;
    let structure=clamp(abs(cov[i]-average)*1.25+abs(brightness[i]-avg_b)*1.55,0.0,1.0);
    let desired=clamp(average+(blended-average)*(1.0+structure*(0.22+contrast*0.28)),0.0,1.0);
    let weight=1.0+structure*(0.75+contrast*0.75);costs[i]=(1.0-2.0*desired)*weight;indices[i]=i;fill+=desired;
  }
  fill*=0.125;
  for(var i=1u;i<8u;i++){let cost=costs[i];let index=indices[i];var at=i;loop{if at==0u||cost>=costs[at-1u]{break;}costs[at]=costs[at-1u];indices[at]=indices[at-1u];at--;}costs[at]=cost;indices[at]=index;}
  let penalty=0.24+contrast*0.34;var best=fill*fill*penalty;var best_mask=0u;var mask=0u;var total=0.0;
  for(var i=0u;i<8u;i++){total+=costs[i];mask|=1u<<indices[i];let error=f32(i+1u)*0.125-fill;let score=total+error*error*penalty;if score<best||(score==best&&mask<best_mask){best=score;best_mask=mask;}}
  return best_mask;
}
fn native_cell(id:vec3u,need_colors:bool)->Cell {
  if !braille() {
    let s=native_sample(id.xy);let c=category(s);let value=coverage(s,c,kernel(frequency(id.xy,s,c),c));let ramp=array<u32,10>(32u,46u,44u,58u,59u,111u,120u,37u,35u,64u);let code=ramp[u32(floor(value*9.0+0.5))];
    return Cell(code,select(native_color(s.color),0xffffffffu,code==32u),native_color(s.color*0.48));
  }
  let origin=id.xy*vec2u(2,4);var brightness:array<f32,8>;var cov:array<f32,8>;var color=vec3f(0);var sum_b=0.0;var low_b=1.0;var high_b=0.0;
  for(var i=0u;i<8u;i++){let s=sample_at(origin+vec2u(i%2u,i/2u));brightness[i]=s.brightness;sum_b+=s.brightness;color+=s.color;low_b=min(low_b,s.brightness);high_b=max(high_b,s.brightness);}
  color*=0.125;let avg_b=sum_b*0.125;
  if high_b<t(28u){return Cell(32u,0xffffffffu,background(color,0u));}
  if high_b-low_b<=t(29u){let masks=array<u32,9>(0u,1u,9u,73u,75u,91u,95u,127u,255u);let count=u32(clamp(floor(fma(avg_b,8.0,0.15)+0.5),0.0,8.0));let mask=no_empty(masks[count],color,avg_b,avg_b);return Cell(unicode(mask),select(0xffffffffu,native_color(clamp(color*clamp(t(18u),0.0,2.0),vec3f(0),vec3f(1))),mask!=0u),background(color,mask));}
  let hero=high_b-low_b>t(30u);let center=origin+vec2u(1,1);let middle=sample_at(center);let center_cat=category(middle);let common_kernel=kernel(frequency(center,middle,center_cat),center_cat);
  let interior=id.x>0u&&id.x+1u<grid.columns&&id.y>0u&&id.y+1u<grid.rows;
  var sum=0.0;var low=1.0;var high=0.0;
  // Revisit the shared tile instead of keeping eight full Samples live per lane.
  // Sample 3 is the center: its own kernel is common_kernel, already computed.
  for(var i=0u;i<8u;i++){let p=origin+vec2u(i%2u,i/2u);let sample=sample_at(p);var k=common_kernel;var c=center_cat;if hero&&i!=3u {c=category(sample);k=kernel(frequency(p,sample,c),c);}let value=ring(p,coverage(sample,c,k),interior);cov[i]=value;sum+=value;low=min(low,value);high=max(high,value);}
  let mask=no_empty(match_mask(cov,brightness,sum,low,high),color,sum*0.125,high);
  // Non-flat cells solve colors from the original RGB8 samples below.
  if !need_colors {return Cell(unicode(mask),0u,0u);}
  var lit=vec3f(0);var dark=vec3f(0);var count=0u;
  for(var i=0u;i<8u;i++){let sample=sample_at(origin+vec2u(i%2u,i/2u));if (mask&(1u<<i))!=0u{lit+=sample.color;count++;}else{dark+=sample.color;}}
  let foreground=select(lit/f32(max(count,1u)),color,count==8u);let back=select(dark/f32(max(8u-count,1u)),color,count==8u||mask==0u);
  return Cell(unicode(mask),select(0xffffffffu,native_color(clamp(foreground*clamp(t(18u),0.0,2.0),vec3f(0),vec3f(1))),mask!=0u),background(back,mask));
}

// Already tone-mapped input needs reconstruction, not another terminal grade.
// Mirrors host_text/reconstruction.rs: native glyphs and dither keep colors
// solved to the source's linear mean; Braille keeps native dots only in smooth
// cells and otherwise uses the best faithful split.
fn packed(c:vec3u)->u32{return (c.r<<16u)|(c.g<<8u)|c.b;}
struct Fit { error:u32, mask:u32, fg:vec3u, bg:vec3u }
// Exact RGB8 cell means, matching MEAN_RECIPROCALS in reconstruction.rs.
const MEAN_RECIPROCALS=array<u32,9>(65536u,65536u,32768u,21846u,16384u,13108u,10923u,9363u,8192u);
fn fit(pixels:array<vec3u,8>,mask:u32)->Fit {
  var sums:array<vec3u,2>;var squares:array<u32,2>;var counts:array<u32,2>;
  for(var i=0u;i<8u;i++){let g=select(0u,1u,(mask&(1u<<i))!=0u);counts[g]++;sums[g]+=pixels[i];let p=pixels[i];squares[g]+=p.r*p.r+p.g*p.g+p.b*p.b;}
  return fit_sums(sums,squares,counts,mask);
}
fn fit_sums(sums:array<vec3u,2>,squares:array<u32,2>,counts:array<u32,2>,mask:u32)->Fit {
  var means:array<vec3u,2>;var error=0u;
  for(var g=0u;g<2u;g++){means[g]=(sums[g]*MEAN_RECIPROCALS[counts[g]])>>vec3u(16u);let m=means[g];let s=sums[g];error+=squares[g]+counts[g]*(m.r*m.r+m.g*m.g+m.b*m.b)-2u*(s.r*m.r+s.g*m.g+s.b*m.b);}
  let fg=select(means[1],means[0],counts[1]==0u);let bg=select(means[0],fg,counts[0]==0u);return Fit(error,mask,fg,bg);
}
// Nearest byte whose decoded value times scale matches goal; ties darker.
fn encode_scaled(goal:f32,scale:f32)->u32 {
  var low=0u;var high=255u;
  loop{if low>=high{break;}let mid=(low+high)/2u;if t(5192u+mid)*scale<goal{low=mid+1u;}else{high=mid;}}
  if low>0u&&goal-t(5192u+low-1u)*scale<=t(5192u+low)*scale-goal{low-=1u;}
  return low;
}
// Returns (fg, bg) so ink*fg + paper*bg keeps goal in linear light.
fn solve_channel(goal:f32,ink:f32,paper:f32,preferred:u32)->vec2u {
  if ink==0.0 {let bg=encode_scaled(goal,paper);return vec2u(bg,bg);}
  if paper==0.0 {let fg=encode_scaled(goal,ink);return vec2u(fg,fg);}
  let rest=goal-paper*t(5192u+preferred);
  if rest<0.0 {return vec2u(0u,encode_scaled(goal,paper));}
  if rest>ink {return vec2u(255u,encode_scaled(goal-ink,paper));}
  return vec2u(encode_scaled(rest,ink),preferred);
}
// Codebook from render/glyph_codebook.rs at table word 5448: count, then per
// glyph code point, 0..16 coverage of the 2x4 sub-cells packed in two words,
// and its constant sums aa|ab<<16 and bb (see gpu_tables in surface.rs).
fn glyph_count()->u32{return tables[5448u];}
fn glyph_code(g:u32)->u32{return tables[5449u+g*5u];}
fn glyph_coverage(g:u32,i:u32)->i32{return i32((tables[5450u+g*5u+i/4u]>>((i%4u)*8u))&255u);}
fn div_round(n:i32,d:i32)->i32{if n>=0 {return (2*n+d)/(2*d);}return -((-2*n+d)/(2*d));}
struct GlyphFit { error:u32, fg:vec3u, bg:vec3u }
// Exact integer least squares for 16p=(16-c)bg+c*fg, as fit_coverage in Rust.
// With A=16-c, C=c and the glyph's constant sums aa=sum A^2, ab=sum AC,
// bb=sum C^2, the squared error expands exactly to
//   256 sum p^2 - 32 (b ap + f bp) + b^2 aa + 2 b f ab + f^2 bb,
// so the cell's sum p and sum p^2 are hoisted and each glyph costs one 8-term
// dot product per channel. Every term stays below 2^31 (8 samples of 255).
fn fit_glyph_coverage(pixels:array<vec3u,8>,sum:vec3i,squares:vec3i,g:u32)->GlyphFit {
  let base=5450u+g*5u;let lo=tables[base];let hi=tables[base+1u];let sums=tables[base+2u];
  var dot=vec3i(0);
  for(var i=0u;i<4u;i++){dot+=i32((lo>>(i*8u))&255u)*vec3i(pixels[i]);dot+=i32((hi>>(i*8u))&255u)*vec3i(pixels[i+4u]);}
  let aa=i32(sums&0xffffu);let ab=i32(sums>>16u);let bb=i32(tables[base+3u]);
  let det=aa*bb-ab*ab;var fit=GlyphFit(0u,vec3u(0),vec3u(0));
  for(var ch=0u;ch<3u;ch++){
    let bp=dot[ch];let ap=16*sum[ch]-bp;
    var b=div_round(ap+bp,128);var f=b;
    if det!=0 {b=div_round(16*(bb*ap-ab*bp),det);f=div_round(16*(aa*bp-ab*ap),det);}
    b=clamp(b,0,255);f=clamp(f,0,255);fit.bg[ch]=u32(b);fit.fg[ch]=u32(f);
    fit.error+=u32(256*squares[ch]+b*b*aa+2*b*f*ab+f*f*bb-32*(b*ap+f*bp));
  }
  return fit;
}
fn native_channel(color:u32,c:u32)->f32 {
  if color==0xffffffffu {return 0.0;}
  return t(5192u+((color>>(16u-8u*c))&255u));
}
// Smooth cells keep their native pattern and source mean (reconstruction.rs).
fn styled_cell(code:u32,pixels:array<vec3u,8>,ink:f32,native:Cell)->Cell {
  var fg=vec3u(0);var bg=vec3u(0);
  for(var c=0u;c<3u;c++){
    var sum=0.0;for(var i=0u;i<8u;i++){sum+=t(5192u+pixels[i][c]);}
    let ink_color=native_channel(native.foreground,c);let paper_color=native_channel(native.background,c);
    let native_sum=ink*ink_color+(8.0-ink)*paper_color;
    var paper=0u;
    if braille() {
      // Lower the amplitude of moving dots on nearly flat inputs.
      var ratio=0.5;
      if native_sum>1e-6 {ratio=max(0.5,paper_color*8.0/native_sum);}
      paper=encode_scaled(sum*(0.35+0.65*ratio),8.0);
    } else if native_sum>1e-6 {paper=encode_scaled(paper_color*sum,native_sum);}
    let s=solve_channel(sum,ink,8.0-ink,paper);fg[c]=s.x;bg[c]=s.y;
  }
  return Cell(code,packed(fg),packed(bg));
}
fn reconstruct(id:vec2u)->Cell {
  let bits=array<u32,8>(1u,8u,2u,16u,4u,32u,64u,128u);
  var pixels:array<vec3u,8>;var values:array<u32,8>;var order:array<u32,8>;var native_mask=0u;var total=vec3u(0);var energy=0u;var low=0xffffffffu;var high=0u;
  for(var i=0u;i<8u;i++){
    let p=encoded_at(id*vec2u(2,4)+vec2u(i%2u,i/2u));pixels[i]=p;values[i]=77u*p.r+150u*p.g+29u*p.b;order[i]=i;
    total+=p;energy+=p.r*p.r+p.g*p.g+p.b*p.b;low=min(low,values[i]);high=max(high,values[i]);
  }
  // SMOOTH_RATIO in reconstruction.rs: luma range at most 1/16 of the peak.
  let flat=16u*(high-low)<=high;
  // Non-flat ASCII uses only the glyph fit. Skip its entire dither kernel.
  var native:Cell;
  if braille()||flat {native=native_cell(vec3u(id,0u),flat);}
  if !braille() {
    var native_glyph=0xffffffffu;
    if flat {for(var g=0u;g<glyph_count();g++){if glyph_code(g)==native.code{native_glyph=g;break;}}}
    if flat&&native_glyph!=0xffffffffu {
      var ink=0u;for(var i=0u;i<8u;i++){ink+=u32(glyph_coverage(native_glyph,i));}
      return styled_cell(native.code,pixels,f32(ink)/16.0,native);
    }
    var sum=vec3i(0);var squares=vec3i(0);
    for(var i=0u;i<8u;i++){let p=vec3i(pixels[i]);sum+=p;squares+=p*p;}
    var best=fit_glyph_coverage(pixels,sum,squares,0u);var best_glyph=0u;
    for(var g=1u;g<glyph_count();g++){let candidate=fit_glyph_coverage(pixels,sum,squares,g);if candidate.error<best.error{best=candidate;best_glyph=g;}}
    return Cell(glyph_code(best_glyph),packed(best.fg),packed(best.bg));
  }
  if native.code>=0x2800u {
    for(var i=0u;i<8u;i++){if (native.code&bits[i])!=0u{native_mask|=1u<<i;}}
  }
  if flat {return styled_cell(unicode(native_mask),pixels,f32(countOneBits(native_mask)),native);}
  var best=fit(pixels,native_mask);
  for(var i=1u;i<8u;i++){let index=order[i];var at=i;loop{if at==0u||values[index]>=values[order[at-1u]]{break;}order[at]=order[at-1u];at--;}order[at]=index;}
  // Sorted prefix sums score each split without rescanning all eight samples.
  var mask=255u;var dark=vec3u(0);var dark_energy=0u;
  for(var i=0u;i<8u;i++){
    let p=pixels[order[i]];dark+=p;dark_energy+=p.r*p.r+p.g*p.g+p.b*p.b;mask&=~(1u<<order[i]);
    let candidate=fit_sums(array<vec3u,2>(dark,total-dark),array<u32,2>(dark_energy,energy-dark_energy),array<u32,2>(i+1u,7u-i),mask);
    if candidate.error<best.error{best=candidate;}
  }
  return Cell(unicode(best.mask),packed(best.fg),packed(best.bg));
}
@compute @workgroup_size(8,GROUP_ROWS)
fn main(@builtin(global_invocation_id) id:vec3u,@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32) {
  if CACHE_SAMPLES {
    let origin=vec2i(group.xy*vec2u(16,16))-vec2i(1);
    if lane==0u {tile_origin=origin;}
    for(var at=lane;at<324u;at+=32u){
      let p=vec2u(clamp(origin+vec2i(i32(at%18u),i32(at/18u)),vec2i(0),vec2i(native_size())-vec2i(1)));
      let source=textureLoad(image,vec2i(p),0).rgb;let encoded=vec3u(round(source*255.0));
      let color=vec3f(t(5192u+encoded.r),t(5192u+encoded.g),t(5192u+encoded.b));
      let index=p.y*textureDimensions(image).x+p.x;let g=geometry[index];
      tile_colors[at]=vec4f(color,luma(color));var flags=u32(g.y==0.0);
      if grid.unused!=0u {
        let old=previous_geometry[index];
        flags|=u32(all(source==textureLoad(previous_image,vec2i(p),0).rgb)&&g.x==old.x&&(g.y==0.0)==(old.y==0.0))<<1u;
      }
      tile_geometry[at]=vec2u(bitcast<u32>(g.x),flags|(encoded.r<<8u)|(encoded.g<<16u)|(encoded.b<<24u));
    }
    // Partial edge groups participate before any out-of-grid/reuse return.
    workgroupBarrier();
  }
  if id.x>=grid.columns||id.y>=grid.rows{return;}
  if grid.unused!=0u&&unchanged_cell(id.xy){return;}
  cells[id.y*grid.columns+id.x]=reconstruct(id.xy);
}

fn same_sample(p:vec2i)->bool {
  if CACHE_SAMPLES {let local=vec2u(p-tile_origin);return (tile_geometry[local.y*18u+local.x].y&2u)!=0u;}
  let index=u32(p.y)*textureDimensions(image).x+u32(p.x);let a=geometry[index];let b=previous_geometry[index];
  return all(textureLoad(image,p,0).rgb==textureLoad(previous_image,p,0).rgb)&&a.x==b.x&&(a.y==0.0)==(b.y==0.0);
}
fn unchanged_cell(cell:vec2u)->bool {
  let size=vec2i(textureDimensions(image));let origin=vec2i(cell)*vec2i(2,4);
  if !braille() {
    // ASCII depends on its own 2x4 samples plus the 3x3 neighborhood's
    // representatives (column 1, row 2), which the native kernel reads.
    for(var i=0;i<8;i++){if !same_sample(origin+vec2i(i%2,i/2)){return false;}}
    let cells=vec2i(i32(grid.columns),i32(grid.rows));
    for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){
      let n=vec2i(cell)+vec2i(x,y);if any(n<vec2i(0))||any(n>=cells){continue;}
      if !same_sample(n*vec2i(2,4)+vec2i(1,2)){return false;}
    }}
    return true;
  }
  // Braille kernels read a one-sample halo.
  let lo=max(origin-vec2i(1),vec2i(0));let hi=min(origin+vec2i(2,4)+vec2i(1),size);
  for(var y=lo.y;y<hi.y;y++){for(var x=lo.x;x<hi.x;x++){if !same_sample(vec2i(x,y)){return false;}}}
  return true;
}
