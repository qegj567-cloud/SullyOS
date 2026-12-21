import * as T from 'three'
import type { ChibiVisitor } from './visitor'
import type { SelectedClip } from './selectedMotions'
import { bodyHeightY } from './bodyHeight'
import { christmasMotions } from './christmasMotions'
import { makeGift } from './christmasGift'
import { makeSnow } from './christmasSnow'

const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z), quat=()=>new T.Quaternion()
const ease=(a:number,b:number,t:number)=>T.MathUtils.smootherstep(t,a,b)
const seq=(t:number,a:number,b:number,c:number,d:number)=>ease(a,b,t)*(1-ease(c,d,t))

// Stationary root track for the room's path, facing and clearance checks.
export function christmasClip(id:string):SelectedClip {
 const {duration}=christmasMotions.find(m=>m.id===id)!
 return {version:1,id,duration,actors:[{duration,times:[0,duration],positions:[0,0,0,0,0,0],tracks:{},points:{},hipHeight:0}]}
}

// Only the active dress instance can move. Never deform the wardrobe's source mesh.
function skirtPanel(mesh:T.Mesh,h:number,bridal:boolean) {
 const base=mesh.geometry,g=base.clone(),p=g.attributes.position
 const edits:number[][]=[]
 const low=bodyHeightY(1.64,h),high=bodyHeightY(2.455,h)
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
  const pick=ease(.35,.80,Math.abs(x))*(1-ease(low,high,y))
  if(pick<=0)continue
  const fan=(bridal?.235:.136)*pick
  const dy=(bridal?.259:.153)*pick*(1-.45*ease(.34,1,Math.abs(z)))
  edits.push([i,x,y,z,Math.sign(x)*fan,dy,pick*z*.09])
 }
 mesh.geometry=g
 return {
  lift(k:number){
   for(const [i,x,y,z,dx,dy,dz] of edits)p.setXYZ(i,x+k*dx,y+k*dy,z+k*dz)
   p.needsUpdate=true
  },
  dispose(){if(mesh.geometry===g)mesh.geometry=base;g.dispose()}
 }
}

export function createChristmasPose(visitor:ChibiVisitor,id:string) {
 const entry=christmasMotions.find(m=>m.id===id)
 if(!entry||!visitor.rig?.mesh.parent)throw Error('圣诞动作需要修长体型')
 const {duration}=entry
 const rig=visitor.rig,space=rig.mesh.parent!,B=rig.bones,h=rig.bodyHeight
 const H=(y:number)=>bodyHeightY(y,h)
 const baseHip=B.hips.position.clone()
 const gift=id==='christmas-gift'?makeGift():undefined
 const snow=id==='christmas-snow'?makeSnow():undefined
 const prop=gift??snow?.group
 if(prop)space.add(prop)
 const garments=space.children.filter((m):m is T.Mesh=>m instanceof T.Mesh&&!!m.userData.garmentId)
 const bridal=garments.some(m=>m.userData.garmentId==='noel-bridal-skirt')
 const panels=id==='christmas-curtsy'?garments.filter(m=>/skirt|cranberry/.test(m.userData.garmentId)
  ||bridal&&m.userData.garmentId==='noel-bridal-roses').map(m=>skirtPanel(m,h,bridal)):[]
 const reachSkirt=panels.length>0

 // Solve both links in rig space so parent scale, yaw and shoe lift apply equally
 // to wrists and props. Clamp to the real arm lengths to preserve sleeve fit.
 const point=(bone:T.Bone)=>space.worldToLocal(bone.getWorldPosition(vec()))
 function reach(s:number,target:T.Vector3,pole:T.Vector3,direction:T.Vector3,palm:T.Vector3,k:number,curl:number){
  const side=s===1?'L':'R',get=(n:string)=>rig.bones[side+'_'+n]
  const arm=get('upperArm'),lower=get('forearm'),hand=get('hand')
  const root=point(arm),joint=point(lower),tip=point(hand)
  const a=root.distanceTo(joint),b=joint.distanceTo(tip)
  const axis=target.clone().sub(root),dist=T.MathUtils.clamp(axis.length(),Math.abs(a-b)+.005,a+b-.005)
  axis.normalize()
  const at=(a*a-b*b+dist*dist)/(2*dist)
  const bend=pole.clone().addScaledVector(axis,-axis.dot(pole)).normalize()
  const elbow=root.clone().addScaledVector(axis,at).addScaledVector(bend,Math.sqrt(Math.max(0,a*a-at*at)))
  const wrist=root.clone().addScaledVector(axis,dist)
  const prev=[arm,lower,hand].map(o=>o.quaternion.clone())
  function aim(o:T.Bone,child:T.Bone,p:T.Vector3){
   const from=child.position.clone().normalize()
   const to=o.parent!.worldToLocal(space.localToWorld(p.clone())).sub(o.position).normalize()
   const q=o.quaternion.clone()
   const delta=quat().setFromUnitVectors(from.applyQuaternion(q),to)
   o.quaternion.premultiply(delta)
   o.updateWorldMatrix(false,true)
  }
  aim(arm,lower,elbow)
  aim(lower,hand,wrist)
  const x=direction.clone().normalize().multiplyScalar(s),y=palm.clone().negate()
  const z=vec().crossVectors(x,y).normalize()
  y.crossVectors(z,x).normalize()
  const handRotation=quat().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z))
  hand.quaternion.copy(lower.getWorldQuaternion(quat()).invert().multiply(space.getWorldQuaternion(quat())).multiply(handRotation))
  ;[arm,lower,hand].forEach((bone,i)=>bone.quaternion.slerp(prev[i],1-k))
  // Share wrist roll with the three forearm helpers to protect the cuff.
  const twist=quat().set(hand.quaternion.x,0,0,hand.quaternion.w).normalize()
  for(let j=1;j<=3;j++)get('twist'+j)?.quaternion.identity().slerp(twist,[0,.22,.49,.77][j])
  rig.setHandCurl(side,T.MathUtils.lerp(.12,curl,k))
  arm.updateWorldMatrix(true,true)
 }

 function sample(time:number) {
  const t=T.MathUtils.clamp(time/duration,0,1),twopi=Math.PI*2
  B.hips.position.copy(baseHip)
  visitor.animate(0,'idle','standing')
  const sway=Math.sin(twopi*t),soft=seq(t,0,.28,.71,1)
  B.chest.rotation.y+=sway*.029*soft
  if(id==='christmas-curtsy'){
    const hold=seq(t,.013,.3,.718,.98),bend=seq(t,.196,.484,.57,.862)
    const ankleY=point(B.L_foot).y
    const bow=reachSkirt?.21:.29,angle=(reachSkirt?.34:.175)*bend
    B.spine.rotation.x+=bow*bend
    B.spine.rotation.y+=.064*hold*sway
    B.chest.rotation.x+=.05*bend
    B.head.rotation.x+=.145*bend-.065*(hold-bend)
    B.head.rotation.z+=.056*hold*sway
    for(const s of [1,-1]){
     const p=s===1?'L_':'R_'
     B[p+'thigh'].rotation.x=-angle
     B[p+'shin'].rotation.x=angle*2.105
     B[p+'foot'].rotation.x=-angle*1.105
    }
    B.hips.position.y+=ankleY-point(B.L_foot).y
    B.hips.updateWorldMatrix(true,true)
    if(reachSkirt){
     for(const panel of panels)panel.lift(hold*(.77+.23*bend))
     for(const s of [1,-1]){
      const y=point(B[s===1?'L_upperArm':'R_upperArm']).y
      const wrist=vec(s*(bridal?1.016:.917),y-1.02+.12*hold+.044*bend,.232+.14*bend)
      reach(s,wrist,vec(s,-.06,-.22),vec(-s*.55,-1,-.05),vec(-s,.37,.04),hold,.55)
     }
    }else{
     reach(-1,vec(.055,H(2.842)-.064*bend,.624+.164*bend),vec(-1,-1,-.32),vec(1,.168,-.145),vec(.02,.1,-1),hold,.19)
     B.L_upperArm.rotation.x+=.291*hold
     B.L_upperArm.rotation.z+=.087*hold
    }
  }
  if(gift){
    const hold=seq(t,.01,.279,.764,.988),present=seq(t,.245,.483,.61,.8)
    const reveal=seq(t,.161,.299,.732,.856),nod=seq(t,.37,.499,.546,.697)
    B.spine.rotation.x+=.072*present
    B.head.rotation.x+=.132*hold-.173*present+.13*nod
    B.head.rotation.z+=.065*present
    B.chest.rotation.y*=1-hold
    const handY=point(B.L_upperArm).y-.821+.362*present
    const p=vec(0,handY,.931+.268*present)
    gift.visible=reveal>.0001
    gift.position.copy(p)
    gift.scale.setScalar(reveal*(1+.045*Math.sin(Math.PI*ease(.27,.39,t))))
    for(const s of [1,-1]){
     const wrist=p.clone().add(vec(s*.472,-.04,-.116))
     reach(s,wrist,vec(s,-.867,-.096),vec(-s*.17,.135,1),vec(-s,.193,.02),hold,.32)
    }
  }
  if(snow){
    const follow=seq(t,.032,.25,.687,.953),cup=seq(t,.162,.422,.73,.974)
    const look=seq(t,.002,.21,.302,.519),watch=seq(t,.267,.536,.697,.89),spark=seq(t,.677,.817,.844,.97)
    B.head.rotation.y+=.376*follow
    B.head.rotation.z+=.089*look-.116*watch
    B.head.rotation.x+=-.256*look+.154*watch-.166*spark
    B.spine.rotation.y+=.093*follow
    B.chest.rotation.z+=.045*cup
    B.R_upperArm.rotation.z-=.103*cup
    const wrist=vec(1.093,point(B.L_upperArm).y-.133-.069*watch+.137*spark,.81)
    reach(1,wrist,vec(1,-1,-.084),vec(.61,.122+.24*spark,1),vec(-.05,1,-.06),cup,.192)
    const center=point(B.L_hand).lerp(point(B.L_middle_tip),.555)
    center.y+=.054
    snow.update(t,center,h)
  }
  visitor.finishPose()
 }
 function dispose(){
  for(const panel of panels)panel.dispose()
  B.hips.position.copy(baseHip)
  prop?.removeFromParent()
  prop?.traverse(o=>{
   if(o instanceof T.Mesh){
    o.geometry.dispose()
    for(const m of Array.isArray(o.material)?o.material:[o.material])m.dispose()
   }
  })
 }
 return {id,sample,dispose}
}
