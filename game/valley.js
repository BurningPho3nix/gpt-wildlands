import * as T from 'three'
import {Reflector} from 'three/addons/objects/Reflector.js'
import {kit,mesh,material,pine,station,deer,V} from './models.js'
export const trail=z=>3*Math.sin(z*.124)
export const ground=(x,z)=>Math.min(1,Math.max(0,(Math.hypot(x,z)-25)/31))*(2*Math.sin(x*.13)+2.3*Math.sin(z*.09)+.8*Math.sin(.28*x+.22*z))
export function valley(scene,world,R){
 let seed=942
 const rand=()=> (seed=seed*16807%2147483647)/2147483647
 const add=(o,x=0,y=0,z=0)=>{scene.add(o);o.position.set(x,y,z);return o}
 const cd=R.ColliderDesc
 function solid(g,x=0,y=0,z=0){
 const m=add(mesh(g),x,y,z),p=g.attributes.position
 const indices=g.index?.array||Uint32Array.from({length:p.count},(_,i)=>i)
 world.createCollider(cd.trimesh(p.array,new Uint32Array(indices)).setTranslation(x,y,z))
 return m
 }
 const sun=add(new T.DirectionalLight(0xffdfaa,3.1),32,48,20)
 scene.add(sun.target)
 sun.castShadow=true
 Object.assign(sun.shadow.camera,{left:-36,right:36,top:36,bottom:-36,far:140})
 sun.shadow.mapSize.set(1024,1024);sun.shadow.normalBias=.035;sun.shadow.bias=-.00015
 scene.add(new T.HemisphereLight(0xfffaff,0x9392ba,1.66))
 scene.fog=new T.FogExp2(0xffdfa9,.0095)
 const sky=add(new T.Mesh(new T.SphereGeometry(290,48,30),new T.ShaderMaterial({
 side:T.BackSide,depthWrite:false,uniforms:{time:{value:0}},
 vertexShader:`varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:`varying vec3 dir;uniform float time;
 float h(vec2 p){vec3 a=fract(vec3(p.xyx)*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
 float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
 void main(){
 vec3 d=normalize(dir);float y=max(.0,d.y);
 vec3 col=mix(vec3(1.,.72,.38),vec3(.025,.36,.72),1.-exp(-4.4*y));
 vec2 uv=1.35*d.xz/(y+.04)+time*.008;
 float cover=.55*n(uv)+.27*n(uv*2.35)+.12*n(uv*5.)+.06*n(uv*11.);
 col=mix(col,vec3(1.,.91,.73),smoothstep(.48,.655,cover)*smoothstep(.03,.17,y));
 float a=max(0.,dot(d,normalize(vec3(.39,.335,-1.))));
 col+=vec3(1.,.68,.34)*(.56*pow(a,18.)+.83*pow(a,160.)+2.*smoothstep(.9991,.9993,a));
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
 }`
 })))
 const land=new T.PlaneGeometry(300,300,180,180).rotateX(-Math.PI/2)
 const p=land.attributes.position,colors=[]
 for(let i=0;i<p.count;i++){
 const x=p.getX(i),z=p.getZ(i)
 p.setY(i,ground(x,z))
 const color=new T.Color(0x639241).lerp(new T.Color(0xc5af44),.4+.24*Math.sin(z*.7+x*.4)+rand()*.32)
 color.lerp(new T.Color(0xe4ac67),T.MathUtils.smoothstep(2.4-Math.abs(x-trail(z))+rand()*.46,0,1.45))
 colors.push(...color.multiplyScalar(.79+.21*rand()))
 }
 land.computeVertexNormals();land.setAttribute('color',new T.Float32BufferAttribute(colors,3))
 solid(land).castShadow=false
 for(const s of [-1,1])for(const x of [true,false])
 world.createCollider(cd.cuboid(x?.5:150,14,x?150:.5).setTranslation(x?s*150:0,0,x?0:s*150))
 solid(station(true),-7,0,-15)
 solid(station(false),12,0,-20)
 solid(station(false),-15,0,7)
 // Distant faceted ridges with irregular snow lines.
 const peaks=kit((b,p,o,l,add)=>{
 for(let i=0;i<54;i++){
 const a=i*2.4,r=173+rand()*22,height=26+rand()*48
 const geo=new T.ConeGeometry(28+rand()*28,height,8,6).toNonIndexed(),pos=geo.attributes.position
 for(let j=0;j<pos.count;j++){
 const x=pos.getX(j),y=pos.getY(j),z=pos.getZ(j)
 pos.setXYZ(j,x+Math.sin(y)*3,y+Math.sin(x+z)*3,z)
 }
 add(geo,0x384766,Math.sin(a)*r,height/2-7,Math.cos(a)*r)
 }
 })
 const pc=peaks.attributes
 for(let i=0;i<pc.position.count;i++)if(pc.position.getY(i)>35+rand()*7)pc.color.setXYZ(i,.93,.91,.85)
 const ridge=add(mesh(peaks,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide,fog:false})))
 ridge.material.color.setHex(0xddddff);ridge.castShadow=false
 // A separate haze distance keeps the mountain silhouettes readable.
 ridge.material.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>','outgoingLight=mix(outgoingLight,vec3(.81,.68,.59),.48);\n#include <opaque_fragment>')}
 function instances(g,list,shadow=true){
 const m=new T.InstancedMesh(g,material,list.length),dummy=new T.Object3D()
 list.forEach(([x,z,s,a],i)=>{dummy.position.set(x,ground(x,z),z);dummy.scale.setScalar(s);dummy.rotation.y=a;dummy.updateMatrix();m.setMatrixAt(i,dummy.matrix)})
 m.receiveShadow=true;m.castShadow=shadow;return add(m)
 }
 const trees=[[[-9,-5,1.34,0],[7,-6,1.27,0],[5,-14,.82,1],[-13,-18,1.4,1]],[],[]]
 const rocks=[]
 for(let i=0;i<900;i++){
 const x=rand()*290-145,z=rand()*290-145
 if(Math.abs(x-trail(z))<4||Math.abs(x)<18&&Math.abs(z)<24)continue
 if(i%6===0)rocks.push([x,z,.5+rand()*2,rand()*6])
 else trees[i%3].push([x,z,.65+rand()*1.27,rand()*6])
 }
 trees.forEach((list,i)=>{
 instances(pine(i),list)
 for(const [x,z,s] of list)world.createCollider(cd.cylinder(3*s,.23*s).setTranslation(x,ground(x,z)+3*s,z))
 })
 instances(kit((b,p,o)=>o(0x696d77,0,.19,0,.98,.79,.78)),rocks)
 for(const [x,z,s] of rocks)world.createCollider(cd.ball(.79*s).setTranslation(x,ground(x,z)+.19*s,z))
 const grass=[],flowers=[],gravel=[]
 for(let i=0;i<10000;i++){
 const r=rand()**1.25*66,a=rand()*6.28,x=r*Math.sin(a),z=r*Math.cos(a)-5
 const d=Math.abs(x-trail(z))
 if(d<1.6){if(rand()<.09)gravel.push([x,z,.3+rand(),a]);continue}
 if(d<2.1&&rand()<.5)continue
 const s=.45+rand()**2*1.45
 if(rand()<.085)flowers.push([x,z,s,a])
 else grass.push([x,z,s,rand()*6])
 }
 instances(kit((b,p,o,l,add)=>{
 for(let i=-1;i<=1;i++)add(new T.ConeGeometry(.049,.32,3),[0x718836,0x98b340,0xbdba42][1+i],i*.084,.115,0,0,0,-i*.35)
 }),grass,false)
 instances(kit((b,p)=>{p(0x417337,0,.18,0,.012,.39);p(0xffb20d,0,.4,0,.045,.099,.098,6);p(0xfff3bb,.08,.29,0,.047,.09,.078,5)}),flowers,false)
 instances(kit((b,p)=>p(0xaf814e,0,.006,0,.072,.028,.052,5)),gravel,false)
 const animals=[[2.75,-6,1],[-3.4,-12,.72],[6,6,.83],[-12,-22,1],[9,-10,.6]].map(([x,z,s])=>{
 const actor=add(deer(s),x,0,z)
 const body=world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x,0,z))
 world.createCollider(cd.ball(.53*s).setTranslation(0,s,0),body)
 return {actor,body,x,z}
 })
 const mirror=add(new Reflector(new T.PlaneGeometry(7,3.8),{textureWidth:768,textureHeight:448,color:0xe6faff}),0,2,9)
 mirror.rotation.y=Math.PI
 add(mesh(kit(b=>b(0x1d343a,0,2,9.12,7.3,4,.2))))
 world.createCollider(cd.cuboid(3.65,2,.15).setTranslation(0,2,9.12))
 return (t,eye)=>{
 sky.position.copy(eye);sky.material.uniforms.time.value=t
 sun.target.position.copy(eye);sun.position.copy(eye).add(V(32,48,20))
 animals.forEach(({actor,body,x,z},i)=>{
 const a=t*.56+i
 actor.position.x=x+1.5*Math.sin(a)
 actor.rotation.y=Math.PI*(.5-.5*Math.tanh(Math.cos(a)*7))
 body.setNextKinematicTranslation(actor.position)
 for(const leg of actor.children)if(leg.userData.stride)leg.rotation.z=.36*Math.sin(a*9)*leg.userData.stride*Math.cos(a)
 })
 }
}
