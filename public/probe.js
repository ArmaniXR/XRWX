// Screen-space targeting for an object-fit:cover camera or a local example.
// The input is always the source media, never the HUD or the A-Frame scene.
import {analyzeTarget} from './vision.js'
import {rankGenera} from './genus.js'
import {cameraAxes} from './goes.js'

const size=128
const rad=Math.PI/180
const unknown=(label,detail)=>({kind:'unknown',label,detail,confidence:'none',mask:null,fraction:null})
const cameraWait=()=>unknown('Camera starting','Wait for a clear daylight view, then tap the sky again.')

// Square around the exact tapped ray. Reduce its size near an edge instead
// of moving the measurement to a different target or adding black pixels.
export function sampleBox(width,height,sourceW,sourceH,x=width/2,y=height/2){
  if(![width,height,sourceW,sourceH,x,y].every(Number.isFinite)||
    Math.min(width,height,sourceW,sourceH)<=0)return null
  const span=Math.min(256,Math.min(width,height)*.43,2*x,2*y,2*(width-x),2*(height-y))
  if(span<24)return null
  const ratio=Math.min(sourceW/width,sourceH/height)
  return {
    left:(sourceW+(2*x-width-span)*ratio)/2,
    top:(sourceH+(2*y-height-span)*ratio)/2,
    side:span*ratio,span
  }
}

// Use exactly the same camera axes as the satellite and horizon overlays.
export function sightline(pose,w,h,x,y){
  const {forward,right,up}=cameraAxes(pose)
  const scale=2*Math.tan(pose.hfov*rad/2)/w
  const [e,n,z]=forward.map((v,i)=>v+scale*((x-w/2)*right[i]+(h/2-y)*up[i]))
  const elevation=Math.atan2(z,Math.hypot(e,n))/rad
  return {elevation,azimuth:Math.abs(elevation)>87?null:(360+Math.atan2(e,n)/rad)%360}
}

export function paintCloudMask(canvas,mask){
  const c=canvas.getContext('2d')
  if(!c)return
  if(!mask){c.clearRect(0,0,size,size);return}
  const image=c.createImageData(size,size)
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue
    const edge=(i%size&&!mask[i-1])||(i%size!==size-1&&!mask[i+1])||
      (i>=size&&!mask[i-size])||(i<mask.length-size&&!mask[i+size])
    const j=i*4
    image.data[j]=109;image.data[j+1]=255;image.data[j+2]=139
    image.data[j+3]=edge?236:36
  }
  c.putImageData(image,0,0)
}

export function makeProbe(){
  let buffer,ctx,next=0,period=500
  function sample(source,w,h,x=w/2,y=h/2,pose=null,inspect=false,data=null){
    const camera=source.videoWidth!=null
    const sw=camera?source.videoWidth:source.naturalWidth
    const sh=camera?source.videoHeight:source.naturalHeight
    if(!sw||!sh||camera&&source.readyState<2)return cameraWait()
    const box=sampleBox(w,h,sw,sh,x,y)
    if(!box)return unknown('Too close to edge','Tap a little farther inside the image.')
    const direction=pose?sightline(pose,w,h,x,y):null
    if(direction&&direction.elevation<=0)return {
      ...unknown('Below horizon','Point above the horizon at an unobstructed patch of sky.'),direction,box
    }
    try{
      if(!buffer){
        buffer=document.createElement('canvas')
        buffer.width=buffer.height=size
        ctx=buffer.getContext('2d',{willReadFrequently:true})
      }
      ctx.drawImage(source,box.left,box.top,box.side,box.side,0,0,size,size)
      const pixels=ctx.getImageData(0,0,size,size)
      const result=analyzeTarget(pixels.data)
      const prediction=rankGenera(pixels.data,result,camera?data:null)
      // Keep an image only while the user is inspecting a tapped crop.
      return {...result,prediction,box,direction,pixels:inspect?pixels:null}
    }catch{
      return unknown('Image unavailable','Could not read this image. Check camera access and try again.')
    }finally{
      ctx?.clearRect(0,0,size,size)
    }
  }
  function tick(time,source,w,h,pose,data=null){
    if(time<next)return null
    const begin=performance.now()
    const result=sample(source,w,h,w/2,h/2,pose,false,data)
    // 2 Hz is sufficient for aiming. Back off if canvas readback is costly.
    period=performance.now()-begin>12?1000:500
    next=time+period
    return result
  }
  function reset(){
    if(buffer)buffer.width=0
    buffer=ctx=null;next=0;period=500
  }
  return {sample,tick,reset}
}

export const probability=rank=>rank?Math.round(rank.probability*100)+'%':''
export const coverage=result=>result.fraction==null?'':Math.round(result.fraction*100)+'%'

// The held preview exists only inside the result panel. The camera continues
// to preview behind it, while the sampler pauses until the panel is closed.
export function renderReading(result,{body,child,note,row,openGuide}){
  const {pixels,mask,direction,prediction}=result
  if(prediction){
    const ranks=child(body,'div',null,'scan-ranks')
    child(ranks,'small','Estimated probability · Top 3 of 10')
    for(const item of [prediction,...prediction.alternatives]){
      const b=child(ranks,'button')
      b.setAttribute('aria-label',item.name+', '+probability(item)+'. Open field guide')
      child(b,'span',item.name)
      child(b,'strong',probability(item))
      const bar=child(b,'i')
      bar.style.width=(100*item.probability)+'%'
      b.onclick=()=>openGuide(item.code)
    }
    note(prediction.evidence.join(' '))
  }
  if(pixels){
    const group=child(body,'div',null,'scan-reading')
    const photo=child(group,'div',null,'scan-photo')
    const crop=child(photo,'canvas')
    crop.width=crop.height=size
    crop.getContext('2d').putImageData(pixels,0,0)
    crop.setAttribute('aria-label','Inspected patch of sky')
    const read=child(group,'div',null,'scan-data')
    child(read,'small','Cloud pixels')
    child(read,'b',coverage(result)||'—')
    child(read,'span',mask?'of sampled area':'No estimate')
    if(mask&&result.fraction>0){
      const outline=child(photo,'canvas')
      outline.width=outline.height=size
      outline.setAttribute('aria-hidden','true')
      paintCloudMask(outline,mask)
      const toggle=child(read,'button','Hide mask')
      toggle.setAttribute('aria-pressed','true')
      toggle.onclick=()=>{
        outline.hidden=!outline.hidden
        toggle.setAttribute('aria-pressed',String(!outline.hidden))
        toggle.textContent=outline.hidden?'Show mask':'Hide mask'
      }
    }
  }
  if(prediction){
    child(body,'p','Tap a name for its field guide. Scores are uncalibrated estimates from the pattern at the center. Green shows likely cloud pixels across the square.','note')
  }else{
    note(result.detail)
    if(mask)note('The label describes the center. Green marks likely cloud pixels across the square.')
  }
  if(direction){
    const angle=Math.round(direction.elevation)+'° elevation'
    const head=direction.azimuth==null?'':String(Math.round(direction.azimuth)%360).padStart(3,'0')+'° · '
    row('View angle',head+angle)
  }
}
