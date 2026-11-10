struct Frame {
    eye: vec4f, forward: vec4f, right: vec4f, up: vec4f,
    fog: vec4f, ambient: vec4f, size: vec4f, options: vec4f,
    // renderer.js DAMAGE_BOXES pairs (lo, hi); [0].w = reuse mode, [1].w = boxes.
    damage: array<vec4f,8>,
}
struct Object {
    center: vec4f, right: vec4f, up: vec4f, forward: vec4f,
    color: vec4f, tag: vec4f,
}
struct Node { lo: vec4f, hi: vec4f }
struct Light { position: vec4f, color: vec4f }
// coverage < 1 marks a sub-sample box seen through its pixel footprint.
struct Hit { distance: f32, object: u32, normal: vec3f, local: vec3f, coverage: f32 }
struct Primary { hit: Hit, veil: Hit }
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read> objects: array<Object>;
@group(0) @binding(2) var<storage, read> nodes: array<Node>;
@group(0) @binding(3) var<storage, read> lights: array<Light>;
@group(0) @binding(4) var atlas: texture_2d<f32>;
@group(0) @binding(5) var output: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(6) var<storage, read_write> geometry: array<vec2f>;
@group(0) @binding(7) var<storage, read_write> radiance: array<vec4f>;
@group(0) @binding(8) var atlas_filter: sampler;
const MISS: u32 = 0xffffffffu;

// Only authored character heads use this bounded field. Other objects retain
// the engine's analytic intersections and BVH. Pavel faces +X; the examiners
// face +Z in their local coordinates.
fn character_head(id:f32)->bool {
    return id==9400.0 || id==1000.0 || id==1020.0 || id==1040.0;
}
fn smooth_union(a:f32,b:f32,k:f32)->f32 {
    let h=clamp(0.5+0.5*(b-a)/k,0.0,1.0);
    return mix(b,a,h)-k*h*(1.0-h);
}
fn head_field(p:vec3f,size:vec3f,pavel:bool,detail:f32)->f32 {
    let n=p/size;
    let q=select(n,vec3f(n.z,n.y,n.x),pavel);
    let jaw=mix(0.78,1.0,smoothstep(-0.8,0.18,q.y));
    var d=length(vec3f(q.x/jaw,q.y,q.z))-0.91;
    // Cheeks merge into the skull instead of meeting at hard seams.
    let cheek=length((vec3f(abs(q.x),q.y,q.z)-vec3f(0.38,-0.20,0.65))/vec3f(0.35,0.30,0.22))-1.0;
    d=smooth_union(d,cheek*0.22,0.10);
    let nose=length((q-vec3f(0.0,-0.06,0.88))/vec3f(0.11,0.21,0.11))-1.0;
    d=smooth_union(d,nose*0.11,0.07);
    // Eye sockets are shallow depressions; the authored eyes remain separate.
    let socket=length((vec3f(abs(q.x),q.y,q.z)-vec3f(0.42,0.22,0.88))/vec3f(0.19,0.13,0.12))-1.0;
    d=max(d,-socket*0.12);
    let mouth=length((q-vec3f(0.0,-0.43,0.84))/vec3f(0.25,0.035,0.09))-1.0;
    d=max(d,-mouth*0.04);
    return mix(length(n)-1.0,d,detail)*min(size.x,min(size.y,size.z));
}

fn bounds_hit(o:vec3f, inverse:vec3f, parallel:vec3<bool>, lo:vec3f, hi:vec3f, far:f32)->bool {
    if any(parallel & ((o<lo)|(o>hi))) {return false;}
    let a=(lo-o)*inverse;let b=(hi-o)*inverse;
    let near=select(min(a,b),vec3f(-1e30),parallel);
    let end=select(max(a,b),vec3f(1e30),parallel);
    return max(0.0,max(near.x,max(near.y,near.z)))<=min(far,min(end.x,min(end.y,end.z)));
}

// Ray interval inside a box grown by cone*t on every axis: the box swept by
// a sample's footprint, whose half-width is cone*t at distance t.
fn cone_interval(o:vec3f,d:vec3f,size:vec3f,cone:f32)->vec2f {
    let c1=d-vec3f(cone);let c2=d+vec3f(cone);let r1=size-o;let r2=-size-o;
    let flat1=abs(c1)<vec3f(1e-8);let flat2=abs(c2)<vec3f(1e-8);
    if any((flat1&(r1<vec3f(0)))|(flat2&(r2>vec3f(0)))) {return vec2f(1,0);}
    let a=r1/select(c1,vec3f(1),flat1);let b=r2/select(c2,vec3f(1),flat2);
    let near=max(select(vec3f(-1e30),a,c1<vec3f(-1e-8)),select(vec3f(-1e30),b,c2>vec3f(1e-8)));
    let end=min(select(vec3f(1e30),a,c1>vec3f(1e-8)),select(vec3f(1e30),b,c2<vec3f(-1e-8)));
    return vec2f(max(near.x,max(near.y,near.z)),min(end.x,min(end.y,end.z)));
}
// Mirrors cpu.rs thin_profile: the box's two narrowest projected half-widths
// across the ray and the ray's offsets from its center along them. Across the
// ray, the half-width sum(size*|u|) is piecewise concave in the direction, so
// its minimum lies where one component vanishes: u = cross(d, axis). Offsets
// are constant along the ray because each u is perpendicular to it.
fn thin_profile(o:vec3f,d:vec3f,size:vec3f)->vec4f {
    // cross(d,axis) components, unnormalized: (0,dz,-dy), (-dz,0,dx), (dy,-dx,0).
    let a=abs(d);
    let length_u=sqrt(vec3f(d.y*d.y+d.z*d.z,d.x*d.x+d.z*d.z,d.x*d.x+d.y*d.y));
    let valid=length_u>vec3f(1e-4);
    let scale=vec3f(1)/select(vec3f(1),length_u,valid);
    let h=select(vec3f(1e30),vec3f(size.y*a.z+size.z*a.y,size.x*a.z+size.z*a.x,size.x*a.y+size.y*a.x)*scale,valid);
    let x=vec3f(o.y*d.z-o.z*d.y,o.z*d.x-o.x*d.z,o.x*d.y-o.y*d.x)*scale;
    // The two smallest half-widths, in order, with their offsets.
    if h.x<=h.y && h.x<=h.z {return select(vec4f(h.x,x.x,h.z,x.z),vec4f(h.x,x.x,h.y,x.y),h.y<=h.z);}
    if h.y<=h.z {return select(vec4f(h.y,x.y,h.z,x.z),vec4f(h.y,x.y,h.x,x.x),h.x<=h.z);}
    return select(vec4f(h.z,x.z,h.y,x.y),vec4f(h.z,x.z,h.x,x.x),h.x<=h.y);
}
// Mirrors footprint.rs detail_coverage: stem darkening for small parts. A
// box whose largest half-size is under DETAIL_FULL (clock hands, marks,
// handles) reads bolder than its true sub-sample area, as small salient
// detail does to the eye; long structural lines (grout, rails) stay
// area-true. The weight fades to zero at DETAIL_NONE.
const DETAIL_FULL:f32=0.2;const DETAIL_NONE:f32=0.5;
fn detail_coverage(coverage:f32,largest:f32)->f32 {
    let weight=clamp((DETAIL_NONE-largest)/(DETAIL_NONE-DETAIL_FULL),0.0,1.0);
    return 1.0-pow(1.0-coverage,1.0+2.0*weight);
}
// Box-filtered coverage of [-h,h] over a sample footprint [x-r,x+r].
fn footprint_coverage(x:f32,h:f32,r:f32)->f32 {
    return clamp((min(x+r,h)-max(x-r,-h))/(2.0*r),0.0,1.0);
}

fn intersect(index:u32, origin:vec3f, direction:vec3f, far:f32, any_hit:bool) -> Hit {
    let object=objects[index];
    var result=Hit(far,MISS,vec3f(0),vec3f(0),1.0);
    if object.tag.w>0.5 {return result;}
    let delta=origin-object.center.xyz;
    let o=vec3f(dot(delta,object.right.xyz),dot(delta,object.up.xyz),dot(delta,object.forward.xyz));
    let d=vec3f(dot(direction,object.right.xyz),dot(direction,object.up.xyz),dot(direction,object.forward.xyz));
    let size=vec3f(object.right.w,object.up.w,object.forward.w);
    // Fade into the detailed field as its projected size grows; distant
    // heads use the normal ellipsoid to protect small screens and performance.
    var detail=0.0;
    if frame.damage[2].w>0.5 && character_head(object.tag.z) && !any_hit {
        let projected=max(size.x,max(size.y,size.z))*frame.size.y/(max(length(delta),0.01)*max(frame.eye.w,0.01)*2.0);
        detail=smoothstep(20.0,32.0,projected);
    }
    let detailed=detail>0.0;
    var distance=far;
    // Shadow rays use the enclosing ellipsoid. This conservative silhouette
    // avoids repeating the face march for every light and nearby surface.
    if detailed && !any_hit {
        var near=-1e30; var end=1e30;
        for(var axis=0u;axis<3u;axis++) {
            if abs(d[axis])<1e-8 {
                if abs(o[axis])>size[axis] {return result;}
            } else {
                let a=(-size[axis]-o[axis])/d[axis];let b=(size[axis]-o[axis])/d[axis];
                near=max(near,min(a,b));end=min(end,max(a,b));
            }
        }
        if end<max(near,0.0001) {return result;}
        distance=max(near,0.0001);
        let epsilon=max(min(size.x,min(size.y,size.z))*0.003,0.0001);
        var found=false;
        for(var step=0u;step<40u;step++) {
            if distance>end || distance>=far {break;}
            let field=head_field(o+d*distance,size,object.tag.z==9400.0,detail);
            if field<epsilon {found=true;break;}
            distance+=max(field*0.8,epsilon*0.5);
        }
        if !found {return result;}
    } else if object.center.w>0.5 {
        let ro=o/size; let rd=d/size;
        let a=dot(rd,rd); let b=dot(ro,rd); let c=dot(ro,ro)-1.0;
        let h=b*b-a*c;
        if h<0.0 {return result;}
        let near=(-b-sqrt(h))/a;
        distance=select((-b+sqrt(h))/a,near,near>0.0001);
    } else {
        var near=-1e30; var end=1e30;
        for(var axis=0u;axis<3u;axis++) {
            if abs(d[axis])<1e-8 {
                if abs(o[axis])>size[axis] {return result;}
            } else {
                let a=(-size[axis]-o[axis])/d[axis];
                let b=(size[axis]-o[axis])/d[axis];
                near=max(near,min(a,b));end=min(end,max(a,b));
            }
        }
        if end<near {return result;}
        distance=select(end,near,near>0.0001);
    }
    if distance<=0.0001 || distance>=far {return result;}
    if any_hit {return Hit(distance,index,vec3f(0),vec3f(0),1.0);}
    let point=o+d*distance;
    var normal=vec3f(0);
    if detailed {
        let e=max(min(size.x,min(size.y,size.z))*0.003,0.0002);
        let pavel=object.tag.z==9400.0;
        normal=normalize(vec3f(
            head_field(point+vec3f(e,0,0),size,pavel,detail)-head_field(point-vec3f(e,0,0),size,pavel,detail),
            head_field(point+vec3f(0,e,0),size,pavel,detail)-head_field(point-vec3f(0,e,0),size,pavel,detail),
            head_field(point+vec3f(0,0,e),size,pavel,detail)-head_field(point-vec3f(0,0,e),size,pavel,detail)));
    } else if object.center.w>0.5 {
        normal=normalize(point/(size*size));
    } else {
        let ratio=abs(point)/size;
        if ratio.x>=ratio.y && ratio.x>=ratio.z {normal.x=sign(point.x);}
        else if ratio.y>=ratio.z {normal.y=sign(point.y);}
        else {normal.z=sign(point.z);}
        let bevel=min(min(size.x,min(size.y,size.z))*0.4,0.025);
        let edge=max(abs(point)-size+vec3f(bevel),vec3f(0))*sign(point);
        if dot(edge,edge)>1e-12 {normal=normalize(edge);}
    }
    result=Hit(distance,index,object.right.xyz*normal.x+object.up.xyz*normal.y+object.forward.xyz*normal.z,point,1.0);
    return result;
}

// Camera rays see a box narrower than their sample footprint as partial
// coverage instead of an all-or-nothing hit that crawls with the camera.
// Returns (distance, coverage): coverage 1 defers to the exact intersection,
// 0 is a miss. Mirrors footprint.rs thin_hit.
fn thin_coverage(index:u32, direction:vec3f, far:f32, cone:f32) -> vec2f {
    let object=objects[index];
    if object.tag.w>0.5 || object.center.w>0.5 {return vec2f(far,1.0);}
    let delta=frame.eye.xyz-object.center.xyz;
    let size=vec3f(object.right.w,object.up.w,object.forward.w);
    // A projected half-width is never below the smallest half-size, and no
    // point of the box is farther than |center| + |half diagonal|.
    if min(size.x,min(size.y,size.z))>=cone*min(far,length(delta)+length(size)) {return vec2f(far,1.0);}
    let o=vec3f(dot(delta,object.right.xyz),dot(delta,object.up.xyz),dot(delta,object.forward.xyz));
    let d=vec3f(dot(direction,object.right.xyz),dot(direction,object.up.xyz),dot(direction,object.forward.xyz));
    let thin=thin_profile(o,d,size);
    if thin.x>=cone*far {return vec2f(far,1.0);}
    let span=cone_interval(o,d,size,cone);
    let t=select(span.y,span.x,span.x>0.0001);
    if span.y<span.x || t<=0.0001 || t>=far {return vec2f(far,0.0);}
    if thin.x>=cone*t {return vec2f(far,1.0);}
    let coverage=footprint_coverage(thin.y,thin.x,cone*t)*footprint_coverage(thin.w,thin.z,cone*t);
    return vec2f(t,detail_coverage(coverage,max(size.x,max(size.y,size.z))));
}

// The veil's shading point, clamped onto the exact box that the footprint
// may have reached only through its growth.
fn veil_hit(index:u32, direction:vec3f, distance:f32, coverage:f32) -> Hit {
    let object=objects[index];
    let delta=frame.eye.xyz-object.center.xyz+direction*distance;
    let size=vec3f(object.right.w,object.up.w,object.forward.w);
    let point=clamp(vec3f(dot(delta,object.right.xyz),dot(delta,object.up.xyz),dot(delta,object.forward.xyz)),-size,size);
    var normal=vec3f(0);
    let ratio=abs(point)/size;
    if ratio.x>=ratio.y && ratio.x>=ratio.z {normal.x=sign(point.x);}
    else if ratio.y>=ratio.z {normal.y=sign(point.y);}
    else {normal.z=sign(point.z);}
    let bevel=min(min(size.x,min(size.y,size.z))*0.4,0.025);
    let edge=max(abs(point)-size+vec3f(bevel),vec3f(0))*sign(point);
    if dot(edge,edge)>1e-12 {normal=normalize(edge);}
    return Hit(distance,index,object.right.xyz*normal.x+object.up.xyz*normal.y+object.forward.xyz*normal.z,point,coverage);
}

// Shadow rays: any hit before far.
fn occluded(origin:vec3f, direction:vec3f, far:f32, skip:u32) -> bool {
    let parallel=abs(direction)<vec3f(1e-8);
    let inverse=vec3f(1)/select(direction,vec3f(1),parallel);
    var index=0u;
    loop {
        if index>=u32(frame.size.w) {break;}
        let node=nodes[index];
        if !bounds_hit(origin,inverse,parallel,node.lo.xyz,node.hi.xyz,far) {index=u32(node.hi.w);continue;}
        if node.lo.w>0.0 && u32(node.lo.w)-1u!=skip && intersect(u32(node.lo.w)-1u,origin,direction,far,true).object!=MISS {return true;}
        index++;
    }
    return false;
}

// Camera rays: the nearest opaque hit plus the nearest sub-sample box in front
// of it. Nodes are grown by the footprint so thin leaves are not culled.
fn trace_primary(direction:vec3f, far:f32, cone:f32) -> Primary {
    // Only distances and ids stay live across traversal (fewer registers);
    // the winners' normals and points are rebuilt once afterwards by the same
    // intersection, whose result does not depend on a larger far limit.
    var best_t=far;var best_object=MISS;var veil_t=far;var veil_object=MISS;var veil_coverage=1.0;
    let origin=frame.eye.xyz;
    let parallel=abs(direction)<vec3f(1e-8);
    let inverse=vec3f(1)/select(direction,vec3f(1),parallel);
    var index=0u;
    loop {
        if index>=u32(frame.size.w) {break;}
        let node=nodes[index];
        // Growing by the footprint at the current limit covers the cone there.
        let pad=vec3f(cone*best_t);
        if !bounds_hit(origin,inverse,parallel,node.lo.xyz-pad,node.hi.xyz+pad,best_t) {index=u32(node.hi.w);continue;}
        if node.lo.w>0.0 {
            let object=u32(node.lo.w)-1u;
            let thin=thin_coverage(object,direction,best_t,cone);
            if thin.y<1.0 {
                if thin.y>0.0&&thin.x<veil_t {veil_t=thin.x;veil_object=object;veil_coverage=thin.y;}
            } else {
                // The exam's detailed heads can sit inside their ellipsoid.
                // Their coarse shadow hit is too near to bound the later face
                // march, so find the actual face distance during traversal.
                let hit=intersect(object,origin,direction,best_t,!character_head(objects[object].tag.z));
                if hit.object!=MISS {best_t=hit.distance;best_object=object;}
            }
        }
        index++;
    }
    var primary=Primary(Hit(far,MISS,vec3f(0),vec3f(0),1.0),Hit(far,MISS,vec3f(0),vec3f(0),1.0));
    if best_object!=MISS {primary.hit=intersect(best_object,origin,direction,best_t*1.001+0.001,false);}
    if veil_object!=MISS&&veil_t<best_t {primary.veil=veil_hit(veil_object,direction,veil_t,veil_coverage);}
    return primary;
}

fn grain(point:vec3f) -> f32 {
    let p=vec3i(floor(point));
    var n=(u32(p.x)*1973u)^(u32(p.y)*9277u)^(u32(p.z)*26699u);
    n=(n^(n>>16u))*0x7feb352du; n=n^(n>>15u);
    return f32(n&65535u)/65535.0;
}

fn filtered_grain(p:vec3f,footprint:f32)->f32 {
    let detail=clamp(1.0-footprint*35.0,0.0,1.0);
    if detail==0.0 {return 0.5;}
    return 0.5+(grain(p*35.0)-0.5)*detail;
}

// Mirrors scene/atlas.rs: sRGB reads are linear; one hardware trilinear fetch
// over box mips, inset half a coarse texel so taps never leave the tile.
fn atlas_lod(footprint:f32,size:vec3f)->f32 {
    let dimensions=vec2f(textureDimensions(atlas));
    let rate=footprint*max(dimensions.x/frame.options.w/(2.0*size.x),dimensions.y/(2.0*size.z));
    return log2(max(rate,1e-8));
}
fn atlas_sample(art:u32,uv:vec2f,lod:f32)->vec3f {
    let level=clamp(lod,0.0,f32(textureNumLevels(atlas)-1u));
    let inset=0.5*frame.options.w/f32(textureDimensions(atlas,u32(ceil(level))).x);
    let u=(f32(art)+clamp(uv.x,inset,1.0-inset))/frame.options.w;
    return textureSampleLevel(atlas,atlas_filter,vec2f(u,clamp(uv.y,0.0,1.0)),level).rgb;
}

fn albedo(object:Object,p:vec3f,footprint:f32) -> vec3f {
    let size=vec3f(object.right.w,object.up.w,object.forward.w);
    let uv=vec2f(p.x/size.x,p.z/size.z)*0.5+0.5;
    switch u32(object.tag.x) {
        case 1u: {
            let v=(p.x+p.y*0.15)*17.0+sin(p.z*3.0)*0.25;
            // Rust's fract is signed; preserve that convention across backends.
            let rings=0.5+(abs(v-trunc(v))-0.5)*clamp(1.0-footprint*17.0,0.0,1.0);
            return object.color.rgb*(0.65+filtered_grain(p,footprint)*0.18+rings*0.3);
        }
        case 2u: {
            // cpu.rs top_face: the +Y face under the normal's ratio test.
            let ratio=abs(p)/size;
            if p.y>0.0 && ratio.y>ratio.x && ratio.y>=ratio.z {return atlas_sample(u32(object.tag.y),uv,atlas_lod(footprint,size));}
            return object.color.rgb*0.7;
        }
        case 3u: {
            let edge=min(min(uv.x,1.0-uv.x),min(uv.y,1.0-uv.y));
            let a=fract(abs(uv.x-0.5)*4.0+abs(uv.y-0.5)*4.0);
            let ink=select(0.55,1.9,(edge>=0.035&&edge<0.055)||a<0.12);
            return object.color.rgb*ink;
        }
        case 4u: {return object.color.rgb*(0.65+filtered_grain(p,footprint)*0.4);}
        case 5u: {return object.color.rgb*(0.65+filtered_grain(p,footprint)*0.5);}
        default: {return object.color.rgb;}
    }
}

// Mirrors cpu.rs casts_shadow: the shadow budget goes to the lights with the
// largest unshadowed intensity at the point; ties keep the lower index.
fn light_weight(index:u32,point:vec3f)->f32 {
    let light=lights[index];let delta=light.position.xyz-point;
    return light.color.w*dot(light.color.rgb,vec3f(0.299,0.587,0.114))/(dot(delta,delta)+light.position.w*light.position.w);
}
// Bit i: light i casts a visibility ray at point. Picking the strongest
// remaining light budget times equals ranking every light (O(budget*lights)).
fn shadow_set(point:vec3f)->u32 {
    let count=u32(frame.options.x);let budget=u32(frame.options.z);
    if budget>=count {return (1u<<count)-1u;}
    var chosen=0u;
    for(var pick=0u;pick<budget;pick++){
        var best=0u;var weight=-1.0;
        for(var index=0u;index<count;index++){
            if ((chosen>>index)&1u)!=0u {continue;}
            let w=light_weight(index,point);
            if w>weight {best=index;weight=w;}
        }
        chosen|=1u<<best;
    }
    return chosen;
}

// A restrained window-frame shadow, limited to the table and answer sheets.
// The broad smooth edge keeps the bands legible without reducing paper text
// contrast; world coordinates make the pattern follow the surface in camera.
fn window_shadow(point:vec3f,normal:vec3f)->f32 {
    if normal.y<0.92 || point.y<0.38 || point.y>0.84
        || abs(point.x)>3.0 || point.z< -3.25 || point.z>2.45 {
        return 0.0;
    }
    let drift=point.z+point.x*0.16+frame.up.w*0.075;
    let distance=abs(fract(drift/1.4+0.5)-0.5)*1.4;
    return 1.0-smoothstep(0.055,0.24,distance);
}

// Bit i set when light i reaches the point: the budgeted lights cast
// visibility rays, the rest are unshadowed. Lights behind the surface keep
// their bit; they add nothing there.
fn visibility(point:vec3f,normal:vec3f,skip:u32)->u32 {
    let shadows=shadow_set(point);
    var visible=0xffffffffu;
    for(var index=0u;index<u32(frame.options.x);index++) {
        if ((shadows>>index)&1u)==0u {continue;}
        let delta=lights[index].position.xyz-point;let distance=length(delta);
        let to_light=delta/max(distance,0.0001);
        if dot(normal,to_light)<=0.0 {continue;}
        if occluded(point+normal*0.002,to_light,max(distance-0.004,0.001),skip) {visible&=~(1u<<index);}
    }
    return visible;
}

// Shading without visibility rays, so camera samples can light a second,
// sub-sample surface without a second inlined traversal.
fn shade(direction:vec3f,hit:Hit,visible:u32) -> vec3f {
    let object=objects[hit.object];
    let point=frame.eye.xyz+direction*hit.distance;
    let footprint=hit.distance*(2.0*frame.eye.w/frame.size.y)/max(abs(dot(hit.normal,direction)),0.2);
    var color=albedo(object,hit.local,footprint);
    let head=character_head(object.tag.z);
    if head {
        let size=vec3f(object.right.w,object.up.w,object.forward.w);
        let q=hit.local/size;
        let side=select(q.x,q.z,object.tag.z==9400.0);
        let cheek=exp(-((abs(side)-0.43)*(abs(side)-0.43)*12.0+(q.y+0.2)*(q.y+0.2)*10.0));
        let beard=1.0-smoothstep(-0.70,-0.15,q.y);
        color=object.color.rgb*(0.97+0.06*filtered_grain(hit.local,footprint));
        color=mix(color,color*vec3f(1.13,0.94,0.91),cheek*0.27);
        color=mix(color,color*vec3f(0.80,0.84,0.84),beard*0.16);
    }
    var lighting=frame.ambient.rgb*(0.35+0.65*max(0.0,hit.normal.y));
    let reflected=reflect(direction,hit.normal);let sheen=select(0.015,0.08,object.tag.x==0.0);
    var highlights=vec3f(0);
    for(var index=0u;index<u32(frame.options.x);index++) {
        if ((visible>>index)&1u)==0u {continue;}
        let light=lights[index]; let delta=light.position.xyz-point;
        let square=dot(delta,delta);let distance=sqrt(square);
        let to_light=delta/max(distance,0.0001);
        let ndotl=dot(hit.normal,to_light);
        let diffuse=select(max(ndotl,0.0),max((ndotl+0.22)/1.22,0.0),head);
        if diffuse<=0.0 {continue;}
        let attenuation=light.color.w/(square+light.position.w*light.position.w);
        lighting+=light.color.rgb*(diffuse*attenuation);
        var specular=max(dot(reflected,to_light),0.0);
        specular*=specular;specular*=specular;specular*=specular;specular*=specular;
        highlights+=light.color.rgb*(specular*sheen*attenuation);
    }
    var surface=color*lighting+color*object.color.w+highlights;
    surface*=1.0-window_shadow(point,hit.normal)*0.18;
    if frame.options.y==object.tag.z {surface+=color*0.2;}
    let fog=1.0-exp(-frame.fog.w*hit.distance);
    return mix(surface,frame.fog.rgb,fog);
}

fn present_color(value:vec4f)->vec4f {
    // Sky historically bypasses exposure. Keep that policy in both paths.
    var color=value.rgb;
    if value.w>0.5 {color=vec3f(1.0)-exp(-color*frame.forward.w);}
    return vec4f(pow(clamp(color,vec3f(0),vec3f(1)),vec3f(1.0/2.2)),1.0);
}

fn changed_ray(origin:vec3f,direction:vec3f,far:f32,cone:f32)->bool {
    let parallel=abs(direction)<vec3f(1e-8);
    let inverse=vec3f(1)/select(direction,vec3f(1),parallel);
    for(var box=0u;box<u32(frame.damage[1].w);box++) {
        let lo=frame.damage[2u*box].xyz;let hi=frame.damage[2u*box+1u].xyz;
        // Cover shadow-origin bias and rounding of stored world-space bounds.
        // Camera rays also see boxes grown by their sample footprint.
        let pad=max(vec3f(0.004),max(abs(lo),abs(hi))*0.00001)+vec3f(cone*(far+0.004));
        if bounds_hit(origin,inverse,parallel,lo-pad,hi+pad,far+0.004) {return true;}
    }
    return false;
}

fn needs_trace(direction:vec3f,previous:vec2f)->bool {
    if changed_ray(frame.eye.xyz,direction,previous.x,frame.eye.w/frame.size.y) {return true;}
    if previous.y==0.0 {return false;}
    let point=frame.eye.xyz+direction*previous.x;
    let shadows=shadow_set(point);
    for(var index=0u;index<u32(frame.options.x);index++) {
        if ((shadows>>index)&1u)==0u {continue;}
        let delta=lights[index].position.xyz-point;
        let distance=length(delta);
        if changed_ray(point,delta/max(distance,0.0001),distance,0.0) {return true;}
    }
    return false;
}

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) invocation:vec3u) {
    let size=vec2u(frame.size.xy);
    if invocation.x>=size.x || invocation.y>=size.y {return;}
    let at=invocation.y*size.x+invocation.x;
    let reuse=frame.damage[0].w;
    if reuse>0.5 && frame.damage[1].w<0.5 {
        if reuse>1.5 {textureStore(output,vec2i(invocation.xy),present_color(radiance[at]));}
        return;
    }
    let pixel=vec2f(invocation.xy)+0.5;
    let uv=pixel/vec2f(size);
    let direction=normalize(frame.forward.xyz
        +frame.right.xyz*((uv.x*2.0-1.0)*frame.eye.w*frame.right.w)
        +frame.up.xyz*((1.0-uv.y*2.0)*frame.eye.w));
    if reuse>0.5 {
        // Veiled samples (w=2) shade a second surface: retrace them on any damage.
        if radiance[at].w<1.5 && !needs_trace(direction,geometry[at]) {
            if reuse>1.5 {textureStore(output,vec2i(invocation.xy),present_color(radiance[at]));}
            return;
        }
    }
    let primary=trace_primary(direction,frame.ambient.w,frame.eye.w/frame.size.y);
    let hit=primary.hit;
    var color=frame.fog.rgb;
    var id=0.0;var kind=0.0;
    if hit.object!=MISS {id=objects[hit.object].tag.z;kind=1.0;}
    // Geometry keeps the opaque surface; the veil blends by its coverage and
    // reuses that surface's light visibility, which a sub-sample feature
    // cannot resolve on its own. Over sky it is unshadowed, and the blend is
    // exposed as a hit (exposure applies to both colors).
    var visible=0xffffffffu;
    if hit.object!=MISS {visible=visibility(frame.eye.xyz+direction*hit.distance,hit.normal,select(MISS,hit.object,character_head(objects[hit.object].tag.z)));color=shade(direction,hit,visible);}
    if primary.veil.object!=MISS {color=mix(color,shade(direction,primary.veil,visible),primary.veil.coverage);kind=2.0;}
    let linear=vec4f(color,kind);
    radiance[at]=linear;
    textureStore(output,vec2i(invocation.xy),present_color(linear));
    geometry[at]=vec2f(hit.distance,id);
}
