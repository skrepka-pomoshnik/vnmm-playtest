struct Frame {
    eye: vec4f, forward: vec4f, right: vec4f, up: vec4f,
    fog: vec4f, ambient: vec4f, size: vec4f, options: vec4f,
    // DAMAGE_BOXES pairs (lo, hi). The first three w values carry mode, count and band motion.
    damage: array<vec4f,8>,
    band: array<vec4f,5>,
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
override HAS_FACE:bool=false;
override HAS_BAND:bool=false;
override HAS_FACE_LOD:bool=false;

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

// Bounded local-space face field; mirrors scene/face.rs.
fn face_union(a:f32,b:f32,k:f32)->f32 {
    let h=clamp(0.5+0.5*(b-a)/k,0.0,1.0);
    return b*(1.0-h)+a*h-k*h*(1.0-h);
}
fn face_proxy_size(size:vec3f,shape:f32)->vec3f {
    return size*select(vec3f(0.86,0.91,0.91),vec3f(0.91,0.91,0.86),shape==6.0);
}
fn face_field(p:vec3f,size:vec3f,shape:f32,detail:f32)->f32 {
    let n=p/size;let q=select(n,vec3f(n.z,n.y,n.x),shape==6.0);
    let jaw_base=select(select(select(0.69,0.90,shape==3.0),0.61,shape==4.0),0.82,shape==5.0);
    let nose_width=select(select(0.10,0.14,shape==3.0),0.08,shape==4.0);
    let jaw=jaw_base+(1.0-jaw_base)*smoothstep(-0.8,0.18,q.y);
    let skull=length(vec3f(q.x/jaw,q.y,q.z))-0.91;
    let cheek=length((vec3f(abs(q.x),q.y,q.z)-vec3f(0.38,-0.20,0.65))/vec3f(0.35,0.30,0.22))-1.0;
    let nose=length((q-vec3f(0.0,-0.06,0.88))/vec3f(nose_width,0.21,0.11))-1.0;
    let socket=length((vec3f(abs(q.x),q.y,q.z)-vec3f(0.42,0.22,0.88))/vec3f(0.19,0.13,0.12))-1.0;
    let mouth=length((q-vec3f(0.0,-0.43,0.84))/vec3f(0.25,0.035,0.09))-1.0;
    let d=face_union(face_union(skull,cheek*0.22,0.10),nose*0.11,0.07);
    let scale=min(size.x,min(size.y,size.z));
    let detailed=max(max(d,-socket*0.12),-mouth*0.04)*scale;
    if HAS_FACE_LOD && detail<1.0 {return (length(p/face_proxy_size(size,shape))-1.0)*scale*(1.0-detail)+detailed*detail;}
    return detailed;
}

fn intersect(index:u32, origin:vec3f, direction:vec3f, far:f32, any_hit:bool, shadow:bool) -> Hit {
    let object=objects[index];
    var result=Hit(far,MISS,vec3f(0),vec3f(0),1.0);
    if object.tag.w>0.5 {return result;}
    let delta=origin-object.center.xyz;
    let o=vec3f(dot(delta,object.right.xyz),dot(delta,object.up.xyz),dot(delta,object.forward.xyz));
    let d=vec3f(dot(direction,object.right.xyz),dot(direction,object.up.xyz),dot(direction,object.forward.xyz));
    let size=vec3f(object.right.w,object.up.w,object.forward.w);
    var detail=1.0;
    if HAS_FACE_LOD&&object.center.w>1.5 {
        let face_mode=u32(round(fract(frame.options.z)*8.0))&3u;
        if face_mode==2u||(face_mode==1u&&shadow) {detail=0.0;}
        else if face_mode==1u {
            let projected=max(size.x,max(size.y,size.z))/(2.0*(frame.eye.w/frame.size.y)*max(length(delta),0.01));
            detail=smoothstep(20.0,32.0,projected);
        }
    }
    var distance=far;
    if HAS_FACE && object.center.w>1.5 && detail>0.0 {
        var near=-1e30;var end=far;
        for(var axis=0u;axis<3u;axis++) {
            if abs(d[axis])<1e-8 {if abs(o[axis])>size[axis] {return result;}}
            else {let a=(-size[axis]-o[axis])/d[axis];let b=(size[axis]-o[axis])/d[axis];near=max(near,min(a,b));end=min(end,max(a,b));}
        }
        let epsilon=max(min(size.x,min(size.y,size.z))*0.003,0.0001);
        distance=max(near,0.0002);var found=false;
        for(var step=0u;step<64u;step++) {
            if distance>end||distance>=far {break;}
            let value=face_field(o+d*distance,size,object.center.w,detail);
            if abs(value)<epsilon {found=true;break;}
            distance+=max(abs(value)*0.8,epsilon*0.5);
        }
        if !found {return result;}
    } else if object.center.w>0.5 {
        var proxy=size;
        if object.center.w>1.5 {proxy=face_proxy_size(size,object.center.w);}
        let ro=o/proxy; let rd=d/proxy;
        let a=dot(rd,rd); let b=dot(ro,rd); let c=dot(ro,ro)-1.0;
        var h=b*b-a*c;
        if c>65536.0 {
            let closest=ro-rd*(b/a);
            h=a*(1.0-dot(closest,closest));
        }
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
    if HAS_FACE && object.center.w>1.5 && detail>0.0 {
        let e=max(min(size.x,min(size.y,size.z))*0.003,0.0002);
        normal=normalize(vec3f(
            face_field(point+vec3f(e,0,0),size,object.center.w,detail)-face_field(point-vec3f(e,0,0),size,object.center.w,detail),
            face_field(point+vec3f(0,e,0),size,object.center.w,detail)-face_field(point-vec3f(0,e,0),size,object.center.w,detail),
            face_field(point+vec3f(0,0,e),size,object.center.w,detail)-face_field(point-vec3f(0,0,e),size,object.center.w,detail)));
    } else if object.center.w>0.5 {
        var proxy=size;
        if object.center.w>1.5 {proxy=face_proxy_size(size,object.center.w);}
        normal=normalize(point/(proxy*proxy));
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
fn occluded(origin:vec3f, direction:vec3f, far:f32, ignore:u32) -> bool {
    let parallel=abs(direction)<vec3f(1e-8);
    let inverse=vec3f(1)/select(direction,vec3f(1),parallel);
    var index=0u;
    loop {
        if index>=u32(frame.size.w) {break;}
        let node=nodes[index];
        if !bounds_hit(origin,inverse,parallel,node.lo.xyz,node.hi.xyz,far) {index=u32(node.hi.w);continue;}
        if node.lo.w>0.0 && u32(node.lo.w)-1u!=ignore && intersect(u32(node.lo.w)-1u,origin,direction,far,true,true).object!=MISS {return true;}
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
                let hit=intersect(object,origin,direction,best_t,true,false);
                if hit.object!=MISS {best_t=hit.distance;best_object=object;}
            }
        }
        index++;
    }
    var primary=Primary(Hit(far,MISS,vec3f(0),vec3f(0),1.0),Hit(far,MISS,vec3f(0),vec3f(0),1.0));
    if best_object!=MISS {primary.hit=intersect(best_object,origin,direction,best_t*1.001+0.001,false,false);}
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

// Mirrors cpu.rs stone_grain. Integrate across the face's tangent axes
// and keep the normal axis on the same stone surface.
fn stone_grain(p:vec3f,size:vec3f,footprint:f32,ray:vec3f)->f32 {
    let span=footprint*35.0;
    if span>=2.0 {return 0.5;}
    let ratio=abs(p)/size;
    var a=vec3f(1,0,0);var b=vec3f(0,0,1);
    if ratio.x>=max(ratio.y,ratio.z) {a=vec3f(0,1,0);}
    else if ratio.z>ratio.y {b=vec3f(0,1,0);}
    let q=p*35.0-0.5*(a+b);
    let base=floor(q);let f=fract(q);
    // Narrow the filter across the projected ray, retaining at least
    // 30% of the long-axis width. The distance fade still uses span.
    let crossing=vec2f(dot(ray,b),dot(ray,a));
    let widths=clamp(span*(1.0-0.7*crossing*crossing),vec2f(0.001),vec2f(1.0));
    let x=clamp((dot(a,f)-0.5)/widths.x+0.5,0.0,1.0);
    let y=clamp((dot(b,f)-0.5)/widths.y+0.5,0.0,1.0);
    let lo=mix(grain(base),grain(base+a),x);
    let hi=mix(grain(base+b),grain(base+a+b),x);
    return 0.5+(mix(lo,hi,y)-0.5)*(1.0-0.5*span);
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

fn albedo(object:Object,p:vec3f,footprint:f32,direction:vec3f) -> vec3f {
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
        case 4u: {
            var value=0.5;
            if object.center.w==0.0 {
                let ray=vec3f(dot(direction,object.right.xyz),dot(direction,object.up.xyz),dot(direction,object.forward.xyz));
                value=stone_grain(p,size,footprint,ray);
            }
            else {value=filtered_grain(p,footprint);}
            return object.color.rgb*(0.65+value*0.4);
        }
        case 5u: {return object.color.rgb*(0.65+filtered_grain(p,footprint)*0.5);}
        case 6u: {
            let q=p/size;
            let side=select(q.x,q.z,object.center.w==6.0);
            let cheek=exp(-((abs(side)-0.43)*(abs(side)-0.43)*12.0+(q.y+0.2)*(q.y+0.2)*10.0));
            let beard=1.0-smoothstep(-0.70,-0.15,q.y);
            var color=object.color.rgb*(0.97+0.06*filtered_grain(p,footprint));
            color=mix(color,color*vec3f(1.13,0.94,0.91),cheek*0.27);
            return mix(color,color*vec3f(0.80,0.84,0.84),beard*0.16);
        }
        default: {return object.color.rgb;}
    }
}

// Mirrors cpu.rs shadow_set: the shadow budget goes to the lights with the
// largest unshadowed intensity at the point; ties keep the lower index.
fn light_weight(index:u32,point:vec3f)->f32 {
    let light=lights[index];let delta=light.position.xyz-point;
    let weight=light.color.w*dot(light.color.rgb,vec3f(0.299,0.587,0.114))/(dot(delta,delta)+light.position.w*light.position.w);
    return select(-1.0,weight,weight>=0.0);
}

fn shadow_weights(point:vec3f,start:u32,count:u32)->vec4f {
    var result=vec4f(-1.0);
    if start<count {result.x=light_weight(start,point);}
    if start+1u<count {result.y=light_weight(start+1u,point);}
    if start+2u<count {result.z=light_weight(start+2u,point);}
    if start+3u<count {result.w=light_weight(start+3u,point);}
    return result;
}

fn shadow_bits(weights:vec4f,best:f32,bits:vec4u)->u32 {
    let tied=select(vec4u(0),bits,weights==vec4f(best));
    return tied.x|tied.y|tied.z|tied.w;
}

// Evaluate each weight once. Vector maxima pick the strongest remaining
// light and the least significant tied bit preserves authored light order.
fn shadow_set(point:vec3f)->u32 {
    let count=u32(frame.options.x);let budget=u32(frame.options.z);
    if budget>=count {return (1u<<count)-1u;}
    if budget==0u {return 0u;}
    var a=shadow_weights(point,0u,count);
    var b=shadow_weights(point,4u,count);
    var c=shadow_weights(point,8u,count);
    var d=shadow_weights(point,12u,count);
    let bits=vec4u(1u,2u,4u,8u);
    let masked=vec4f(-1.0);
    var chosen=0u;
    for(var pick=0u;pick<budget;pick++){
        let maxima=max(max(a,b),max(c,d));
        let best=max(max(maxima.x,maxima.y),max(maxima.z,maxima.w));
        if best<0.0 {return chosen|1u;}
        let tied=shadow_bits(a,best,bits)|shadow_bits(b,best,bits<<vec4u(4))|
            shadow_bits(c,best,bits<<vec4u(8))|shadow_bits(d,best,bits<<vec4u(12));
        let winner=tied & (0u-tied);
        chosen|=winner;
        a=select(a,masked,(bits & vec4u(winner))!=vec4u(0));
        b=select(b,masked,(bits & vec4u(winner>>4u))!=vec4u(0));
        c=select(c,masked,(bits & vec4u(winner>>8u))!=vec4u(0));
        d=select(d,masked,(bits & vec4u(winner>>12u))!=vec4u(0));
    }
    return chosen;
}

// Bit i set when light i reaches the point: the budgeted lights cast
// visibility rays, the rest are unshadowed. Lights behind the surface keep
// their bit; they add nothing there.
fn visibility(point:vec3f,normal:vec3f,ignore:u32)->u32 {
    let shadows=shadow_set(point);
    var visible=0xffffffffu;
    for(var index=0u;index<u32(frame.options.x);index++) {
        if ((shadows>>index)&1u)==0u {continue;}
        let delta=lights[index].position.xyz-point;let distance=length(delta);
        let to_light=delta/max(distance,0.0001);
        if dot(normal,to_light)<=0.0 {continue;}
        if occluded(point+normal*0.002,to_light,max(distance-0.004,0.001),ignore) {visible&=~(1u<<index);}
    }
    return visible;
}

// Shading without visibility rays, so camera samples can light a second,
// sub-sample surface without a second inlined traversal.
fn shade(direction:vec3f,hit:Hit,visible:u32) -> vec3f {
    let object=objects[hit.object];
    let point=frame.eye.xyz+direction*hit.distance;
    let footprint=hit.distance*(2.0*frame.eye.w/frame.size.y)/max(abs(dot(hit.normal,direction)),0.2);
    let color=albedo(object,hit.local,footprint,direction);
    var lighting=frame.ambient.rgb*(0.35+0.65*max(0.0,hit.normal.y));
    let reflected=reflect(direction,hit.normal);let sheen=select(0.015,0.08,object.tag.x==0.0);
    var highlights=vec3f(0);
    for(var index=0u;index<u32(frame.options.x);index++) {
        if ((visible>>index)&1u)==0u {continue;}
        let light=lights[index]; let delta=light.position.xyz-point;
        let square=dot(delta,delta);let distance=sqrt(square);
        let to_light=delta/max(distance,0.0001);
        let ndotl=dot(hit.normal,to_light);
        let diffuse=select(max(ndotl,0.0),max((ndotl+0.22)/1.22,0.0),HAS_FACE&&object.center.w>1.5);
        if diffuse<=0.0 {continue;}
        let flicker=select(1.0,1.0+0.025*sin(frame.up.w*1.7)*(1.0-f32(index)/max(frame.options.x,1.0)),(u32(round(fract(frame.options.z)*8.0))&4u)==0u);
        let attenuation=light.color.w*flicker/(square+light.position.w*light.position.w);
        lighting+=light.color.rgb*(diffuse*attenuation);
        var specular=max(dot(reflected,to_light),0.0);
        specular*=specular;specular*=specular;specular*=specular;specular*=specular;
        highlights+=light.color.rgb*(specular*sheen*attenuation);
    }
    var surface=color*lighting+color*object.color.w+highlights;
    if HAS_BAND {
        let lo=frame.band[0];let hi=frame.band[1];let axis=frame.band[2];let normal=frame.band[3];let params=frame.band[4];
        if all(point>=lo.xyz)&&all(point<=hi.xyz)&&dot(hit.normal,normal.xyz)>=hi.w {
            let projected=dot(point,axis.xyz)+params.x+frame.up.w*normal.w;
            let distance=abs(fract(projected/axis.w+0.5)-0.5)*axis.w;
            surface*=1.0-lo.w*(1.0-smoothstep(params.y,params.z,distance));
        }
    }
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

fn moving_band_hits(direction:vec3f,previous:vec2f)->bool {
    if previous.y==0.0 {return false;}
    let point=frame.eye.xyz+direction*previous.x;
    // Cover rounding when reconstructing the hit from its retained distance.
    let pad=vec3f(0.004)+abs(point)*0.00001;
    return all(point>=frame.band[0].xyz-pad)&&all(point<=frame.band[1].xyz+pad);
}

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) invocation:vec3u) {
    let size=vec2u(frame.size.xy);
    if invocation.x>=size.x || invocation.y>=size.y {return;}
    let at=invocation.y*size.x+invocation.x;
    let reuse=frame.damage[0].w;
    let moving_band=HAS_BAND&&frame.damage[2].w>0.5;
    let edited=frame.damage[1].w>0.5;
    if reuse>0.5 && !edited && !moving_band {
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
        let previous=geometry[at];
        if radiance[at].w<1.5 &&
           !(moving_band&&moving_band_hits(direction,previous)) &&
           !(edited&&needs_trace(direction,previous)) {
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
    if hit.object!=MISS {visible=visibility(frame.eye.xyz+direction*hit.distance,hit.normal,select(MISS,hit.object,HAS_FACE&&objects[hit.object].center.w>1.5));color=shade(direction,hit,visible);}
    if primary.veil.object!=MISS {color=mix(color,shade(direction,primary.veil,visible),primary.veil.coverage);kind=2.0;}
    let linear=vec4f(color,kind);
    radiance[at]=linear;
    textureStore(output,vec2i(invocation.xy),present_color(linear));
    geometry[at]=vec2f(hit.distance,id);
}
