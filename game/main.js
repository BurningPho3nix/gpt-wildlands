import * as T from 'three'
import R from '@dimforge/rapier3d-compat'
import {V,mesh,cargo,scanner,kit} from './models.js'
import {valley,ground,trail} from './valley.js'
const $=id=>document.getElementById(id)
const canvas=$('view'),scene=new T.Scene(),camera=new T.PerspectiveCamera(70,1,.035,520)
const renderer=new T.WebGLRenderer({canvas,antialias:true})
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFSoftShadowMap
scene.add(camera)
function resize(){
 renderer.setPixelRatio(Math.min(1.5,devicePixelRatio))
 renderer.setSize(innerWidth,innerHeight)
 camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix()
}
resize();addEventListener('resize',resize)
await R.init()
const world=new R.World(V(0,-16,0)),cd=R.ColliderDesc,rd=R.RigidBodyDesc
const animate=valley(scene,world,R)
const dt=world.timestep=1/60
const player=world.createRigidBody(rd.kinematicPositionBased().setTranslation(0,.94,0))
const capsule=world.createCollider(cd.capsule(.58,.31),player)
const motor=world.createCharacterController(.018)
motor.enableAutostep(.32,.23,false);motor.enableSnapToGround(.24);motor.setApplyImpulsesToDynamicBodies(true);motor.setCharacterMass(77)
const crates=new Map()
for(const [x,z,y,ball] of [[-2,-3,.5],[-3.1,-3,.5],[-3.1,-3,1.4],[-2,-3,1.4,true],[1.55,-2.8,.58,true],[-6,-14,5.6],[10,-15,.6,true]]){
 const start=V(x,y,z),body=world.createRigidBody(rd.dynamic().setTranslation(...start).setCcdEnabled(true).setAngularDamping(.55))
 world.createCollider((ball?cd.ball(.51):cd.cuboid(.52,.43,.47)).setRestitution(ball?.62:.13).setMass(ball?3:12),body)
 const obj=mesh(cargo(ball));scene.add(obj);crates.set(body,{start,obj})
}
const hand=mesh(scanner());camera.add(hand);hand.castShadow=false
const gates=[-8,-22,-37,-54,-72].map(z=>V(trail(z),ground(trail(z),z),z))
const arch=mesh(kit((b,p)=>{
 for(const s of [-1,1]){
 p(0x2d3539,s*1.76,1.63,0,.052,3.3)
 b(0xef5e19,s*1.76,2,0,.24,2.4,.08)
 b(0xffedbf,s*1.76,1.2,0,.245,.17,.09)
 }
 b(0xef5e19,0,3.18,0,3.76,.46,.085)
 for(let i=-6;i<=6;i++)b(0xffe6af,i*.25,3.2,0,.117,.4,.09,0,0,-.42)
}))
scene.add(arch);arch.visible=false
let running=false,started=false,race=false,gate=0,clock=0,record=Number(localStorage.getItem('cedar.time'))||Infinity
let keys=new Set(),yaw=0,pitch=0,aim=false,held=null,crouched=false,slide=0,grace=0,jump=0,stride=0,kick=0,grounded=false
const velocity=V(),dir=V(),marks=[]
let audio
function sound(f,length,level=.05,end=f/2){
 if(!audio)return
 const o=audio.createOscillator(),gain=audio.createGain(),now=audio.currentTime
 o.type='triangle';o.frequency.value=f;o.frequency.exponentialRampToValueAtTime(end,now+length)
 gain.gain.value=level;gain.gain.exponentialRampToValueAtTime(.0001,now+length)
 o.connect(gain).connect(audio.destination);o.start();o.stop(now+length)
}
function reset(timed){
 race=timed;gate=clock=0;arch.visible=timed;arch.position.copy(gates[0])
 held=null;velocity.setScalar(0);yaw=pitch=stride=slide=jump=grace=kick=0
 crouched=aim=grounded=false;capsule.setHalfHeight(.58)
 player.setTranslation(V(0,.94,0),true)
 for(const [body,{start}] of crates){
 body.setTranslation(start,true);body.setRotation(new T.Quaternion(),true)
 body.setLinvel(V(),true);body.setAngvel(V(),true)
 }
 for(const m of marks)m.visible=false
}
function pause(){
 running=false;keys.clear();aim=false
 $('menu').hidden=false;$('hud').hidden=true
 $('play').textContent='Resume'
 $('race').textContent=race?'Free roam':'Trail run'
}
function start(timed){
 if(!started||timed!==race)reset(timed)
 audio??=new AudioContext();audio.resume()
 started=running=true
 $('menu').hidden=true;$('hud').hidden=false
 canvas.requestPointerLock()?.catch(pause)
}
$('help').onclick=()=>{$('instructions').hidden=false;document.querySelector('nav').hidden=true}
$('back').onclick=()=>{$('instructions').hidden=true;document.querySelector('nav').hidden=false}
$('play').onclick=()=>start(race)
$('race').onclick=()=>start(!race)
document.addEventListener('pointerlockchange',()=>{if(!document.pointerLockElement)pause()})
addEventListener('blur',()=>{if(running){document.exitPointerLock();pause()}})
function ray(length){
 camera.getWorldDirection(dir)
 return world.castRayAndGetNormal(new R.Ray(camera.position,dir),length,true,undefined,undefined,capsule)
}
function pickup(){
 const target=ray(4)?.collider.parent()
 return crates.has(target)?target:null
}
addEventListener('keydown',e=>{
 if(!running||e.repeat)return
 keys.add(e.code)
 if(e.code==='Escape'){document.exitPointerLock();pause()}
 if(e.code==='Space')jump=.16
 if(e.code==='KeyR')reset(race)
 if(e.code==='KeyE')held=held?null:pickup()
})
addEventListener('keyup',e=>keys.delete(e.code))
addEventListener('mousemove',e=>{
 if(!running)return
 const sensitivity=aim?.00085:.0021
 yaw-=e.movementX*sensitivity;pitch=T.MathUtils.clamp(pitch-e.movementY*sensitivity,-1.47,1.47)
})
canvas.oncontextmenu=e=>e.preventDefault()
canvas.onmouseup=e=>{if(e.button===2)aim=false}
canvas.onmousedown=e=>{
 if(!running)return
 if(e.button===2){aim=true;return}
 if(e.button!==0)return
 camera.getWorldDirection(dir)
 if(held){held.setLinvel(dir.clone().multiplyScalar(14).add(velocity),true);held=null;sound(135,.2);return}
 const hit=ray(120)
 kick=1;sound(910,.24,.065,53)
 if(!hit)return
 const point=camera.position.clone().addScaledVector(dir,hit.timeOfImpact)
 const body=hit.collider.parent()
 if(body?.isDynamic())body.applyImpulseAtPoint(dir.clone().multiplyScalar(21),point,true)
 const m=marks.length<24?new T.Mesh(new T.RingGeometry(.035,.056,16),new T.MeshBasicMaterial({color:0x96fff4,side:T.DoubleSide})):marks.shift()
 scene.add(m);marks.push(m);m.visible=true
 m.position.copy(point).addScaledVector(hit.normal,.013);m.lookAt(point.clone().add(hit.normal))
 if(body)crates.get(body)?.obj.attach(m)
}
const down=k=>Number(keys.has(k))
function step(){
 const pos=V().copy(player.translation())
 const input=V(down('KeyD')-down('KeyA'),0,down('KeyS')-down('KeyW')).normalize().applyAxisAngle(V(0,1,0),yaw)
 const crouch=down('KeyC')||down('ControlLeft')
 if(crouch&&!crouched){
 if(grounded&&velocity.length()>5.7)slide=.58
 capsule.setHalfHeight(.26);pos.y-=.32;crouched=true;player.setTranslation(pos,true)
 }else if(!crouch&&crouched){
 const high=pos.clone();high.y+=.32
 if(!world.intersectionWithShape(high,player.rotation(),new R.Capsule(.58,.31),undefined,undefined,capsule)){
 capsule.setHalfHeight(.58);pos.copy(high);player.setTranslation(pos,true);crouched=false;slide=0
 }
 }
 slide-=dt
 const speed=crouched?2:aim?2.45:down('ShiftLeft')||down('ShiftRight')?7:4.15
 if(slide>0){velocity.x*=.981;velocity.z*=.981}
 else for(const a of ['x','z'])velocity[a]+=(input[a]*speed-velocity[a])*(grounded?.19:.049)
 grace=grounded?.1:grace-dt
 if(jump>0&&grace>0){velocity.y=6.3;grace=jump=0}
 jump-=dt
 velocity.y-=dt*(velocity.y>0&&!down('Space')?31:17)
 motor.computeColliderMovement(capsule,velocity.clone().multiplyScalar(dt))
 const move=motor.computedMovement()
 player.setNextKinematicTranslation(pos.add(move))
 grounded=motor.computedGrounded()
 if(grounded&&velocity.y<0)velocity.y=0
 if(velocity.y>0&&move.y<=.001)velocity.y=0
 if(grounded){
 const old=stride;stride+=Math.hypot(move.x,move.z)*3.25
 if(Math.floor(old/Math.PI)!==Math.floor(stride/Math.PI))sound(95+Math.random()*30,.105,.044,32)
 }
 if(held){
 const offset=camera.getWorldDirection(dir).multiplyScalar(2.15).add(camera.position).sub(held.translation())
 if(offset.length()>3)held=null
 else held.setLinvel(offset.multiplyScalar(13).add(velocity),true)
 }
 world.step()
 if(race&&gate<gates.length){
 clock+=dt
 if(gates[gate].distanceTo(pos)<1.98){
 gate++;sound(440+gate*89,.38,.075,940+gate*89)
 if(gate===gates.length){arch.visible=false;record=Math.min(clock,record);localStorage.setItem('cedar.time',record)}
 else arch.position.copy(gates[gate])
 }
 }
}
let last=performance.now(),acc=0,time=0
function frame(now){
 const elapsed=Math.min(.1,(now-last)/1000);last=now
 if(running||!started&&time===0){
 time+=elapsed
 animate(time,player.translation())
 acc+=elapsed
 while(acc>=dt){step();acc-=dt}
 for(const [body,{obj}] of crates){obj.position.copy(body.translation());obj.quaternion.copy(body.rotation())}
 camera.position.copy(player.translation())
 camera.position.y+=(crouched?.39:.74)+.023*Math.sin(stride)
 camera.rotation.set(pitch,yaw,0,'YXZ')
 hand.visible=running&&!held&&!aim
 kick=Math.max(0,kick-6*elapsed)
 hand.position.set(.255+.009*Math.sin(stride*.5),-.236+.01*Math.sin(stride),-.48+kick*.08)
 hand.rotation.set(kick*.15,.115,0)
 camera.fov+=((aim?36:70)-camera.fov)*(1-Math.exp(-elapsed*16));camera.updateProjectionMatrix()
 if(running){
 const deg=Math.round((-yaw*180/Math.PI%360+360)%360)
 $('bearing').textContent=['N','NE','E','SE','S','SW','W','NW'][Math.round(deg/45)%8]+'  '+deg+'°'
 $('hint').textContent=held?'E  Drop    ·    Click  Throw':pickup()?'E   Pick up':''
 $('status').textContent=!race?'Cedar Pass':gate===gates.length?'Finish   '+clock.toFixed(2)+' s\nBest   '+record.toFixed(2)+' s   ·   R to retry':'Trail run    '+gate+' / '+gates.length+'   ·   '+clock.toFixed(2)+' s\n'+Math.round(camera.position.distanceTo(gates[gate]))+' m to gate'
 }
 renderer.render(scene,camera)
 }
 requestAnimationFrame(frame)
}
reset(false);frame(last+17)
$('play').textContent='Explore';$('play').disabled=$('race').disabled=false
