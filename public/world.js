// One geographic scene for phone AR, desktop and WebXR. Inline scene units
// are kilometres, with east on +X, up on +Y and true north on -Z.
import {createClouds} from './clouds.js'
import {baseLayer} from './instruments.js'

const DEG=Math.PI/180
export const MILE=1.609344
export const AFRAME_URLS=[
  'https://aframe.io/releases/1.8.0/aframe.min.js',
  'https://cdn.jsdelivr.net/npm/aframe@1.8.0/dist/aframe-master.min.js'
]
export function aimCamera(camera,{pitch,heading,roll,hfov},aspect){
  const vfov=2*Math.atan(Math.tan(hfov*DEG/2)/aspect)/DEG
  if(camera.aspect!==aspect||camera.fov!==vfov){
    camera.aspect=aspect;camera.fov=vfov;camera.updateProjectionMatrix()
  }
  camera.rotation.set(pitch*DEG,-heading*DEG,roll*DEG,'YXZ')
}

// A-Frame directional dome. Only the strip of grass BELOW the skyline
// is sampled. Everything above zero elevation is rendered by the scene.
function dome(T,invalidate){
  const ready={value:false}
  const texture=new T.TextureLoader().load('/meadow.jpg',()=>{ready.value=true;invalidate()})
  const material=new T.ShaderMaterial({
    uniforms:{ground:{value:texture},ready,meadow:{value:false}},
    depthTest:false,depthWrite:false,side:T.BackSide,
    vertexShader:`
      varying vec3 direction;
      void main(){
        direction=position;
        gl_Position=projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader:`
      uniform sampler2D ground;
      uniform bool ready,meadow;
      varying vec3 direction;
      void main(){
        vec3 d=normalize(direction);
        float y=max(0.,d.y);
        vec3 haze=vec3(.74,.855,.935);
        vec3 sky=mix(haze,vec3(.15,.51,.84),smoothstep(0.,.48,pow(y,.72)));
        sky=mix(sky,vec3(.022,.198,.50),smoothstep(.24,.99,y));
        float glow=max(0.,dot(d,normalize(vec3(.25,.72,.57))));
        sky+=vec3(.39,.32,.21)*pow(glow,10.);
        if(d.y<0.){
          vec3 field=mix(vec3(.055,.14,.17),vec3(.25,.42,.42),exp(d.y*4.));
          if(meadow&&ready){
            float az=atan(d.x,-d.z);
            float u=abs(fract(az*.477465+.23)*2.-1.);
            float v=.271-.258*(1.-exp(2.7*d.y));
            vec3 grass=texture2D(ground,vec2(u,v)).rgb;
            field=mix(grass,vec3(.16,.24,.085),smoothstep(.33,.91,-d.y));
          }
          sky=mix(field,haze,.24*exp(d.y*60.));
        }
        gl_FragColor=vec4(sky,1.);
      }`
  })
  const mesh=new T.Mesh(new T.SphereGeometry(105,48,30),material)
  mesh.frustumCulled=false;mesh.renderOrder=-1000
  return mesh
}

// The original one-mile cylinder, now sparse to preserve sky visibility.
// The upper rim follows the selected AGL base. Vertical ticks are 22.5° apart.
export function cylinderVertices(){
  const positions=[]
  const at=(a,h)=>[MILE*Math.sin(a),h,-MILE*Math.cos(a)]
  for(let i=0;i<192;i++){
    const a=i*Math.PI/96
    positions.push(...at(a,1),...at(a+Math.PI/96,1))
    if(i%12===0){
      for(let j=0;j<10;j++)positions.push(...at(a,j/10),...at(a,(j+.46)/10))
    }
  }
  return positions
}
function cylinder(T){
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(cylinderVertices(),3))
  const material=new T.LineBasicMaterial({color:0x8dffae,transparent:true,opacity:.52,depthWrite:false})
  const object=new T.LineSegments(geometry,material)
  object.renderOrder=20
  return object
}

async function runtime(){
  if(globalThis.AFRAME)return globalThis.AFRAME
  for(const url of AFRAME_URLS){
    await new Promise(resolve=>{
      const script=document.createElement('script')
      script.async=true;script.referrerPolicy='no-referrer'
      script.src=url;script.onload=script.onerror=resolve
      document.head.append(script)
    })
    if(globalThis.AFRAME)return globalThis.AFRAME
    if(globalThis.customElements?.get('a-node'))break
  }
  throw Error('Unable to load A-Frame')
}

export async function mountWorld({state,pose,invalidate,lost}){
  const A=await runtime(),T=A.THREE,volume=document.getElementById('volume')
  // A component owns the generated meshes so they are also present during
  // immersive WebXR. Only a single controller drives the camera.
  if(!A.components['xrwx-atmosphere'])A.registerComponent('xrwx-atmosphere',{
    init(){
      this.dome=dome(T,invalidate)
      this.el.setObject3D('sky',this.dome)
    },
    remove(){
      const sky=this.dome
      sky.material.uniforms.ground.value.dispose()
      sky.material.dispose();sky.geometry.dispose()
      this.el.removeObject3D('sky')
    }
  })
  const contents=document.getElementById('flightDeck').content.cloneNode(true)
  const scene=contents.querySelector('a-scene')
  await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Scene unavailable')),12000)
    scene.addEventListener('renderstart',()=>{clearTimeout(timeout);resolve()},{once:true})
    volume.replaceChildren(contents)
  })
  if(!scene.camera||!scene.renderer)throw Error('3D camera unavailable')
  const renderer=scene.renderer
  const geo=scene.querySelector('#weatherSpace'), world=geo.object3D
  const backdrop=geo.components['xrwx-atmosphere'].dome
  const group=scene.querySelector('#cloudsContainer').object3D
  const clouds=createClouds(T,group)
  const rim=cylinder(T)
  scene.querySelector('#rangeCylinder').setObject3D('mesh',rim)
  let xr=false,active=false,decks=0,paint=true,lastDraw=0,showSim=false
  let quality=lowPowerDevice()?'low':'normal',period=quality==='low'?50:33
  let lastSample=0,poor=0
  // Render inline only when an instrument changes or there is moving weather.
  // The immersive session restores A-Frame's full refresh-rate loop.
  renderer.setAnimationLoop(null)
  renderer.setClearColor(0x000000,0)
  scene.canvas.addEventListener('webglcontextlost',()=>{active=false;clouds.dispose();lost()},{once:true})
  function resize(w,h){
    if(xr||!w||!h)return
    const limit=quality==='low'?1000:1600
    renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio||1,limit/Math.max(w,h)))
    renderer.setSize(w,h,false)
    paint=true
  }
  function sync(video){
    const d=state.data
    const base=baseLayer(state)?.baseFt
    showSim=state.layers.sim
    const panorama=!video&&(d.demo||showSim)
    backdrop.visible=panorama
    backdrop.material.uniforms.meadow.value=!!d.demo
    decks=clouds.update(d,showSim?quality:'off')
    rim.visible=state.layers.range&&base>0
    if(rim.visible)rim.scale.y=base*.0003048
    active=panorama||decks>0||rim.visible
    volume.classList.toggle('active',active||xr)
    paint=true
  }
  function enter(){
    xr=true;world.visible=false
    volume.classList.add('active')
    scene.camera.position.set(0,0,0)
    scene.camera.quaternion.identity()
    scene.camera.updateMatrixWorld(true)
    scene.play()
    renderer.setAnimationLoop(scene.render.bind(scene))
    return scene
  }
  function onPose(p,north,matrix,time,vr){
    world.visible=true
    world.scale.setScalar(1000)
    world.position.set(matrix[12],matrix[13],matrix[14])
    world.rotation.y=-(north||0)*DEG
    backdrop.visible=vr
    if(decks&&north!=null)clouds.tick(time,state.animate)
    group.visible=north!=null
    rim.visible=north!=null&&state.layers.range&&baseLayer(state)?.baseFt>0
    world.updateMatrixWorld(true)
  }
  function leave(){
    if(!xr)return
    renderer.setAnimationLoop(null)
    xr=false;world.position.set(0,0,0);world.rotation.y=0;world.scale.setScalar(1)
    world.visible=true
    group.visible=true
    renderer.setClearColor(0x000000,0)
    sync(false)
  }
  function draw(time,w,h,dirty){
    if(xr||!active||!w||!h)return
    if(showSim&&decks){
      // Following a sustained slowdown, reduce texture size and cadence.
      // Isolated stalls (including waking a background tab) never count.
      const dt=time-lastSample
      lastSample=time
      poor=dt>50&&dt<250?poor+1:Math.max(0,poor-1)
      if(poor>=36&&period<90){
        period=100;quality='low'
        clouds.update(state.data,quality);resize(w,h)
      }
    }else{lastSample=poor=0}
    if(!paint&&!dirty){
      const {windDir,windKt,windVariable}=state.data
      // Avoid a continuous GPU loop when a VRB or missing direction
      // leaves the generated layer still. Camera motion still repaints.
      if(!decks||!state.animate||!(windKt>0)||windVariable||
        !Number.isFinite(windDir)||time-lastDraw<period)return
    }
    lastDraw=time;paint=false
    aimCamera(scene.camera,pose,w/h)
    if(decks)clouds.tick(time,state.animate)
    renderer.render(scene.object3D,scene.camera)
  }
  return {sync,draw,resize,enter,leave,onPose,get count(){return decks},get quality(){return quality}}
}
export function lowPowerDevice(){
  const nav=globalThis.navigator||{}
  return !!(nav.hardwareConcurrency<=4||nav.deviceMemory<=4||globalThis.matchMedia?.('(pointer: coarse)').matches||nav.connection?.saveData)
}
