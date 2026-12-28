// METAR gives a base and an amount, not a 3D cloud field. The positions,
// depth, illumination and use of surface wind here are purely illustrative.
const rad=Math.PI/180, tau=2*Math.PI
const coverage={FEW:.18,SCT:.42,BKN:.72,OVC:1}
const sat=x=>Math.max(0,Math.min(1,x))
const random=seed=>()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
function seedOf(str){
  let seed=173
  for(let i=0;i<str.length;i++)seed=Math.imul(seed,31)+str.charCodeAt(i)
  return seed
}

// Create one turbulence field for the whole atlas. Warping and shading use
// different offsets in it. All of this work happens at generation time.
function turbulence(w,h,rand){
  const field=new Float32Array(w*h)
  let amp=.095
  for(let nx=10;nx<w;nx*=2){
    const ny=nx/2, stride=nx+1, grid=new Float32Array(stride*(ny+1))
    for(let i=0;i<grid.length;i++)grid[i]=(rand()-.5)*amp
    for(let y=0,i=0;y<h;y++){
      const v=y*ny/h, yy=Math.floor(v), f=v-yy, b=f*f*(3-2*f)
      for(let x=0;x<w;x++,i++){
        const u=x*nx/w, xx=Math.floor(u), g=u-xx, a=g*g*(3-2*g)
        const j=yy*stride+xx
        field[i]+=(1-b)*(grid[j]+a*(grid[j+1]-grid[j]))+
          b*(grid[j+stride]+a*(grid[j+stride+1]-grid[j+stride]))
      }
    }
    amp*=.58
  }
  return field
}

// Build a soft relief from overlapping ellipsoids, then shade the relief.
// Bottom-lit edges are suppressed so the base reads as a shaded underside.
function relief(w,h,index,rand){
  const z=new Float32Array(w*h)
  function puff(px,py,rx,ry,rise,lift=0){
    const left=Math.max(0,Math.floor((px-rx)*w)), right=Math.min(w,Math.ceil((px+rx)*w))
    const top=Math.max(0,Math.floor((py-ry)*h)), bottom=Math.min(h,Math.ceil((py+ry)*h))
    for(let y=top;y<bottom;y++){
      const v=(y/h-py)/ry
      for(let x=left,i=y*w+left;x<right;x++,i++){
        const u=(x/w-px)/rx
        const d=1-u*u-v*v
        if(d<=0)continue
        const value=rise*Math.sqrt(d)+lift*Math.min(1,d*2)
        const k=Math.max(0,.14-Math.abs(z[i]-value))/.14
        z[i]=Math.max(z[i],value)+k*k*.035
      }
    }
  }
  const flat=index>=4
  const peak=.33+rand()*.34
  puff(.5,flat ? .59:.70,.425,flat ? .285:.165,.53)
  for(let i=0;i<7;i++){
    const x=.16+i*.113+(rand()-.5)*.038
    const crown=Math.max(0,1-Math.pow(Math.abs(x-peak)*2.3,1.35))
    const rx=.08+rand()*.045
    const ry=.09+crown*(.18+rand()*.08)
    const y=.79-ry+rand()*.055
    puff(x,y,rx,ry,.26+crown*.41)
    for(let j=0;j<9;j++){
      const a=rand()*tau
      const cx=x+Math.cos(a)*rx*.81
      const cy=y+Math.sin(a)*ry*.85
      const r=(.035+rand()*.06)*(1+crown*.33)
      puff(cx,cy,r*.56,r,r*2.6,.055+crown*.08)
    }
  }
  // Smaller illuminated lobes on the forward surface.
  if(!flat)for(let i=0;i<75;i++){
    const x=.1+rand()*.8, y=.10+rand()*.64
    const value=z[Math.floor(y*h)*w+Math.floor(x*w)]
    if(!value)continue
    const r=.025+rand()*.10
    puff(x,y,r*.5,r,r*1.2,value*.91)
  }
  return z
}
function paintTile(pixels,w,h,index,noise){
  const rand=random(972+index*58), flat=index>=4, thin=index===7
  const z=relief(w,h,index,rand)
  const start=index&1?w-1:0, stride=index&1?-1:1
  const shift=index&2?h-1:0, dySign=index&2?-1:1
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    const v=y/h, u=x/w
    const n=noise[(shift+dySign*y)*w+start+stride*x]
    const m=noise[(shift+dySign*(h-1-y))*w+start+stride*x]
    const sx=Math.floor(x+w*.52*m)
    const sy=Math.floor(y+(thin?Math.sin(u*5)*.13+m*.8:n)*h)
    if(sx<2||sx>=w-2||sy<2||sy>=h-2)continue
    const id=sy*w+sx, d=z[id]
    if(!d)continue
    const edge=sat(Math.min(u,1-u,v,1-v)*15)
    const body=d+(flat?1.6:1.1)*n
    const density=sat(body*(flat?2.7:5.6))
    const floor=sat((.92-v+n*.38)*(flat?8:15))
    const dx=(z[id+2]-z[id-2])*w*.027
    const dy=(z[id+2*w]-z[id-2*w])*h*.032
    const light=sat(.46+.4*dx+.55*dy)
    const highlight=sat((.86-v)*1.26+.39*(light-.42)+n)
    const value=flat ? .47+.55*highlight+n*1.4:highlight
    const opacity=thin ? .42*sat(.24+n*8+Math.sin(88*v+1.6*Math.sin(7*u))*m*4):1
    const p=i*4
    pixels[p]=105+165*value
    pixels[p+1]=131+135*value
    pixels[p+2]=168+89*value
    pixels[p+3]=255*edge*floor*density*opacity
  }
}

function makeAtlas(THREE,low){
  const w=low?192:384, h=w/2, canvas=document.createElement('canvas')
  canvas.width=canvas.height=w*2
  const ctx=canvas.getContext('2d')
  if(!ctx)throw Error('Cloud textures unavailable')
  const noise=turbulence(w,h,random(31257))
  for(let i=0;i<8;i++){
    const tile=ctx.createImageData(w,h)
    paintTile(tile.data,w,h,i,noise)
    ctx.putImageData(tile,i%2*w,Math.floor(i/2)*h)
  }
  const texture=new THREE.CanvasTexture(canvas)
  texture.colorSpace=THREE.SRGBColorSpace
  return texture
}

function decksFor(data){
  return (data?.clouds||[]).filter(l=>Object.hasOwn(coverage,l.cover)&&
    Number.isFinite(l.baseFt)&&l.baseFt>0&&l.baseFt<=65000)
    .sort((a,b)=>a.baseFt-b.baseFt).slice(0,4)
}

// World units are kilometres. Each card is fixed in 3D and faces the origin,
// so stereo eyes and head roll see a common scene. No per-frame lookAt calls.
function layout(decks,station,low){
  const cards=[]
  let previous=0
  for(const layer of decks){
    const base=layer.baseFt*.0003048
    const rand=random(seedOf(station+':'+layer.baseFt))
    const amount=coverage[layer.cover]
    // Higher reports describe cumulative sky cover. Leave room for gaps
    // instead of adding a second full broken deck above an existing one.
    const density=Math.max(.12,(amount-previous*.83)/(1-previous*.83))
    previous=Math.max(previous,amount)
    const high=base>5, sheet=layer.cover==='OVC', tower=layer.type==='CB'||layer.type==='TCU'
    // A closed underside behind the soft banks fills any OVC gaps.
    if(sheet)cards.push({base,cap:true,range:150})
    const rings=[[3,27],[8,18],[14,13],[25,10],[39,8],[55,6],[73,4]]
    for(const [elevation,slots] of rings){
      const count=Math.max(1,Math.round(slots*(.06+1.14*density)*(low ? .78:1)))
      const start=rand()*tau
      for(let i=0;i<count;i++){
        const a=start+tau*(i+(rand()-.5)*.53)/count
        const angle=(elevation+(rand()-.5)*Math.min(16,elevation*.69))*rad
        const distance=Math.min(72,base/Math.tan(angle))
        const range=Math.hypot(distance,base)
        const pitch=Math.atan2(base,distance)
        const scale=Math.min(1,(elevation+3)/20)
        const width=range*(.37+rand()*.71)*scale*(sheet?1.90:1)*(low?1.15:1)
        const flat=sheet||elevation>=39
        const tile=high&&!sheet&&rand()<.67?7:flat?4+Math.floor(rand()*3):Math.floor(rand()*4)
        const ratio=flat ? .49:tower ? .88:high ? .14:.23+rand()*.24
        const rise=width*ratio
        const alpha=(high ? .67:.99)*(sheet?1:(.65+.35*scale)*(.84+rand()*.16))
        cards.push({a,pitch,distance,base,range,width,rise,tile,alpha,flip:rand()<.5})
      }
    }
  }
  return cards.sort((a,b)=>b.range-a.range)
}
function geometryFor(THREE,cards){
  const pos=[],uv=[],color=[],indices=[]
  for(const {a,pitch,distance,base,width,rise,tile,alpha,flip,cap} of cards){
    const i=pos.length/3
    indices.push(i,i+1,i+2,i,i+2,i+3)
    if(cap){
      const d=86
      pos.push(-d,base,-d, d,base,-d, d,base,d, -d,base,d)
      uv.push(.17,.335, .33,.335, .33,.38, .17,.38)
      for(let j=0;j<4;j++)color.push(.73,.79,.85,1)
      continue
    }
    const sa=Math.sin(a),ca=Math.cos(a),sp=Math.sin(pitch),cp=Math.cos(pitch)
    for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
      const x=(u-.5)*width, y=(v-.12)*rise
      const r=distance-y*sp
      pos.push(sa*r+ca*x, Math.max(.001,base+y*cp), -ca*r+sa*x)
      uv.push((tile%2+(flip?1-u:u))/2,(3-Math.floor(tile/2)+v)/4)
      color.push(1,1,1,alpha)
    }
  }
  const geo=new THREE.BufferGeometry()
  for(const [name,values,size] of [['position',pos,3],['uv',uv,2],['color',color,4]])
    geo.setAttribute(name,new THREE.Float32BufferAttribute(values,size))
  geo.setIndex(indices)
  return geo
}

export function createClouds(THREE,parent){
  let key='',mesh,quality,last=0,driftX=0,driftZ=0,dx=0,dz=0,speed=0,limit=0
  function dispose(){
    if(mesh){
      parent.remove(mesh)
      mesh.geometry.dispose()
      mesh.material.map.dispose()
      mesh.material.dispose()
      mesh=null
    }
    key='';last=driftX=driftZ=0
  }
  function update(data,level='normal'){
    const decks=level==='off'?[]:decksFor(data)
    if(!decks.length){dispose();return 0}
    const dir=data.windDir
    speed=Number.isFinite(dir)&&data.windKt>0&&!data.windVariable?
      Math.min(80,data.windKt)*.000514444:0
    dx=speed?-Math.sin(dir*rad):0
    dz=speed?Math.cos(dir*rad):0
    limit=decks[0].baseFt*.0003048*.42
    const next=JSON.stringify([level,data.station,decks.map(l=>[l.baseFt,l.cover,l.type])])
    if(next===key)return decks.length
    const low=level==='low'
    if(mesh&&quality!==level)dispose()
    const map=mesh?mesh.material.map:makeAtlas(THREE,low)
    const geo=geometryFor(THREE,layout(decks,data.station||'GPS',low))
    if(!mesh){
      const material=new THREE.MeshBasicMaterial({
        map,vertexColors:true,transparent:true,
        depthWrite:false,toneMapped:false,fog:false
      })
      mesh=new THREE.Mesh(geo,material)
      mesh.name='Simulated METAR cloud decks'
      parent.add(mesh)
    }else{
      mesh.geometry.dispose();mesh.geometry=geo
    }
    mesh.position.set(0,0,0)
    last=driftX=driftZ=0
    key=next;quality=level
    return decks.length
  }
  function tick(timeMs,animate){
    if(!mesh)return
    const dt=last?Math.max(0,Math.min(.1,(timeMs-last)/1000)):0
    last=timeMs
    if(!animate||!speed||!Number.isFinite(dt)||!dt)return
    driftX+=dt*speed*dx;driftZ+=dt*speed*dz
    // Keep the field centred on the observer without a visible loop seam.
    mesh.position.set(limit*Math.tanh(driftX/limit),0,limit*Math.tanh(driftZ/limit))
  }
  return {update,tick,dispose}
}
