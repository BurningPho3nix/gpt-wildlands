import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

export const V=(...xyz)=>new T.Vector3(...xyz)
export const material=new T.MeshStandardMaterial({vertexColors:true,flatShading:true,side:T.DoubleSide})
export function mesh(g,m=material){
 const o=new T.Mesh(g,m);o.castShadow=o.receiveShadow=true;return o
}
// Bake each kit into a single draw call with vertex colours.
export function kit(draw){
 const parts=[]
 function add(geo,c,x,y,z,rx=0,ry=0,rz=0){
 const g=geo.index?geo.toNonIndexed():geo
 g.deleteAttribute('uv')
 g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z)
 const rgb=new T.Color(c), arr=new Float32Array(g.attributes.position.count*3)
 for(let i=0;i<arr.length;i+=3)rgb.toArray(arr,i)
 g.setAttribute('color',new T.BufferAttribute(arr,3));parts.push(g)
 }
 function box(c,x,y,z,w,h,d,...rot){add(new T.BoxGeometry(w,h,d),c,x,y,z,...rot)}
 function pole(c,x,y,z,r,h,top=r,n=10,...rot){add(new T.CylinderGeometry(top,r,h,n),c,x,y,z,...rot)}
 function oval(c,x,y,z,w,h,d,...rot){add(new T.IcosahedronGeometry(1,1).scale(w,h,d),c,x,y,z,...rot)}
 function beam(c,a,b,r){
 const v=b.clone().sub(a),mid=a.clone().lerp(b,.5)
 add(new T.BoxGeometry(r,v.length(),r).applyQuaternion(new T.Quaternion().setFromUnitVectors(V(0,1,0),v.normalize())),c,...mid)
 }
 draw(box,pole,oval,beam,add)
 return mergeGeometries(parts)
}
const wood=0x9c5330,trim=0xffdb94,iron=0x283942,red=0xc44422, roof=0x29495a
export function station(tower){
 return kit((box,pole,oval,beam)=>{
 const h=tower?5:0,w=tower?2.1:3.6
 for(const s of [-1,1]){
 for(const t of [-1,1]){
 box(wood,w*s,(h+2)/2,2*t,.26,h+3,.26)
 if(tower){
 beam(wood,V(w*s,0,2*t),V(-w*s,h,2*t),.17)
 beam(wood,V(w*s,0,2*t),V(w*s,h,-2*t),.17)
 }
 }
 box(red,w*s,h+.54,0,.19,1.08,4)
 box(red,0,h+.5,s*2,w*2,1,.17)
 for(let i=0;i<5;i++){
 box(wood,w*s,h+.107+i*.2,0,.21,.03,4)
 box(wood,0,h+.107+i*.2,s*2,w*2,.03,.19)
 }
 for(let i=-2;i<=2;i++){
 box(trim,w*s,h+1.67,i,.14,1.4,.09)
 box(trim,w*i/2,h+1.67,s*2,.09,1.4,.14)
 }
 box(trim,0,h+2.35,s*2,w*2+.4,.2,.26)
 box(trim,w*s,h+2.35,0,.24,.2,4.2)
 const angle=Math.atan(1.45/(w+.85)), len=Math.hypot(w+.85,1.45)
 box(roof,(w+.85)*s/2,h+3.1,0,len,.18,5.75,0,0,-s*angle)
 for(let j=-5;j<=5;j++)box(0x456071,(w+.85)*s/2,h+3.2,j*.55,len,.05,.05,0,0,-s*angle)
 for(const t of [-1,1])box(trim,(w+.85)*s/2,h+3.07,t*2.9,len+.1,.19,.15,0,0,-s*angle)
 }
 box(wood,0,h-.12,0,2*w+2,.24,6)
 box(iron,-w*.58,h+3.65,-1,.46,1.9,.45)
 box(iron,-w*.58,h+4.65,-1,.64,.15,.65)
 if(!tower)return
 for(let i=0;i<25;i++)box(i%2?wood:0xb66a38,0,h-i*.2-.1,3.14+i*.34,2,.2,.36)
 for(const s of [-1,1]){
 beam(red,V(s,6,3),V(s,1,11.5),.115)
 for(let i=0;i<=25;i+=5)box(iron,s,5.46-i*.2,3+i*.34,.09,1.12,.09)
 for(let i=-3;i<=3;i++){
 box(iron,s*3,h+.5,i,.08,1,.08)
 if(Math.abs(i)>=1)box(iron,i,h+.5,s*3,.08,1,.08)
 }
 box(red,3*s,h+1,0,.13,.14,6.1)
 box(red,2*s,h+1,3,2,.14,.13)
 }
 box(red,0,h+1,-3,6,.14,.13)
 pole(iron,2.9,7.9,2.8,.05,6)
 for(let i=0;i<5;i++)pole(i%2?trim:red,3.14+i*.44,10.58-i*.07,2.8,.36-.043*i,.46,.32-.043*i,10,0,0,-1.73)
 })
}
export function pine(seed){
 return kit((box,pole,oval,beam,add)=>{
 pole(0x583727,0,3,0,.24,6,.075)
 for(let j=0;j<7;j++){
 const r=1.65-j*.18
 const g=new T.ConeGeometry(r,2.55-j*.13,11)
 const p=g.attributes.position
 for(let i=0;i<p.count;i++)if(p.getY(i)<0)p.setY(i,p.getY(i)+.58*Math.sin(Math.round(i%12%11)*47+j*88+seed))
 g.computeVertexNormals()
 add(g,new T.Color(0x103739).lerp(new T.Color(seed%2?0x659449:0x338363),j/7),0,2.65+j*.87,0,0,j+seed)
 }
 })
}
export function deer(scale=1){
 const body=new T.Group()
 body.add(mesh(kit((b,p,o,line)=>{
 o(0xac5123,0,1,0,.82,.39,.295)
 o(trim,-.72,1.1,0,.16,.22,.21)
 o(0xad5529,.58,1.38,0,.25,.58,.22,0,0,-.35)
 o(0xbb6532,.79,1.87,0,.32,.23,.2)
 o(0x34262a,1.09,1.8,0,.135,.11,.14)
 for(const s of [-1,1]){
 o(0x211c18,.9,1.926,.17*s,.044,.045,.04)
 o(wood,.63,2.03,.22*s,.1,.2,.066,s*.95)
 const tip=V(.51,2.43,s*.45)
 line(trim,V(.77,2,s*.1),tip,.065)
 line(trim,tip,V(.68,2.73,s*.58),.046)
 line(trim,tip,V(.36,2.66,s*.52),.04)
 line(trim,V(.64,2.21,s*.27),V(.84,2.48,s*.3),.045)
 for(let i=0;i<5;i++)o(trim,i*.16-.46,1.13+.05*(i%2),s*.26,.036,.03,.032)
 }
 })))
 for(const s of [-1,1])for(const t of [-1,1]){
 const leg=mesh(kit((b,p,o)=>{p(wood,0,-.42,0,.044,.84,.105,6);o(iron,.024,-.85,0,.088,.085,.066)}))
 leg.position.set(s*.48,.93,t*.16);leg.userData.stride=s*t;body.add(leg)
 }
 body.scale.setScalar(scale);return body
}
export function cargo(ball){
 return kit((b,p,o)=>{
 if(ball){
 for(let i=-4;i<=4;i++){
 const radius=y=>Math.sqrt(Math.max(0,.51**2-y*y))
 p(Math.abs(i)<2?trim:red,0,i*.113,0,radius((i-.5)*.113),.113,radius((i+.5)*.113),20)
 }
 }else{
 b(0xe29235,0,0,0,1,.82,.9)
 for(const s of [-1,1]){
 b(iron,s*.34,0,0,.09,.86,.94)
 b(iron,0,s*.33,0,1.04,.06,.93)
 b(trim,0,0,s*.455,.39,.23,.02)
 b(red,0,0,s*.47,.25,.045,.02)
 }
 }
 })
}
export function scanner(){
 return kit((b,p,o)=>{
 b(iron,0,-.095,.055,.092,.23,.09,-.2)
 for(const [z,r,h,c] of [[0,.09,.31,0xec7b26],[.16,.093,.045,iron],[.19,.068,.017,0x1b696b],[-.2,.064,.125,iron],[-.29,.072,.052,trim],[-.34,.058,.065,iron]])
 p(c,0,0,z,r,h,r,16,Math.PI/2)
 for(let i=0;i<4;i++)p(iron,0,0,-.135+i*.028,.094,.009,.094,16,Math.PI/2)
 b(iron,0,.088,.02,.055,.04,.18)
 b(0x68ffdc,0,.099,.113,.034,.008,.01)
 })
}
