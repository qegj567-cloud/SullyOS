import * as T from 'three';

export function makeGift() {
  const root = new T.Group()
  root.name = 'ChristmasPresent'
  const xyz:number[] = [], colors:number[] = [], idx:number[] = []
  const pine = 0x10463c, jade = 0x185748, dark = 0x092f2a
  const red = 0xbc243d, rose = 0xea5260, wine = 0x78152a
  const gold = 0xf2be64, glint = 0xffe4a1
  const color = new T.Color()
  function v(x:number,y:number,z:number,c:number) {
    xyz.push(x,y,z)
    colors.push(...color.set(c).toArray())
    return xyz.length/3-1
  }
  function join(a:number[],b:number[],wrap=false,flip=false) {
    for(let i=0;i<a.length-(wrap?0:1);i++){
      const j=(i+1)%a.length
      if(flip) idx.push(a[i],b[i],a[j],a[j],b[i],b[j])
      else idx.push(a[i],a[j],b[i],a[j],b[j],b[i])
    }
  }
  // Machined paperboard corners with a shallow bevel on both rims.
  function box(x:number,z:number,y0:number,y1:number,bevel:number,c:number,edge:number,closed=true){
    const ring = (h:number,b:number,tint:number)=>{
      const w=x-b,d=z-b,r=Math.min(.018,.026-b)
      return [[w-r,d],[w,d-r],[w,-d+r],[w-r,-d],[-w+r,-d],[-w,-d+r],[-w,d-r],[-w+r,d]]
        .map(([a,k])=>v(a,h,k,tint))
    }
    const lo=ring(y0,bevel,edge),hi=ring(y1,bevel,edge)
    const b0=ring(y0+bevel,0,c),b1=ring(y1-bevel,0,c)
    join(lo,b0,true);join(b0,b1,true);join(b1,hi,true)
    if(closed) for(let i=2;i<lo.length;i++)idx.push(lo[0],lo[i],lo[i-1],hi[0],hi[i-1],hi[i])
  }
  box(.38,.30,-.293,.176,.012,pine,dark)
  box(.3945,.315,.149,.295,.011,jade,0x2b6957)
  box(.381,.301,-.258,-.246,.002,gold,glint,false)
  box(.3955,.3155,.178,.196,.002,gold,glint,false)
  // Each sash wraps right around the box. Narrow selvedges catch the light.
  function wrap(width:number,depth:number,top:number,side:boolean) {
    let prev
    const outer=depth+.003,cap=depth+(side ? .0175 : .019)
    const bottom=side ? -.294 : -.295
    const path=[[-.067,bottom], [outer-.012,bottom], [outer,-.283],
      [outer,.134],[cap,.150],[cap,.282],[cap-.013,top],[0,top],
      [-cap+.013,top],[-cap,.282],[-cap,.150],[-outer,.134],
      [-outer,-.283],[-outer+.012,bottom],[-.067,bottom]]
    for(const [d,y] of path){
      const row=[-1,-.925,-.85,0,.85,.925,1].map((k,j)=>{
        const c=[wine,gold,red,0xd63647,red,gold,wine][j]
        return side?v(d,y,-width*k,c):v(width*k,y,d,c)
      })
      if(prev)join(prev,row)
      prev=row
    }
  }
  wrap(.075,.30,.300,false)
  wrap(.07,.38,.298,true)
  // Curved satin loops, pinched at the centre and rolled under toward the knot.
  for(const s of [-1,1]){
    const frames=[
      [.013,.378,.040,.003],[.076,.408,.061,.012],
      [.150,.426,.086,.015],[.216,.431,.096,.012],
      [.257,.421,.098,.006],[.268,.395,.095,0],
      [.247,.363,.087,-.004],[.199,.339,.078,-.008],
      [.135,.334,.069,-.010],[.074,.343,.054,-.012],[.012,.355,.038,-.004]]
    let prev
    for(const [i,[x,y,w,lift]] of frames.entries()){
      const row=[-1,-.91,-.83,-.44,0,.50,.83,.91,1].map((t,j)=>{
        const q=(i<3||i>7) ? .010 : .004
        const top=y-t*(i<6 ? .058 : .012)+lift*(1-t*t)+Math.sin(t*5)*q
        const c=[wine,gold,red,i<5?rose:red,i<6?red:wine,red,red,gold,wine][j]
        return v(s*(x+.016*t),top,t*w+s*x*.06,c)
      })
      if(prev)join(prev,row,false,s<0)
      prev=row
    }
    // Two folded swallowtail ends resting on the lid.
    let last
    for(const [i,[x,y,z,w]] of [[.030,.36,.011,.035],[.091,.336,.116,.06],[.141,.319,.191,.067],[.182,.312,.247,.072]].entries()){
      const row=[-1,-.90,-.82,0,.82,.90,1].map((t,j)=>{
        const point=i===3 ? .051*(1-Math.abs(t)):0
        return v(s*(x+t*w-point*.63),y+.012*(1-t*t),z-t*w*.59-point,[wine,gold,red,0xd03343,red,gold,wine][j])
      })
      if(last)join(last,row,false,s>0)
      last=row
    }
  }
  // Gathered central ribbon.
  let last
  for(const [x,r,c] of [[-.06,.049,wine],[-.052,.065,red],[-.03,.069,0xd7384c],[0,.066,red],[.037,.068,0xd7384c],[.053,.064,red],[.060,.047,wine]]){
    const row=Array.from({length:12},(_,i)=>{
      const a=i*Math.PI/6
      return v(x,.375+r*Math.cos(a),r*1.12*Math.sin(a),c)
    })
    if(last)join(last,row,true)
    last=row
  }
  function gem(x:number,y:number,z:number,w:number,h:number,d:number,c:number,n=8,ratio=1){
    const a=v(x,y,z+d,c),b=v(x,y,z-d,c)
    const loop=Array.from({length:n},(_,i)=>{
      const t=i*Math.PI*2/n, k=i%2?ratio:1
      return v(x+w*Math.sin(t)*k,y+h*Math.cos(t)*k,z,c)
    })
    loop.forEach((u,i)=>{const t=loop[(i+1)%n];idx.push(a,t,u,b,u,t)})
  }
  function line(points:[number,number,number][],r:number,c:number){
    let last
    for(const [i,p] of points.entries()){
      const a=new T.Vector3(...points[Math.min(i+1,points.length-1)])
        .sub(new T.Vector3(...points[Math.max(i-1,0)])).normalize()
      const u=new T.Vector3(1,0,0).cross(a).normalize(),w=a.clone().cross(u)
      const row=Array.from({length:5},(_,k)=>{
        const t=k*Math.PI*2/5
        const q=new T.Vector3(...p).addScaledVector(u,r*Math.cos(t)).addScaledVector(w,r*Math.sin(t))
        return v(q.x,q.y,q.z,c)
      })
      if(last)join(last,row,true)
      last=row
    }
  }
  // Holly on the clasp, a fine cord and a dimensional five-point gift tag.
  line([[.012,.374,.05],[.061,.337,.178],[.106,.306,.275],[.128,.293,.321],[.162,.216,.334],[.185,.136,.330],[.202,.078,.324]],.0055,gold)
  for(const [x,y,angle,size] of [[.149,.232,.70,.093],[.156,.22,-.36,.112],[.147,.219,-1.24,.084]]){
    const p=(u:number,t:number,d:number,c:number)=>v(x+size*(u*Math.cos(angle)-t*Math.sin(angle)),y+size*(t*Math.cos(angle)+u*Math.sin(angle)),.33+d,c)
    const mid=p(.42,0,.023,0x76a959)
    const leaf=[[0,0],[.10,-.34],[.32,-.21],[.55,-.37],[.69,-.18],[1,0],[.68,.19],[.57,.35],[.34,.23],[.12,.33]].map(([u,t])=>p(u,t,0,t>0?0x398053:0x1e6546))
    leaf.forEach((v,i)=>idx.push(mid,v,leaf[(i+1)%leaf.length]))
  }
  for(const [x,y,c] of [[.138,.246,red],[.174,.216,0xdc3240],[.123,.210,0xc32735]]){
    gem(x,y,.358,.028,.028,.023,c)
    gem(x-.007,y+.008,.377,.007,.007,.003,0xff9a7e,5)
  }
  gem(.202,.078,.326,.017,.021,.012,glint)
  gem(.203,.003,.333,.084,.088,.029,gold,10,.49)
  gem(.203,.006,.360,.020,.021,.011,glint)
  // Tiny foil stars on the wrapping paper.
  for(const [x,y,r] of [[-.219,-.018,.039],[-.267,-.115,.018],[-.153,.059,.012],[.280,-.142,.018],[.140,-.186,.023]]){
    gem(x,y,.301,r*.76,r,.005,glint,8,.33)
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setIndex(idx)
  geometry.computeVertexNormals()
  const material=new T.MeshStandardMaterial({color:0xffffff,vertexColors:true,side:T.DoubleSide,roughness:.72,metalness:0})
  const mesh=new T.Mesh(geometry,material)
  mesh.name='Pine, ribbon and holly'
  root.add(mesh)
  return root
}
