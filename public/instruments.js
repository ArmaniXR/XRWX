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

// Device coordinates to an east/north/up basis, along the back lens (-Z).
// Heading is undefined at the zenith. Keep the last horizontal bearing then.
export function phonePose(event,screenAngle=0,last=0) {
  const {alpha,beta,gamma,webkitCompassHeading:compass}=event
  if(![beta,gamma].every(Number.isFinite))return null
  const a=(alpha||0)*deg,b=beta*deg,g=gamma*deg
  const x=-Math.cos(a)*Math.sin(g)-Math.sin(a)*Math.sin(b)*Math.cos(g)
  const y=-Math.sin(a)*Math.sin(g)+Math.cos(a)*Math.sin(b)*Math.cos(g)
  const z=-Math.cos(b)*Math.cos(g)
  const absolute=Number.isFinite(compass)&&compass>=0
  const yaw=absolute?compass:Math.atan2(x,y)/deg
  return {heading:Math.abs(z)>.9995?last:wrap(yaw),
    pitch:Math.asin(clamp(z,-1,1))/deg,
    roll:delta(Math.atan2(Math.cos(b)*Math.sin(g),Math.sin(b))/deg-screenAngle),
    reference:absolute?'Device compass':event.absolute&&alpha!=null?'Absolute':'Relative'}
}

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

function elevation(c,w,h,pose,compact){
  const span=Math.min(h*.51,440), center=h/2
  const f=w/2/Math.tan(pose.hfov*deg/2),pitch=pose.pitch
  const step=f*deg>12?1:2
  const x=w-(compact?9:29)
  c.save();c.textAlign='right';c.textBaseline='middle';c.shadowColor='#001426';c.shadowBlur=3
  for(let i=-90;i<=90;i+=step){
    if(Math.abs(pitch-i)>85)continue
    const d=Math.tan((pitch-i)*deg)*f, big=i%(step*5)===0
    if(Math.abs(d)>span/2||Math.abs(d)<20)continue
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

// A single wind report cannot give a 3D wind field. Project its horizontal
// vector onto the screen at different viewing rays and animate at a visual scale.
export function windVector(pose,from){
  const {forward,right,up}=cameraAxes(pose)
  const a=(from+180)*deg, dot=v=>Math.sin(a)*v[0]+Math.cos(a)*v[1]
  return {x:dot(right),y:-dot(up),z:dot(forward)}
}
const particles=Array.from({length:300},()=>[Math.random(),Math.random(),Math.random()])
function streams(c,w,h,pose,data,t){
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
    c.globalAlpha=Math.sin(phase*Math.PI)*(.5+d*.5)
    c.strokeStyle='#00435655';c.lineWidth=1.8+d;line(c,x,y,x-ux,y-uy)
    const grad=c.createLinearGradient(x,y,x-ux,y-uy)
    grad.addColorStop(0,'#d4ffdd');grad.addColorStop(.3,'#73ff8e');grad.addColorStop(1,'#88ff9900')
    c.strokeStyle=grad;c.lineWidth=.8+d;line(c,x,y,x-ux,y-uy)
    c.fillStyle='#baffc6';circle(c,x,y,.6+d,true)
  }
  c.restore()
}
function wrapCoord(a){return a-Math.floor(a)}

// Label each deck at its intersection with the original one-mile reference
// cylinder. These are reference angles, not detections at a specific bearing.
function labels(c,w,h,pose,layers,metric,selected,xr,flags){
  const small=w<700||h<480,s=small ? .82 : 1
  const f=w/2/Math.tan(pose.hfov*deg/2), mid=h/2
  const candidates=layers.map((l,i)=>({l,i})).filter(({l})=>l.baseFt>0)
  const ordered=candidates.sort((a,b)=>Number(b.i===selected)-Number(a.i===selected))
  const done=[]
  for(const {l,i} of ordered){
    const angle=Math.atan2(l.baseFt,5280)-pose.pitch*deg
    if(Math.abs(angle)>Math.PI/2)continue
    const offset=-Math.tan(angle)*f
    const right=(i%2===1), sign=right?1:-1
    const lx=w*(right ? .69 : .31)
    const ax=w/2+sign*(small ? .072 : .126)*w
    const roll=pose.roll*deg
    const x=w/2+(ax-w/2)*Math.cos(roll)-offset*Math.sin(roll)
    const y=mid+offset*Math.cos(roll)+(ax-w/2)*Math.sin(roll)
    if(y<0||y>h||x<0||x>w)continue
    const text=heightLabel(l.baseFt,metric)
    const typ=l.type||l.name
    const size=small?133:161, bh=small?46:54
    const top=xr?65:(h<501?78:w<=880?Math.min(202,h*.31):h<680?120:145)+(flags.alerts?32:0)
    const bottom=xr?h-65:h-(h<501?73:w<=880?(h<=710?142:165):140)-(flags.goes?46:0)
    if(bottom-top<bh)continue
    let cy=clamp(y+sign*(small?-40:-52),top+bh/2,bottom-bh/2)
    let cx=clamp(lx,size/2+10,w-size/2-10)
    if(small&&Math.abs(cy-mid)<72)cy=clamp(mid-sign*78,top+bh/2,bottom-bh/2)
    if(done.some(p=>Math.abs(cy-p.cy)<bh+8&&Math.abs(cx-p.cx)<size+7))continue
    if(small&&Math.abs(cy-mid)<43)continue
    if(small&&flags.range&&cy>mid&&cy<mid+91)cy=Math.min(bottom-bh/2,mid+97)
    done.push({cx,cy})
    c.save();c.strokeStyle='#ffffffdb';c.lineWidth=1.2;c.shadowColor='#00243c';c.shadowBlur=4
    const left=cx-size/2, end=cx-sign*(size/2-18)
    c.beginPath();c.moveTo(x,y);c.lineTo(end,cy);c.lineTo(cx,cy);c.stroke()
    c.fillStyle=mint;circle(c,x,y,3.4,true);circle(c,x,y,6.4)
    c.shadowBlur=0;c.fillStyle='#051e34e0';c.strokeStyle=i===selected?'#83ff9cdb':'#daeaff6b'
    box(c,left,cy-bh/2,size,bh,11)
    c.textBaseline='middle';c.textAlign='left';c.fillStyle=mint
    const sx=left+22*s
    c.strokeStyle=mint;c.lineWidth=1.6;circle(c,sx,cy,9*s)
    c.beginPath();c.moveTo(sx,cy);c.arc(sx,cy,8.7*s,-tau/4,tau*((({FEW:.25,SCT:.5,BKN:.75,OVC:1})[l.cover]||0)-.25));c.fill()
    c.font='bold '+(small?13:16)+'px system-ui';c.fillStyle=lightGreen;c.fillText(text,left+42*s,cy-9*s,size-48*s)
    c.fillStyle='#caffcc';c.font='500 '+(small?10:12)+'px system-ui';c.fillText(l.cover+' · '+typ,left+42*s,cy+10*s,size-48*s)
    c.restore()
  }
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
  const {data,layers,goes,metric,selected,animate}=state
  const base=data.clouds[selected]?.baseFt
  c.save()
  if(layers.goes)goes.draw(c,w,h,pose,state.plane||base*.3048)
  if(showGrid)drawGrid(c,w,h,pose)
  if(layers.wind)streams(c,w,h,pose,data,animate?performance.now()/1000:0)
  if(layers.cloud)labels(c,w,h,pose,data.clouds,metric,selected,xr,layers)
  if(!xr){
    elevation(c,w,h,pose,w<700||h<500)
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
