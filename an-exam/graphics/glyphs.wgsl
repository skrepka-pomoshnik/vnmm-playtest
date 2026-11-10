// Present the same Unicode/color cells used by native text and copying.
struct Cell { code:u32, foreground:u32, background:u32 }
struct Grid { canvas:vec4f, cell:vec4f, count:vec4f, background:vec4f, foreground:vec4f }
@group(0) @binding(0) var<storage,read> cells:array<Cell>;
@group(0) @binding(1) var atlas:texture_2d<f32>;
@group(0) @binding(2) var ink:sampler;
@group(0) @binding(3) var<uniform> grid:Grid;

@vertex fn vertex(@builtin(vertex_index) index:u32)->@builtin(position) vec4f {
    let p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));
    return vec4f(p[index],0,1);
}
fn color(value:u32,fallback:vec3f)->vec3f {
    if value==0xffffffffu {return fallback;}
    return vec3f(f32((value>>16u)&255u),f32((value>>8u)&255u),f32(value&255u))/255.0;
}
@fragment fn fragment(@builtin(position) position:vec4f)->@location(0) vec4f {
    let p=position.xy-grid.canvas.zw;
    let dimensions=vec2u(grid.count.xy);
    if any(p<vec2f(0))||any(p>=grid.cell.xy*grid.count.xy) {return vec4f(grid.background.rgb,1);}
    // GPU reciprocal division can round an exact line boundary just below it.
    let cell=min(vec2u(floor(p/grid.cell.xy+vec2f(0.000001))),dimensions-vec2u(1));
    let value=cells[cell.y*dimensions.x+cell.x];
    var glyph=value.code;
    if value.code>=0x2800u&&value.code<=0x28ffu {glyph=128u+value.code-0x2800u;}
    if value.code>=0x0400u&&value.code<=0x04ffu {glyph=384u+value.code-0x0400u;}
    if glyph>=640u {glyph=32u;}
    let local=p-vec2f(cell)*grid.cell.xy;
    let origin=vec2f(vec2u(glyph%32u,glyph/32u))*grid.cell.zw;
    let uv=(origin+vec2f(grid.count.z)+local)/vec2f(textureDimensions(atlas));
    let coverage=clamp((textureSampleLevel(atlas,ink,uv,0).a-0.5)*grid.count.w+0.5,0.0,1.0);
    return vec4f(mix(color(value.background,grid.background.rgb),color(value.foreground,grid.foreground.rgb),coverage),1);
}
