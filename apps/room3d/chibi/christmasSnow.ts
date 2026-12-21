import * as T from 'three';

export function makeSnow() {
  const { PI, sin, cos, min, max } = Math, tau = 2 * PI
  const clamp = (x:number) => max(0, min(1, x))
  const ease = (a:number,b:number,t:number) => { const v=clamp((t-a)/(b-a)); return v*v*(3-2*v) }
  const group = new T.Group()
  group.name = 'PalmSnow'
  const geometry = new T.BufferGeometry()
  const material = new T.MeshBasicMaterial({ vertexColors:true, side:T.DoubleSide, toneMapped:false })
  const mesh = new T.Mesh(geometry,material)
  mesh.frustumCulled = false
  group.add(mesh)

  const source:number[]=[], colors:number[]=[], triangles:number[]=[]
  const tint = (hex:number) => new T.Color(hex)
  const white=tint(0xffffff), frost=tint(0xe5fbff), ice=tint(0x8cd8fa), edge=tint(0x69acd9)
  const gold=tint(0xffc357), sun=tint(0xfff2a4), amber=tint(0xe79024)
  function vertex(x:number,y:number,z:number,color:T.Color) {
    colors.push(color.r,color.g,color.b)
    return source.push(x,y,z)/3-1
  }
  function shape(draw:()=>void) {
    const start=source.length
    draw()
    return {start,end:source.length}
  }
  // A point on both sides of a fluted perimeter gives each flake a real edge profile.
  function jewel(n:number,rx:number,ry:number,inner:number,depth:number,angle:number,core:T.Color,rim:T.Color,shade:T.Color,z=0) {
    const a=vertex(0,0,z+depth,core), b=vertex(0,0,z-depth,shade), base=b+1
    for(let j=0;j<n*2;j++){
      const r=j%2?inner:1, q=PI*j/n+angle
      vertex(rx*r*cos(q),ry*r*sin(q),z,j%2?shade:rim)
      const m=base+j,k=base+(j+1)%(n*2)
      triangles.push(a,m,k,b,k,m)
    }
  }
  // The arm is modelled along +X, with two pairs of side branches and a bevel.
  function arm(theta:number) {
    const xy=[[.018,-.014],[.044,-.014],[.068,-.045],[.081,-.036],[.066,-.012],
      [.093,-.012],[.122,-.045],[.135,-.034],[.115,-.011],[.15,-.012],[.171,0]]
    const ring=xy.concat(xy.slice(0,-1).reverse().map(([x,y])=>[x,-y]))
    const a=cos(theta),b=sin(theta)
    function point(x:number,y:number,z:number,c:T.Color){return vertex(x*a-y*b,x*b+y*a,z,c)}
    const offsets=ring.map(([x,y],i)=>{
      const cx=x>.145?.148:x>.086?.102:x>.045?.058:.03
      const t=point(x,y,0,i<10?edge:ice)
      point(x*.83+cx*.17,y*.69,.008,white)
      point(x*.83+cx*.17,y*.69,-.008,frost)
      return t
    })
    for(let i=0;i<ring.length;i++){
      const j=(i+1)%ring.length, u=offsets[i], v=offsets[j]
      triangles.push(u,v,v+1,u,v+1,u+1,u,v+2,v,u,u+2,v+2)
    }
    // The forks are concave, so a fan across the stem would bridge the open V cuts.
    const faces=T.ShapeUtils.triangulateShape(ring.map(([u,v])=>new T.Vector2(u,v)),[])
    for(const [i,j,k] of faces){
      const a=offsets[i],b=offsets[j],c=offsets[k]
      triangles.push(a+1,b+1,c+1,a+2,c+2,b+2)
    }
  }
  const crystal=shape(()=>{
    for(let i=0;i<6;i++)arm(i*PI/3)
    jewel(6,.06,.06,.56,.018,PI/6,white,frost,ice)
    jewel(5,.05,.05,.47,.018,PI/2,sun,gold,amber,.025)
  })
  const scatter=Array.from({length:13},(_,i)=>shape(()=>{
    if(i<8)jewel(4,.66,1,.3,.3,0,sun,gold,amber)
    else jewel(2,1,1,.84,.76,0,white,sun,gold)
  }))
  const drift=Array.from({length:25},(_,i)=>shape(()=>{
    if(i%4===0)jewel(6,1,1,.27,.19,PI/6,white,frost,ice)
    else jewel(2,1,1,.93,.78,0,white,frost,ice)
  }))
  const p=new T.Float32BufferAttribute(new Float32Array(source.length),3)
  p.setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position',p)
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setIndex(triangles)
  function place(part:typeof crystal,x:number,y:number,z:number,r:number,spin:number,tilt=0){
    const a=r*cos(spin), b=r*sin(spin), c=cos(tilt),d=sin(tilt)
    for(let i=part.start;i<part.end;i+=3){
      const u=source[i],v=source[i+1]*c-source[i+2]*d
      p.array[i]=x+a*u-b*v
      p.array[i+1]=y+b*u+a*v
      p.array[i+2]=z+r*(source[i+1]*d+source[i+2]*c)
    }
  }
  const origin = new T.Vector3()
  let previous=-1
  function update(t:number,palm:T.Vector3,scale=1){
    t=clamp(t)
    const h=5.62+3.46*(scale-1), floor=-.24
    const catchY=palm.y+.18*scale
    // Hold the release point as the hand lowers. Reset it on loop or timeline seek.
    if(t<=.69||previous<.666||t<previous||t-previous>.09)origin.set(palm.x,catchY,palm.z)
    previous=t
    mesh.visible=t>0 && t<1
    if(!mesh.visible)return
    const f=clamp((t-.12)/.4), remaining=(1-f)*(1-f)
    const sway=.22*sin(f*tau+.85)*sin(PI*f)**2
    const x=palm.x+(.97*scale-palm.x)*remaining+sway
    const y=catchY+(h-.32-catchY)*(1-f**1.35)*(1-.72*f)
    const z=palm.z+(.72-palm.z)*remaining+.09*sin(PI*f)**2
    const amount=ease(.12,.185,t)*(1-ease(.69,.777,t))*(1+.08*sin(PI*ease(.52,.59,t)))
    place(crystal,x,y,z,amount*scale,PI/2-.56+2.35*t)
    const burst=clamp((t-.69)/.19), travel=1-(1-burst)**2
    scatter.forEach((part,i)=>{
      const a=i*2.399+.29, d=(.255+.21*((i*7)%13)/13)*scale*travel
      const r=scale*(i<8?.068:.027)*ease(.0,.175,burst)*(1-ease(.46+.1*sin(i),1,burst))
      place(part,origin.x+d*cos(a),origin.y+.27*scale*burst+d*.69*sin(a),
        origin.z+.032+d*.4*cos(a*1.43),r,a+travel*1.2,.36*sin(a+burst*PI))
    })
    const snowfall=ease(.0,.12,t)*(1-ease(.84,1,t))
    drift.forEach((part,i)=>{
      const q=(i*.618034+.194+t*(.48+.39*(i%7)/6))%1
      const r=(i%4===0?.063:.016+.012*(i%3)/2)*snowfall*ease(0,.09,q)*(1-ease(.86,1,q))
      const x=((i*11%25)-12)*.156+.147*sin(6*t+i*5.28)+.074*cos(10*t+i)
      const y=floor+h*(1-q)
      const z=Math.abs((i*11%25)-12)>9?.49+.16*cos(5*t+i):-1.47-.29*cos(i*1.8)
      place(part,x,y,z,r,i+3.1*t*(i%2?1:-1),.92*sin(i+t*4.4))
    })
    p.needsUpdate=true
  }
  mesh.visible=false
  return {group,update}
}
