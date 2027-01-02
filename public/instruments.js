import {cameraAxes} from './goes.js'

const mint='#73ff8e', ink='#062039', lightGreen='#95ffa9', tau=Math.PI*2, deg=Math.PI/180
export const wrap = a => ((a%360)+360)%360
export const bearing = a => ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(wrap(a)/22.5)%16]
export const delta = a => wrap(a+180)-180
export const clamp = (v,a,b)=>Math.max(a,Math.min(b,v))
export function groundRange(ft,pitch){
  if(!(ft>0 && pitch>=2 && pitch<=90))return null
  return .3048*ft/Math.tan(pitch*deg)
}
export const heightLabel=(ft,metric)=>ft==null?'—':Math.round(ft*(metric ? .3048 : 1)).toLocaleString('en-US')+(metric?' m':' ft')
export const rangeLabel=(m,metric)=>m==null?'—':(m/(metric?1000:1609.344)).toFixed(2)+(metric?' km':' mi')

export {phonePose} from './attitude.js'

function line(c,x,y,u,v){c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke()}
function circle(c,x,y,r,fill=false){c.beginPath();c.arc(x,y,r,0,tau);fill?c.fill():c.stroke()}
function box(c,x,y,w,h,r=9){c.beginPath();c.roundRect(x,y,w,h,r);c.fill();c.stroke()}
export function canvasSize(el){
  const w=el.clientWidth,h=el.clientHeight,k=Math.min(devicePixelRatio||1,2)
  if(el.width!==Math.round(w*k)||el.height!==Math.round(h*k)){
    el.width=Math.round(w*k);el.height=Math.round(h*k)
  }
  const c=el.getContext('2d')
  c.setTransform(k,0,0,k,0,0)
  return {c,w,h}
}
export function drawTape({c,w,h},heading){
  c.clearRect(0,0,w,h)
  c.save()
  c.textAlign='center';c.lineWidth=1.2;c.shadowColor='#001322ab';c.shadowBlur=4
  const start=Math.floor(heading/5)*5
  const dx=w/124
  for(let i=start-65;i<=start+65;i+=5){
    const x=w/2+(i-heading)*dx
    const big=i%15===0,dir=i%45===0
    c.strokeStyle=big?'white':'#ffffffbd'
    line(c,x,13,x,big?h*.52:h*.38)
    if(big){
      c.fillStyle=dir?mint:lightGreen
      c.font=(dir?'700 ':'500 ')+(h<48?10:12)+'px ui-monospace,monospace'
      c.fillText(dir?bearing(i):wrap(i),x,h-5)
    }
  }
  c.fillStyle=mint;c.beginPath();c.moveTo(w/2-5,5);c.lineTo(w/2+5,5);c.lineTo(w/2,13);c.fill()
  c.restore()
}
export function drawVane(canvas,heading,data) {
  const c=canvas.getContext('2d')
  c.save();c.clearRect(0,0,288,288);c.translate(144,144);c.scale(2,2)
  c.fillStyle='#041e37ba';circle(c,0,0,70,true)
  c.strokeStyle='#ffffff83';circle(c,0,0,70);c.strokeStyle='#ffffff42';circle(c,0,0,42)
  c.font='bold 14px system-ui';c.textBaseline='middle';c.textAlign='center'
  for(let i=0;i<360;i+=5){
    const a=(i-heading)*deg, x=Math.sin(a),y=-Math.cos(a)
    c.strokeStyle=i%30?'#ffffff6a':'#fff'
    line(c,x*66,y*66,x*(i%30?63:59),y*(i%30?63:59))
    if(i%90===0){c.fillStyle=i===0?mint:lightGreen;c.fillText(bearing(i),x*51,y*51)}
  }
  c.fillStyle=lightGreen;c.beginPath();c.moveTo(-4,-70);c.lineTo(0,-63);c.lineTo(4,-70);c.fill()
  if(data.windDir!=null&&data.windKt>0){
    // Shaft runs from the reported source toward the opposite bearing.
    c.rotate((data.windDir-heading)*deg);c.strokeStyle=c.fillStyle=mint;c.lineWidth=3;c.lineCap='round'
    line(c,0,-36,0,32);line(c,-7,25,0,35);line(c,7,25,0,35)
    let n=Math.round(data.windKt/5)*5,j=-36
    c.lineWidth=2.5
    while(n>=50&&j<-5){
      c.beginPath();c.moveTo(0,j);c.lineTo(16,j-5);c.lineTo(0,j+8);c.fill();n-=50;j+=10
    }
    for(;n>=5&&j<-3;n-=10,j+=6)line(c,0,j,n>=10?15:8,j-(n>=10?6:3))
  }else if(data.windKt===0){c.strokeStyle=mint;circle(c,0,0,8)}
  c.fillStyle=lightGreen;circle(c,0,0,3,true);c.restore()
}

function elevation(c,w,h,pose,compact,rose){
  const span=Math.min(h*.51,440), center=h/2
  const f=w/2/Math.tan(pose.hfov*deg/2),pitch=pose.pitch
  const step=f*deg>12?1:2
  const x=w-(compact?9:29)
  c.save();c.textAlign='right';c.textBaseline='middle';c.shadowColor='#001426';c.shadowBlur=3
  for(let i=-90;i<=90;i+=step){
    if(Math.abs(pitch-i)>85)continue
    const d=Math.tan((pitch-i)*deg)*f, big=i%(step*5)===0
    if(Math.abs(d)>span/2||Math.abs(d)<20)continue
    if(rose){
      const sky=rose.sky(x-16,center+d)
      if(sky<0&&sky>-(compact?38:50))continue
    }
    c.globalAlpha=clamp((span/2-Math.abs(d))/35,0,1);c.strokeStyle=lightGreen
    c.lineWidth=big?3:2;c.strokeStyle='#001d28a0'
    line(c,x,center+d,x-(big?16:7),center+d)
    c.lineWidth=big?1.6:1;c.strokeStyle=mint
    line(c,x,center+d,x-(big?16:7),center+d)
    if(big){
      c.font='600 '+(compact?11:13)+'px ui-monospace,monospace'
      c.fillStyle='#032c23'
      c.fillText(i+'°',x-21,center+d+1)
      c.fillStyle=lightGreen
      c.fillText(i+'°',x-21,center+d)
    }
  }
  c.globalAlpha=1;c.shadowBlur=0;c.fillStyle=ink;c.strokeStyle=mint
  const width=compact?49:62
  box(c,x-width,center-15,width,30,7)
  c.fillStyle=mint;c.font='bold '+(compact?13:15)+'px ui-monospace,monospace'
  c.textAlign='center';c.fillText(Math.round(pitch)+'°',x-width/2,center+1)
  c.restore()
}

// Rotated image coordinates. The zero-elevation ray projects to y=f*tan(pitch)
// and azimuths spread out toward the edges in a rectilinear camera.
export function horizonPlane(w,h,pose){
  const f=w/2/Math.tan(pose.hfov*deg/2), p=clamp(pose.pitch,-89.999,89.999)*deg
  const angle=pose.roll*deg, sin=Math.sin(angle),cos=Math.cos(angle), y=f*Math.tan(p)
  const scale=f/Math.cos(p)
  return {y,angle,scale,
    x(az){const a=delta(az-pose.heading);return Math.abs(a)<89.99 ? scale*Math.tan(a*deg) : null},
    sky(x1,y1){return y+(x1-w/2)*sin-(y1-h/2)*cos}
  }
}
function drawHorizon(c,w,h,pose,plane,showRose,front,xr){
  const {y,angle,x,scale}=plane, span=Math.hypot(w,h)/2
  if(Math.abs(y)>span+64)return
  const small=h<510||w<680, height=xr?48:small?31:41
  c.save()
  c.translate(w/2,h/2);c.rotate(angle);c.translate(0,y)
  if(showRose){
    const viewAngle=Math.atan(span/scale)/deg
    const left=pose.heading-viewAngle,right=pose.heading+viewAngle
    const from=Math.round(left/22.5), to=Math.round(right/22.5)
    // Align all dividers at the half-way angles between 16 compass points.
    for(let i=from;i<=to;i++){
      const center=i*22.5, start=x(Math.max(left,center-11.25)), end=x(Math.min(right,center+11.25))
      const active=Math.abs(center-pose.heading)<=11.25
      c.fillStyle=active?'#033e2dba':i%2?'#031e2c98':'#021e20ac'
      c.fillRect(start,0,end-start,height)
      c.strokeStyle=active?'#8dffa7cc':'#baffd660';c.lineWidth=1
      line(c,start,0,start,height);line(c,start,height,end,height)
      const cx=x(center)
      if(cx===null||Math.abs(cx)>span)continue
      c.textBaseline='middle';c.textAlign='center'
      c.font='bold '+(xr?20:small?13:16)+'px ui-monospace,Menlo,monospace'
      c.fillStyle=active?'#adffb9':mint
      c.shadowColor='#001e0b';c.shadowBlur=3
      c.fillText(bearing(center),cx,height*.6)
      c.shadowBlur=0
    }
    for(let a=Math.ceil(left/2.5)*2.5;a<=right;a+=2.5){
      const major=a%22.5===0
      c.strokeStyle=major?lightGreen:'#adffc7a0';c.lineWidth=major?2:1
      line(c,x(a),0,x(a),major?9:a%5===0?6:3)
    }
    c.lineWidth=3;c.strokeStyle='#02231291';line(c,-span,0,span,0)
    c.lineWidth=1.5;c.strokeStyle=mint;line(c,-span,0,span,0)
    c.fillStyle=mint;c.beginPath();c.moveTo(-6,-9);c.lineTo(6,-9);c.lineTo(0,-1);c.fill()
  }
  if(front){
    // Draw the angular extent of the selected polyline on the horizon. Work
    // in unwrapped bearings so a sector across north cannot jump behind us.
    const {points,color}=front
    c.strokeStyle=color;c.lineWidth=xr?7:4;c.lineCap='round'
    c.shadowColor='#011c2f';c.shadowBlur=5
    const limit=Math.atan(span/scale)/deg
    let prev
    for(const [east,north] of points){
      const a=delta(Math.atan2(east,north)/deg-pose.heading)
      if(prev!=null){
        const end=prev+delta(a-prev)
        const lo=Math.max(-limit,Math.min(prev,end)),hi=Math.min(limit,Math.max(prev,end))
        if(hi>lo)line(c,x(pose.heading+lo),-3,x(pose.heading+hi),-3)
      }
      prev=a
    }
    const mark=x(front.bearing)
    if(mark!=null&&Math.abs(mark)<span){
      c.fillStyle=color;c.beginPath();c.moveTo(mark,-4);c.lineTo(mark-7,-17);c.lineTo(mark+7,-17);c.fill()
      c.font='bold '+(xr?19:small?11:14)+'px ui-monospace,monospace'
      c.textAlign='center';c.textBaseline='middle'
      const tw=c.measureText(front.label).width+20
      // Offset a near-level label to leave the reticle unobstructed.
      const room=Math.max(0,w/2-tw/2-10)
      const crowded=Math.abs(y-32)<48&&Math.abs(mark)<tw/2+36
      const left=mark<0?-1:1
      const tx=clamp(crowded?left*(tw/2+40):mark,-room,room)
      const ty=crowded&&Math.abs(tx)<tw/2+36?-y-54:-32
      if(Math.abs(mark)<=w/2+4){
        c.fillStyle='#041b2aee';c.lineWidth=1
        if(tx!==mark||ty!==-32)line(c,mark,-16,tx,ty)
        box(c,tx-tw/2,ty-14,tw,27,7)
        c.fillStyle='#f5fffa';c.fillText(front.label,tx,ty)
      }
    }
  }
  c.restore()
}

// A single wind report cannot give a 3D wind field. Project its horizontal
// vector onto the screen at different viewing rays and animate at a visual scale.
export function windVector(pose,from){
  const {forward,right,up}=cameraAxes(pose)
  const a=(from+180)*deg, dot=v=>Math.sin(a)*v[0]+Math.cos(a)*v[1]
  return {x:dot(right),y:-dot(up),z:dot(forward)}
}
const particles=Array.from({length:300},()=>[Math.random(),Math.random(),Math.random()])
function streams(c,w,h,pose,data,t,plane,xr){
  if(!data.windKt||data.windDir==null)return
  const v=windVector(pose,data.windDir)
  const n=clamp(Math.round(w*h/5700),58,300)
  const speed=clamp(data.windKt/14,.2,3), f=w/2/Math.tan(pose.hfov*deg/2)
  c.save();c.lineCap='round'
  for(let i=0;i<n;i++){
    const [a,b,d]=particles[i], phase=(d*19+t*speed*(.17+d*.19))%1
    const scale=Math.min(w,h)*(.24+d*.45)
    const dx=v.x-v.z*(a-.5)*w/f,dy=v.y-v.z*(b-.5)*h/f
    const x=wrapCoord(a+(phase-.5)*scale*dx/w)*w,y=wrapCoord(b+(phase-.5)*scale*dy/h)*h
    const len=(.3+d)*clamp(Math.min(w,h)/30,11,34),ux=len*dx,uy=len*dy
    // Both endpoints must be above zero elevation, including during roll.
    const room=Math.min(plane.sky(x,y),plane.sky(x-ux,y-uy))
    const clear=clamp((room-16)/Math.min(90,h*.12),0,1)
    const bottom=xr?1:clamp((h-Math.max(y,y-uy)-Math.min(h*.18,126))/(h*.12),0,1)
    if(!clear||!bottom)continue
    c.globalAlpha=Math.sin(phase*Math.PI)*(.5+d*.5)*clear*bottom
    c.strokeStyle='#00435655';c.lineWidth=1.8+d;line(c,x,y,x-ux,y-uy)
    const grad=c.createLinearGradient(x,y,x-ux,y-uy)
    grad.addColorStop(0,'#d4ffdd');grad.addColorStop(.3,'#73ff8e');grad.addColorStop(1,'#88ff9900')
    c.strokeStyle=grad;c.lineWidth=.8+d;line(c,x,y,x-ux,y-uy)
    c.fillStyle='#baffc6';circle(c,x,y,.6+d,true)
  }
  c.restore()
}
function wrapCoord(a){return a-Math.floor(a)}

// A horizontal patch in east/north/up metres. Its center follows the
// sightline, but individual grid lines stay anchored to the ground. Both
// the phone and A-Frame's directional XR surface use this same projection.
export function baseProjection(w,h,pose,ft){
  const distance=groundRange(ft,pose.pitch)
  if(distance==null||!Number.isFinite(distance)||!Number.isFinite(ft)||
    !(w>0&&h>0&&pose.hfov>0&&pose.hfov<180))return null
  const {forward,right,up}=cameraAxes(pose)
  const focal=w/2/Math.tan(pose.hfov*deg/2)
  const altitude=.3048*ft, slant=Math.hypot(distance,altitude)
  const east=forward[0]*slant,north=forward[1]*slant
  // Keep even the closest corner in front of the observer on wide XR views.
  const half=slant*Math.min(.38,.31*Math.min(w,h)/focal)
  // Use a 1/2/5 metre scale so cells remain distinguishable as range changes.
  const ideal=half/5, unit=10**Math.floor(Math.log10(ideal))
  const step=unit*(ideal/unit<1.5?1:ideal/unit<3.3?2:ideal/unit<7?5:10)
  function project(e,n){
    const dot=v=>e*v[0]+n*v[1]+altitude*v[2]
    const scale=focal/dot(forward)
    return [w/2+scale*dot(right),h/2-scale*dot(up)]
  }
  return {distance,east,north,half,step,project}
}

export function baseLayer(state){
  const selected=state.data.clouds[state.selected]
  return selected?.baseFt>0?selected:state.manualBase
}

function baseMesh(c,w,h,pose,state,xr,layer,plane){
  const {scanning}=state
  const mesh=baseProjection(w,h,pose,layer?.baseFt)
  if(!mesh)return
  const {east,north,half,step,project}=mesh
  c.save()
  // Leave a clear window through the grid at the center of the reticle.
  c.beginPath();c.rect(0,0,w,h)
  const radius=xr?12:w<700?19:25
  c.moveTo(w/2+radius,h/2);c.arc(w/2,h/2,radius,0,tau)
  c.clip('evenodd')
  c.beginPath()
  c.moveTo(...project(east-half,north-half))
  c.lineTo(...project(east+half,north-half))
  c.lineTo(...project(east+half,north+half))
  c.lineTo(...project(east-half,north+half))
  c.closePath()
  const alpha=(scanning ? .56 : 1)*clamp(pose.pitch/6,.38,1)
  c.globalAlpha=alpha;c.fillStyle='#08835e21';c.fill()
  function stroke(a,b,offset){
    const fade=c.createLinearGradient(...a,...b)
    fade.addColorStop(0,'#8affa700');fade.addColorStop(.18,'#9cffad')
    fade.addColorStop(.82,'#9cffad');fade.addColorStop(1,'#8affa700')
    const strength=alpha*clamp((1-Math.abs(offset)/half)*3.5,0,1)
    c.globalAlpha=strength*.32;c.lineWidth=xr?3:2.1;c.strokeStyle='#013737'
    line(c,...a,...b)
    c.globalAlpha=strength*.72;c.lineWidth=xr?1.6:1;c.strokeStyle=fade
    c.stroke()
  }
  for(let e=step*Math.ceil((east-half)/step);e<east+half;e+=step)
    stroke(project(e,north-half),project(e,north+half),e-east)
  for(let n=step*Math.ceil((north-half)/step);n<north+half;n+=step)
    stroke(project(east-half,n),project(east+half,n),n-north)
  c.restore()
  // Immersive mode already has a stereo, head-relative instrument readout.
  if(!xr)baseReadout(c,w,h,state,layer,mesh.distance,plane)
}

function baseReadout(c,w,h,state,layer,distance,plane){
  const {data,metric,layers,scanning}=state
  const source=layer.manual?'SET':layer.estimated?'EST':data.demo?'DEMO':data.station||'OBS'
  const small=w<700||h<500, mobile=w<=880&&h>500
  const top=(mobile?(h<=710?184:198):h<=500?70:124)+(layers.alerts?36:0)
  const frame=scanning?Math.min(128,.215*Math.min(w,h)):0
  const bh=small?26:31
  const gap=Math.max(frame+bh/2+5,Math.min(h*.14,small?81:105))
  let y=Math.min(h/2-43,Math.max(top+bh/2,h/2-gap))
  // Reserve room for the elevation tape and the vane, including its raised
  // position when the horizon is close to the center of the screen.
  const left=layers.wind&&mobile&&w<491?90:10
  const right=small?63:100
  let width=Math.min(small?206:247,w-left-right)
  if(width<145||y<bh/2)return
  let x=clamp((w-width)/2,left,w-width-right)
  let compact=false
  if(layers.horizon){
    // At steep roll, slide the readout onto the sky side of the rose.
    // Prefer a shorter readout to painting over a compass sector.
    const side=Math.sin(plane.angle), vertical=Math.abs(Math.cos(plane.angle))
    const clear=()=>{
      const center=plane.sky(x+width/2,y)
      const span=(width*Math.abs(side)+bh*vertical)/2
      return center-span>10||center+span<-(small?37:47)
    }
    const bottom=mobile?h-(h<=710?146:170):h-(h<=500?74:134)
    if(!clear()&&!layers.range&&Math.cos(plane.angle)<0&&
      h-y+bh/2<bottom-(scanning?58:0)-(layers.goes?40:0)-(layers.fronts?40:0))y=h-y
    if(!clear()){
      x=side>0?w-right-width:left
      if(!clear()){
        compact=true
        width=133
        x=side>0?w-right-width:left
        if(!clear())return
      }
    }
  }
  c.save()
  c.fillStyle='#041e2dec';c.strokeStyle='#83ff9cba';c.lineWidth=1
  box(c,x,y-bh/2,width,bh,8)
  if(compact)width/=.71
  c.textAlign='center';c.textBaseline='middle'
  c.font='600 '+(small?10:12)+'px ui-monospace,monospace'
  c.fillStyle=layer.manual||layer.estimated?'#ffe2a6':'#c7ebd8'
  c.fillText(source,x+width*.115,y+1,width*.17)
  c.strokeStyle='#b5ffd45c'
  line(c,x+width*.23,y-6,x+width*.23,y+6)
  c.fillStyle=lightGreen
  c.font='bold '+(small?13:16)+'px system-ui'
  c.fillText(heightLabel(layer.baseFt,metric),x+width*.405,y,width*.30)
  c.font='600 '+(small?10:12)+'px ui-monospace,monospace'
  c.fillText('AGL',x+width*.62,y+1,width*.11)
  c.fillStyle='#edfff4'
  if(!compact)c.fillText('↔ '+rangeLabel(distance,metric),x+width*.835,y+1,width*.28)
  c.restore()
}

// Project a sparse sky coordinate net for remote observation. No cloud
// photograph is mixed into a remote station's live weather or GOES image.
let gridCache
function drawGrid(c,w,h,pose){
  const key=[w,h,pose.heading,pose.pitch,pose.roll,pose.hfov].join()
  if(gridCache?.key!==key){
    const canvas=gridCache?.canvas||document.createElement('canvas')
    canvas.width=w;canvas.height=h
    grid(canvas.getContext('2d'),w,h,pose)
    gridCache={key,canvas}
  }
  c.drawImage(gridCache.canvas,0,0)
}
function grid(c,w,h,pose){
  const f=w/2/Math.tan(pose.hfov*deg/2)
  const {forward,right,up}=cameraAxes(pose)
  function ray(az,el){
    const a=az*deg,b=el*deg
    const x=Math.cos(b)*Math.sin(a),y=Math.cos(b)*Math.cos(a),z=Math.sin(b)
    const dot=v=>v[0]*x+v[1]*y+v[2]*z
    const depth=dot(forward)
    return depth>.22?[w/2+f*dot(right)/depth,h/2-f*dot(up)/depth]:null
  }
  function arc(start,end,point){
    c.beginPath()
    let pen=false
    for(let i=start;i<=end;i+=3){
      const p=point(i)
      if(p)c[pen?'lineTo':'moveTo'](...p)
      pen=!!p
    }
    c.stroke()
  }
  c.save()
  c.strokeStyle='#8ce9c52d';c.lineWidth=1
  for(let az=0;az<360;az+=15)arc(-90,90,el=>ray(az,el))
  for(let el=-75;el<90;el+=15){
    c.strokeStyle=el===0?'#89ffc6b5':'#8ce9c52d'
    arc(0,360,az=>ray(az,el))
  }
  c.restore()
}
export function drawSky(c,w,h,pose,state,xr=false,showGrid=false){
  const {data,layers,goes,animate}=state
  const layer=baseLayer(state),base=layer?.baseFt
  c.save()
  if(layers.goes)goes.draw(c,w,h,pose,state.plane||base*.3048)
  if(showGrid)drawGrid(c,w,h,pose)
  const plane=horizonPlane(w,h,pose)
  if(layers.wind)streams(c,w,h,pose,data,animate?performance.now()/1000:0,plane,xr)
  if(layers.cloud)baseMesh(c,w,h,pose,state,xr,layer,plane)
  const front=layers.fronts&&state.front
  if(layers.horizon||front)drawHorizon(c,w,h,pose,plane,layers.horizon,front,xr)
  if(!xr){
    elevation(c,w,h,pose,w<700||h<500,layers.horizon&&plane)
    c.translate(w/2,h/2);c.shadowColor='#082741a8';c.shadowBlur=4
    const r=w<700?15:21
    for(const [color,width] of [['#012a1dcc',3.8],[mint,1.9]]){
      c.strokeStyle=color;c.lineWidth=width
      for(let i=0;i<4;i++){
        c.rotate(tau/4);line(c,0,r-5,0,r+9)
        c.beginPath();c.arc(0,0,r,.19,1.38);c.stroke()
      }
    }
    c.fillStyle=ink;circle(c,0,0,4,true)
    c.fillStyle=mint;circle(c,0,0,2.6,true)
  }
  c.restore()
}
