import {mountWorld} from './world.js'
import {locationCountdown} from './location.js'
import {appendGuide,xrGuide,guideImage,guideHint,guideEntries} from './guide.js'
import {createBoundaries} from './boundaries.js'
import {getWeather,demoWeather} from './weather.js'
import {weatherFeed,displayWeather,foregroundGPS} from './live.js'
import {createGoes} from './goes.js'
import {detectXR,startXR} from './xr.js'
import {makeProbe,paintCloudMask,probability,renderReading} from './probe.js'
import {appendForecast,appendWarnings} from './charts.js'
import {clamp,wrap,delta,bearing,baseLayer,heightLabel,rangeLabel,groundRange,phonePose,drawSky,drawTape,drawVane,canvasSize} from './instruments.js'

const $=id=>document.getElementById(id)
const panel=$('panel'), body=$('body'), scene=$('scene'), video=$('video')
const prefs={
  get(key){try{return localStorage.getItem('xrwx-'+key)}catch{return null}},
  set(key,v){try{localStorage.setItem('xrwx-'+key,v)}catch{}}
}
const state={
  data:demoWeather, manualBase:null, selected:0, metric:prefs.get('metric')==='true',
  layers:{sim:true,wind:true,cloud:true,alerts:false,goes:false,range:false,fronts:false,horizon:prefs.get('horizon')!=='false'},
  animate:!matchMedia('(prefers-reduced-motion:reduce)').matches,
  goes:createGoes(satelliteChanged),plane:0
}
const {layers,goes}=state
const pose={heading:120,pitch:14,roll:0,hfov:70}
const boundaries=createBoundaries(state,pose,()=>{
  refreshHUD()
  if(panel.open&&mode==='fronts')show(mode)
})
let lastScan=null,world=null,worldError=false,lastSensor=null
const probe=makeProbe()
let scanning=false,scanPose=null
let locating=0,seeking=false,manualSim=false
function noWorld(reason){
  if(reason instanceof Error)console.warn('3D scene unavailable:',reason.message)
  world=null;worldError=true;layers.sim=false
  $('volume').classList.remove('active')
  $('volume').replaceChildren()
  refreshHUD()
  if(panel.open&&['headset','cloud','settings'].includes(mode))show(mode)
}
function simStatus(){
  if(worldError)return 'Simulation unavailable'
  if(!world)return 'Loading 3D scene…'
  if(!layers.sim)return 'Simulation off'
  const n=world.count
  return n?'Simulated · '+n+(n===1?' layer':' layers'):'No reported cloud bases'
}
let skyCanvas,tape,mode='',timeout,stream,loadingGPS=false,following=false,query,freeze=null
let failed=false,immersive=false,xrSupport={},cameraPending=false
const startup=locationCountdown({
  visible:()=>!document.hidden&&!panel.open&&!cameraPending&&!immersive,
  display(seconds){
    $('locationPrompt').hidden=!seconds
    if(!seconds)return
    $('locationSeconds').textContent=seconds
    $('locationArc').setAttribute('stroke-dashoffset',5-seconds)
  },
  locate
})
$('cancelLocation').onclick=()=>{
  startup.cancel()
  notice('Staying in demo. Tap Live here for local weather.',2800)
}
let rawPose=null,offset=0,calibrated=false,absoluteAt=0,tracking=false
let fov=Number(prefs.get('fov'))||68,dirty=true,lastFrame=0
const degrees=n=>String(Math.round(wrap(n))%360).padStart(3,'0')+'°'
const shortTime=t=>t?new Date(t).toISOString().slice(11,16)+'Z':'—'
const temp=n=>n==null?'—':Math.round(state.metric?n:n*1.8+32)+'°'
const height=n=>heightLabel(n,state.metric)
const speed=n=>n==null?'—':(state.metric?(n*.514444).toFixed(1)+' m/s':Math.round(n)+' kt')
const wind=d=>d.windKt===0?'Calm':d.windKt==null?'—':(d.windDir==null?d.windVariable?'VRB':'–':bearing(d.windDir))+' '+speed(d.windKt)
const deck=()=>baseLayer(state)
const base=()=>deck()?.baseFt
const sourceName=d=>d.demo?'Demo · May 17, 2024':d.source==='AWC'?'METAR':d.source||'Observations unavailable'
const stale=()=>!state.data.demo&&(failed||state.data.stale||Date.now()-Date.parse(state.data.observed)>4500000)
const expired=()=>!state.data.demo&&(failed||Date.now()-Date.parse(state.data.fetchedAt)>180000)
function alerts(){
  const now=Date.now()
  return state.data.alerts.filter(a=>Date.parse(a.expires)>now&&!(Date.parse(a.ends)<=now))
}
function alertText(){
  if(state.data.demo)return 'Demo · Live alerts off'
  if(expired())return 'Alert check overdue'
  if(state.data.partial)return 'Checking NWS alerts…'
  if(state.data.errors.alerts)return 'NWS alerts unavailable'
  return alerts()[0]?.event||'No active NWS alerts'
}
function notice(s,ms=4400){
  clearTimeout(timeout)
  $('notice').textContent=s
  $('notice').hidden=false
  timeout=setTimeout(()=>$('notice').hidden=true,ms)
}
function resize(){
  skyCanvas=canvasSize(scene)
  tape=canvasSize($('tape'))
  const {w,h}=skyCanvas
  world?.resize(w,h)
  // Field of view along the longer axis, adjusted for object-fit:cover crop.
  const aspect=video.videoWidth/video.videoHeight || w/h
  const long=fov
  const frac=Math.min(1,w/h/aspect)*Math.min(1,aspect)
  const manualFocal=Math.max(w*.316,h*.66)
  pose.hfov=360/Math.PI*Math.atan(stream?Math.tan(long*Math.PI/360)*frac:w/(2*manualFocal))
  if(scanning)clearProbe()
  dirty=true
}
// Approximate solar elevation only selects a neutral day/night background.
// The cloud photograph belongs exclusively to demo mode.
function daylight(d){
  const now=new Date(), r=Math.PI/180
  const days=(now-Date.UTC(now.getUTCFullYear(),0,1))/86400000
  const decl=23.44*r*Math.sin((days-80)*2*Math.PI/365.25)
  const hour=((now.getUTCHours()+now.getUTCMinutes()/60-12)*15+d.lon)*r
  return Math.sin(d.lat*r)*Math.sin(decl)+Math.cos(d.lat*r)*Math.cos(decl)*Math.cos(hour)>-.1
}
function refreshHUD(){
  const d=state.data
  state.scanning=scanning
  world?.sync(!!stream)
  $('sky').classList.toggle('live',!d.demo)
  $('simulation').disabled=worldError
  $('simulation').title=simStatus()
  $('simulation').setAttribute('aria-description',simStatus())
  $('simulation').querySelector('span').textContent=worldError?'No 3D':!world&&layers.sim?'3D…':'Sim'
  $('sky').classList.toggle('night',!d.demo&&!daylight(d))
  $('place').textContent=d.location||d.site||'Selected point'
  const sourceStatus=d.demo?'DEMO':failed?'FAILED':stale()?'STALE':!d.source?'NO METAR':d.estimate?'EST':following?'GPS':'LIVE'
  $('station').textContent=[d.station||'GPS',sourceStatus,d.flightCategory].filter(Boolean).join(' · ')
  $('station').title=[sourceStatus,d.flightCategory].filter(Boolean).join(' · ')
  $('temp').textContent=(d.estimate?.tempC!=null?'≈':'')+temp(d.tempC)
  $('temp').classList.toggle('estimated',d.estimate?.tempC!=null)
  $('station').classList.toggle('estimated',!!d.estimate)
  if(d.tempC!=null)child($('temp'),'em',state.metric?'C':'F')
  $('condition').textContent=d.errors.metar?'No observation':d.weather==='Clear below 12,000 ft'?(state.metric?'Clear <3.7 km':'Clear <12k ft'):d.weather
  $('obs').textContent=(d.demo?'Sample':stale()?'Stale':d.estimate?'Est.':d.source==='AWC'?'METAR':d.source||'Offline')+' · '+shortTime(d.observed)
  $('office').textContent=d.demo?'12 h sample':d.partial&&!failed?'Loading…':d.office?'NWS '+d.office:'NWS hourly'
  $('windValue').textContent=wind(d)
  $('gust').textContent=d.estimate?.windKt!=null?'Est. wind':d.gustKt?'G '+speed(d.gustKt):'Surface'
  $('dial').hidden=!layers.wind
  $('measureRead').hidden=!layers.range
  $('satInfo').hidden=!layers.goes
  boundaries.sync()
  $('frontInfo').hidden=!layers.fronts
  $('frontInfo').textContent=boundaries.summary()
  $('frontInfo').style.setProperty('--front-color',state.front?.color||'#73ff8e')
  const finding=seeking||loadingGPS
  $('source').classList.toggle('busy',!!finding)
  $('source').disabled=!!finding
  $('source').querySelector('span').textContent=seeking?'Locating':finding?'Loading':following&&query?.lat!=null&&!failed&&!stale()?'GPS live':'Live here'
  $('source').setAttribute('aria-busy',String(!!finding))
  $('camera').setAttribute('aria-pressed',!!stream)
  $('camera').querySelector('span').textContent=stream?'Stop camera':'Start camera'
  $('camera').setAttribute('aria-label',stream?'Stop camera':'Start camera')
  $('camera').disabled=cameraPending
  $('simulation').hidden=!!stream
  $('probe').hidden=!stream
  $('probe').setAttribute('aria-pressed',String(scanning))
  $('probeRead').hidden=!scanning
  $('scene').setAttribute('aria-label',scanning?'Sky view. Tap any cloud to inspect it on this device.':'Sky view. Drag or use arrow keys to look around.')
  $('alertBar').hidden=!layers.alerts
  $('alertBar').classList.toggle('caution',!alerts().length||expired())
  $('alertBar').textContent=alertText()+'  ›'
  for(const b of document.querySelectorAll('[data-layer]')){
    b.setAttribute('aria-pressed',layers[b.dataset.layer])
    if(b.dataset.layer==='alerts')b.classList.toggle('warn',alerts().length>0||!!d.errors.alerts&&!d.partial||expired())
  }
  updateMeasurement()
  satelliteChanged()
  dirty=true
}
function satelliteChanged(){
  $('satInfo').textContent=[goes.status,goes.time,'Approx. · Map ›'].filter(Boolean).join('   ')
  if(panel.open&&mode==='goes'){
    $('goesStatus').textContent=goes.status+'  '+goes.time
    drawMap()
  }
  dirty=true
}
function drawMap(){
  const map=$('map')
  if(!map)return
  const c=map.getContext('2d')
  if(!c){map.hidden=true;return}
  c.clearRect(0,0,256,256)
  map.hidden=!goes.drawMap(c,0,0,256,pose)
}
function updateMeasurement(){
  if(!layers.range)return
  const m=freeze||{ft:base(),pitch:pose.pitch}
  const distance=groundRange(m.ft,m.pitch)
  $('measureRead').textContent=!(m.ft>0)?'No cloud base · Details':distance==null?'Aim above 2°':rangeLabel(distance,state.metric)+(freeze?' · Release':' · Freeze')
}
// The illustrated meadow has its skyline 72.5% down the image. Align it
// with the projection while dragging. Never display the illustration over GPS.
function aimIllustration(w,h){
  const sky=$('sky').style,f=w/2/Math.tan(pose.hfov*Math.PI/360)
  const y=clamp(h/2+f*Math.tan(pose.pitch*Math.PI/180),-.1*h,1.6*h)
  const height=Math.max(w*1.07*941/1672,y/.725,(h-y)/.275)
  sky.setProperty('--scale',Math.ceil(height)+'px')
  sky.setProperty('--rise',Math.round(y-.725*height)+'px')
  sky.setProperty('--pan',55+Math.sin(delta(pose.heading-120)*Math.PI/180)*25+'%')
  $('sky').style.transform=pose.roll?'rotate('+pose.roll+'deg)':''
}
function frame(time){
  requestAnimationFrame(frame)
  if(immersive||document.hidden)return
  const {c,w,h}=skyCanvas
  if(scanning&&!panel.open)updateProbe(time,w,h)
  if(world){
    try{world.draw(time,w,h,dirty)}catch(error){noWorld(error)}
  }
  if(!dirty&&(time-lastFrame<30||!(layers.wind&&state.animate&&state.data.windKt&&state.data.windDir!=null)))return
  lastFrame=time
  c.clearRect(0,0,w,h)
  drawSky(c,w,h,pose,state,false,!stream&&!state.data.demo&&(!world||!layers.sim))
  if(!dirty)return
  dirty=false
  if(!world&&!stream&&state.data.demo)aimIllustration(w,h)
  else $('sky').style.transform=''
  const zenith=Math.abs(pose.pitch)>87
  $('heading').textContent=zenith?'—':degrees(pose.heading)
  $('cardinal').textContent=zenith?'':bearing(pose.heading)
  $('compassNote').textContent=tracking&&rawPose?.reference==='Relative'&&!calibrated?'Tap to align north':stream&&!rawPose?'Manual · Drag':''
  drawTape(tape,pose.heading)
  if(layers.wind){
    drawVane($('vane'),pose.heading,state.data)
    const clearance=w/2/Math.tan(pose.hfov*Math.PI/360)*Math.tan(pose.pitch*Math.PI/180)
    const near=layers.horizon&&Math.abs(clearance)<(h<510?50:w<880?70:108)&&Math.abs(pose.roll)<15
    $('dial').classList.toggle('raise',near&&clearance>=-18)
    $('dial').classList.toggle('lower',near&&clearance< -18)
  }
  if(mode==='goes')drawMap()
  if(mode==='fronts')boundaries.draw()
  updateMeasurement()
}
let drag
scene.onpointerdown=e=>{
  scene.setPointerCapture(e.pointerId)
  drag={x:e.clientX,y:e.clientY,...pose}
}
scene.onpointermove=e=>{
  if(!drag||tracking&&rawPose)return
  pose.heading=wrap(drag.heading+(drag.x-e.clientX)*pose.hfov/skyCanvas.w)
  pose.pitch=clamp(drag.pitch+(e.clientY-drag.y)*pose.hfov/skyCanvas.w,-89.9,89.9)
  dirty=true
}
scene.onlostpointercapture=()=>drag=null
scene.onpointerup=e=>{
  if(drag&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6){
    if(scanning)inspect(e.clientX,e.clientY)
    else if(layers.range)capture()
    else if(layers.cloud)show('cloud')
  }
  drag=null
}
scene.onkeydown=e=>{
  if(scanning&&e.key==='Enter'){e.preventDefault();inspect();return}
  if(!e.key.startsWith('Arrow')||tracking&&rawPose)return
  e.preventDefault()
  pose.heading=wrap(pose.heading+({ArrowLeft:-5,ArrowRight:5}[e.key]||0))
  pose.pitch=clamp(pose.pitch+({ArrowDown:-5,ArrowUp:5}[e.key]||0),-89.9,89.9)
  dirty=true
}
function capture(){
  if(!base())return show('cloud')
  if(!freeze&&pose.pitch<2)return notice('Aim at least 2° above the horizon.')
  freeze=freeze?null:{ft:base(),pitch:pose.pitch}
  updateMeasurement()
}
function orientation(e){
  if(!tracking)return
  if(e.type==='deviceorientationabsolute')absoluteAt=performance.now()
  else if(absoluteAt&&performance.now()-absoluteAt<1800)return
  const p=phonePose(e,screen.orientation?.angle??window.orientation??0,rawPose)
  if(!p)return
  const changed=rawPose&&rawPose.reference!==p.reference
  if(changed){calibrated=false;offset=0}
  lastSensor=e
  const turn=delta(p.heading+offset-pose.heading)
  const smooth=rawPose&&!changed&&Math.abs(turn)<60&&Math.abs(p.pitch)<85
  rawPose=p
  pose.heading=wrap(pose.heading+(smooth ? .34 : 1)*turn)
  // Tilt is gravity-relative. Filtering Euler angles caused a moving horizon
  // and a half-turn animation at orientation changes or zenith crossings.
  pose.pitch=p.pitch
  pose.roll=p.roll
  dirty=true
}
let motionVersion=0
function stopMotion(){
  motionVersion++
  tracking=false
  for(const type of ['deviceorientation','deviceorientationabsolute'])removeEventListener(type,orientation)
  rawPose=null;lastSensor=null;calibrated=false;offset=0;pose.roll=0;absoluteAt=0;dirty=true
}
async function startMotion(){
  stopMotion()
  const version=motionVersion
  try{
    const Motion=window.DeviceOrientationEvent
    if(!Motion||Motion.requestPermission&&await Motion.requestPermission(true)!=='granted')throw Error()
    if(version!==motionVersion)return
    tracking=true
    for(const type of ['deviceorientation','deviceorientationabsolute'])addEventListener(type,orientation)
    setTimeout(()=>{if(tracking&&!rawPose)notice('No orientation data. Drag the sky to set your view.')},4000)
  }catch{notice('Orientation unavailable. Drag the sky to set your view.')}
}
function clearProbe(){
  probe.reset()
  scanPose=null
  $('probeFrame').hidden=true
  paintCloudMask($('probeMask'),null)
  $('probeLabel').textContent='Aim at the sky'
  $('probeValue').textContent=''
}
function setScan(active){
  scanning=!!(active&&stream)
  if(scanning){
    // Keep simulated imagery and the measurement gesture distinct from
    // camera inspection. Nothing above the video enters the input crop.
    layers.sim=false;manualSim=false
    layers.range=false;freeze=null
    if(layers.goes){layers.goes=false;goes.clear()}
  }
  clearProbe()
  lastScan=null
}
// Only a nearby observation from a GPS session may inform a camera reading.
// Manual stations, blended values, sample skies and old fixes carry no prior.
function scanContext(){
  return following&&query?.lat!=null&&!stale()&&!state.data.estimate&&!state.data.demo&&!expired()?state.data:null
}
function scanTarget(result){
  const {label,kind,detail,confidence,fraction,direction,prediction}=result
  if(direction&&rawPose?.reference==='Relative'&&!calibrated)direction.azimuth=null
  // Do not retain any camera pixels or masks with the field guide hint.
  lastScan={label,kind,detail,confidence,fraction,prediction}
  $('probeLabel').textContent=prediction?.name||label
  $('probeValue').textContent=probability(prediction)
}
function updateProbe(time,w,h){
  const target=probe.tick(time,video,w,h,tracking&&rawPose?pose:null,scanContext())
  if(!target){
    // A low-rate mask should never appear locked to a different cloud.
    if(scanPose&&(Math.abs(delta(pose.heading-scanPose.heading))>2||
      Math.abs(pose.pitch-scanPose.pitch)>2||Math.abs(delta(pose.roll-scanPose.roll))>3)){
      $('probeMask').hidden=true
      // Retain the last name between frames, except after a large sweep.
      if(Math.abs(delta(pose.heading-scanPose.heading))>10||Math.abs(pose.pitch-scanPose.pitch)>10){
        $('probeLabel').textContent='Scanning…'
        $('probeValue').textContent=''
        scanPose=null
      }
    }
    return
  }
  scanPose={...pose}
  scanTarget(target)
  $('probeFrame').hidden=!target.box
  if(target.box)$('probeFrame').style.width=target.box.span+'px'
  $('probeMask').hidden=false
  paintCloudMask($('probeMask'),target.mask)
}
function inspect(x,y){
  if(!stream||!scanning||document.hidden)return
  const {w,h}=skyCanvas
  const result=probe.sample(video,w,h,x,y,tracking&&rawPose?pose:null,true,scanContext())
  scanTarget(result)
  show('reading',result)
}
function stopCamera(){
  if(mode==='reading')close()
  setScan(false)
  const old=stream;stream=null
  old?.getTracks().forEach(t=>t.stop())
  video.srcObject=null;video.hidden=true
  stopMotion();resize();refreshHUD()
}
async function camera(){
  if(stream)return stopCamera()
  if(!navigator.mediaDevices?.getUserMedia)return notice('Camera access requires a supported browser on HTTPS.')
  cameraPending=true;startup.sync();refreshHUD()
  // Start permission requests within the same user gesture for mobile Safari.
  startMotion()
  try{
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920}},audio:false})
    if(immersive||document.hidden){stopCamera();return}
    layers.sim=false;manualSim=false
    video.srcObject=stream;video.hidden=false;refreshHUD();await video.play()
    if(!stream)return
    stream?.getVideoTracks()[0]?.addEventListener('ended',stopCamera,{once:true})
    setScan(true)
    resize()
  }catch{
    stopCamera()
    notice('Camera unavailable. Check site permissions or drag the demo sky.')
  }finally{cameraPending=false;startup.sync();refreshHUD()}
}
const samePosition=(a,b)=>a.lat===b.lat&&a.lon===b.lon&&!!a.demo===!!b.demo
function useData(d){
  const same=samePosition(state.data,d)
  const old=state.data.clouds[state.selected]
  if(!same||d.clouds.some(l=>l.baseFt>0))state.manualBase=null
  if(!same)lastScan=null
  if(d.demo!==state.data.demo&&!manualSim)layers.sim=!!d.demo&&!stream&&!worldError
  state.data=d
  const match=same&&old&&d.clouds.findIndex(l=>l.cover===old.cover&&l.baseFt===old.baseFt)
  state.selected=Number.isInteger(match)&&match>=0?match:Math.max(0,d.clouds.findIndex(l=>l.baseFt>0))
  if(!same||old?.baseFt!==d.clouds[state.selected]?.baseFt)freeze=null
  if(!same)state.plane=0
  if(!d.demo&&d.alerts.length&&(!same||d.alerts.some(a=>!lastAlertIds.has(a.id))))layers.alerts=true
  lastAlertIds=new Set(d.alerts.map(a=>a.id))
  if(layers.goes&&(!same||!goes.loaded&&!d.partial))goes.load(d.lat,d.lon)
  refreshHUD()
  if(panel.open&&['forecast','alerts','summary','cloud','wind','fronts'].includes(mode)&&document.activeElement?.id!=='referenceHeight')show(mode)
}
let lastAlertIds=new Set()
const feed=weatherFeed({
  fetchWeather:getWeather,
  busy(gps){loadingGPS=gps;refreshHUD()},
  receive(report,point,auto){
    query=point;failed=false;loadingGPS=false
    useData(displayWeather(report))
    if(!auto&&!report.partial&&Object.keys(report.errors).length)notice(Object.values(report.errors).join(' · '),5000)
  },
  error(message,retained){
    if(retained)failed=true
    notice(message+'. Previous view retained.')
  }
})
const gps=foregroundGPS(navigator.geolocation,p=>feed.position(p),()=>{
  following=false
  feed.cancel()
  failed=true
  loadingGPS=false
  refreshHUD()
  notice('GPS stopped. Tap Live here or select a station.')
})
const load=feed.load
function demo(){
  feed.reset();query=null;failed=false;loadingGPS=false
  close();useData(demoWeather)
}
function locate(){
  startup.cancel()
  if(seeking)return
  close()
  const key=++locating
  gps.stop();following=false;feed.cancel();loadingGPS=false
  seeking=true;refreshHUD()
  const fallback=()=>{
    if(key!==locating)return
    seeking=false;refreshHUD()
    if(query?.station)load(query,true)
    show('location','Location unavailable. Allow location access and try again, or enter an airport station below.')
  }
  if(!navigator.geolocation)return fallback()
  try{
    navigator.geolocation.getCurrentPosition(({coords})=>{
      if(key!==locating)return
      seeking=false
      following=true
      load({lat:coords.latitude,lon:coords.longitude})
      if(!document.hidden)gps.start()
    },fallback,{timeout:10000,maximumAge:30000})
  }catch{fallback()}
}
function selectPoint(point){
  startup.cancel()
  locating++;seeking=false;following=false;gps.stop();feed.cancel();close()
  if(point)load(point)
  else demo()
}
function refresh(){
  if(!seeking&&(!document.hidden||immersive))return feed.refresh()
}
setInterval(refresh,60000)
addEventListener('online',refresh)
setInterval(()=>{
  refreshHUD()
  if(layers.fronts&&(!document.hidden||immersive)){
    boundaries.refresh()
    if(mode==='fronts'&&!state.front&&$('analysisTime'))show(mode)
  }
  if(panel.open&&mode==='alerts'&&!state.data.demo&&(expired()||alerts().length!==state.data.alerts.length))show(mode)
},30000)
document.addEventListener('visibilitychange',()=>{
  startup.sync()
  if(document.hidden){
    gps.stop()
    if(stream)stopCamera()
  }else{
    resize()
    if(following){feed.resume();gps.start()}
    refresh()
    if(layers.fronts){refreshHUD();boundaries.refresh()}
  }
})
addEventListener('pagehide',()=>{gps.stop();stopCamera()})
addEventListener('pageshow',e=>{if(e.persisted&&!document.hidden){if(following)gps.start();refresh()}})
video.addEventListener('resize',resize)
addEventListener('resize',resize)
function screenChanged(){
  if(lastSensor&&tracking)orientation(lastSensor)
  resize()
}
screen.orientation?.addEventListener?.('change',screenChanged)
addEventListener('orientationchange',screenChanged)
function toggle(layer){
  if(layer==='sim'&&worldError)return notice('Cloud simulation requires A-Frame and WebGL 2.')
  layers[layer]=!layers[layer]
  if(scanning&&layers[layer]&&['sim','range','goes'].includes(layer)){
    setScan(false)
    notice('Scan paused. Tap Scan to resume.')
  }
  if(layer==='sim'){
    manualSim=true
    refreshHUD()
    if(!immersive&&layers.sim)notice(simStatus()+(world?.count?' · Illustrative placement':''),3500)
    return
  }
  if(layer==='range'){
    freeze=null
    if(layers.range&&base())notice('Horizontal range to the selected base. '+(world?'Green ring at one mile. ':'')+'Tap the reticle to freeze.')
  }
  if(layer==='goes'){
    if(layers.goes)goes.load(state.data.lat,state.data.lon)
    else goes.clear()
  }
  if(layer==='horizon')prefs.set('horizon',layers.horizon)
  if(layer==='fronts'&&layers.fronts)boundaries.refresh()
  if(!immersive&&['alerts','fronts'].includes(layer)&&layers[layer])show(layer)
  refreshHUD()
}
for(const b of document.querySelectorAll('[data-layer]'))b.onclick=()=>b.dataset.layer==='cloud'?show('cloud'):toggle(b.dataset.layer)
$('camera').onclick=camera
$('probe').onclick=()=>{setScan(!scanning);refreshHUD()}
$('probeRead').onclick=()=>inspect()
$('source').onclick=locate
$('measureRead').onclick=capture
for(const [id,name] of Object.entries({guide:'guide',frontInfo:'fronts',about:'about',location:'location',headset:'headset',settings:'settings',summary:'summary',forecast:'forecast',alertBar:'alerts',dial:'wind',satInfo:'goes',compass:'compass'}))$(id).onclick=()=>show(name)

// All weather-provider text is inserted as plain text, including raw METARs.
function child(parent,tag,text,cls){
  const el=document.createElement(tag)
  if(text!=null)el.textContent=text
  if(cls)el.className=cls
  parent.append(el)
  return el
}
const note=text=>child(body,'p',text)
const title=text=>child(body,'h2',text)
function button(label,fn,primary=false){
  const b=child(body,'button',label,primary?'action accent':'action')
  b.onclick=fn
  return b
}
function row(name,value){
  const el=child(body,'div',null,'row')
  child(el,'span',name)
  child(el,'strong',value)
}
function check(name,checked,fn){
  const el=child(body,'label',name,'row')
  const i=child(el,'input');i.type='checkbox';i.checked=checked
  i.onchange=()=>{fn(i.checked);refreshHUD()}
}
function slider(name,value,min,max,unit,fn){
  const el=child(body,'label',null,'row')
  const label=child(el,'span',name+' '+value+unit)
  const i=child(el,'input');i.type='range';i.min=min;i.max=max;i.value=value
  i.oninput=()=>{label.textContent=name+' '+i.value+unit;fn(+i.value);dirty=true}
}
function releaseReading(){
  if(mode!=='reading')return
  for(const canvas of body.querySelectorAll('canvas'))canvas.width=0
  body.replaceChildren()
  if(scanning)clearProbe()
}
function close(){releaseReading();if(panel.open)panel.close();mode=''}
$('close').onclick=close
panel.addEventListener('close',()=>{if(!panel.open){releaseReading();mode='';startup.sync()}})
panel.onclick=e=>{
  const r=panel.getBoundingClientRect()
  if(e.target===panel&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))close()
}
function openView(heading,sub){
  $('title').textContent=heading
  $('eyebrow').textContent=sub||'XRWX  /  Sky viewer'
}
function show(view,message){
  releaseReading()
  const d=state.data, report=d.report||d
  const sub=[d.demo?'Sample':d.station||'GPS',d.location||d.site].filter(Boolean).join('  /  ')
  const previous=mode===view?panel.scrollTop:0
  mode=view
  body.replaceChildren()
  if(view==='location'){
    startup.cancel()
    openView('Weather source')
    note(message||(d.demo?'The sky demo uses a sample Shreveport observation and an illustrative sky. Switch to a live source below.':'Current point · '+d.lat.toFixed(4)+', '+d.lon.toFixed(4)+'  ·  '+(d.station||'No station')))
    button('Get live weather here',locate,true)
    note('GPS updates while this page is visible. XRWX sends your position to its weather server for observations, forecasts and alerts. Choose an airport or demo to stop following your location.')
    title('Airport station')
    const form=child(body,'form')
    const input=child(form,'input');input.type='text';input.maxLength=4;input.required=true;input.pattern='[A-Za-z][A-Za-z0-9]{3}';input.value=d.station||'KSHV';input.setAttribute('aria-label','ICAO station code')
    child(form,'button','Load live','action')
    form.onsubmit=e=>{e.preventDefault();selectPoint({station:input.value.toUpperCase()})}
    if(!d.demo&&query&&(following||query.station))button('Refresh weather',()=>{close();load(query)})
    button('View KSHV sky demo',()=>selectPoint(null))
  }else if(view==='summary'){
    openView(d.station||'Observation',sourceName(d))
    note([d.site,d.distanceKm>0.2?rangeLabel(d.distanceKm*1000,state.metric)+' from point':'',d.elevationM!=null?height(d.elevationM/.3048)+' MSL':''].filter(Boolean).join(' · '))
    if(d.errors.metar)note(d.errors.metar)
    if(!d.demo)note('Checked '+shortTime(d.fetchedAt)+(failed?' · Last refresh failed':d.partial?' · NWS pending':' · Refreshes every minute'))
    if(d.estimate){
      const e=d.estimate
      title('Estimated here')
      if(e.tempC!=null)row('Temperature',temp(e.tempC)+(state.metric?'C':'F'))
      if(e.dewpointC!=null)row('Dew point',temp(e.dewpointC)+(state.metric?'C':'F'))
      if(e.windKt!=null)row('Surface wind',wind(d))
      if(e.baseFt>0)row('Lowest base',height(e.baseFt)+' AGL')
      note('The nearest report is over 25 km away. Closer stations get more weight by inverse distance squared. Conditions can change between sites.')
      for(const site of e.stations){
        const names={tempC:'temp',dewpointC:'dew point',windKt:'wind',baseFt:'base'}
        row(site.station+' · '+rangeLabel(site.distanceKm*1000,state.metric),shortTime(site.observed))
        child(body,'small',site.fields.map(k=>names[k]).filter(Boolean).join(' · '))
      }
      title('Reported at '+d.station)
    }else if(d.distanceKm>25&&d.source){
      note('Distant station. Too few comparable reports for a local estimate.')
    }
    if(d.observed)note((stale()?'Stale observation · ':'')+new Date(d.observed).toUTCString())
    row('Weather',report.weather)
    row('Temperature / dew point',temp(report.tempC)+' / '+temp(report.dewpointC)+(state.metric?'C':'F'))
    row('Visibility',report.visibilityMi==null?'—':Number((report.visibilityMi*(state.metric?1.609344:1)).toFixed(1))+(report.visibilityPlus?'+':'')+(state.metric?' km':' mi'))
    row('Surface wind',wind(report)+(report.gustKt?' G '+speed(report.gustKt):''))
    row('Altimeter',d.altimeterHpa==null?'—':state.metric?Math.round(d.altimeterHpa)+' hPa':(d.altimeterHpa/33.86389).toFixed(2)+' inHg')
    const reportedBase=report.clouds[state.selected]?.baseFt
    row('Cloud base',reportedBase>0?height(reportedBase)+' AGL':'Unavailable')
    if(d.raw)child(body,'code',d.raw)
    button('Cloud profile & camera scan',()=>show('cloud'))
    button('NWS alerts',()=>show('alerts'))
    button('Change or refresh source',()=>show('location'))
  }else if(view==='wind'){
    openView(d.estimate?.windKt!=null?'Estimated wind':'Surface wind',sub)
    if(d.estimate?.windKt!=null)note('Wind vectors from nearby stations are weighted by distance. Tap the temperature for contributing sites.')
    row('From',d.windDir==null||!d.windKt?wind(d):degrees(d.windDir)+' '+bearing(d.windDir))
    row('Speed',speed(d.windKt));row('Gust',speed(d.gustKt))
    note('The arrow points downwind. Barbs mark the source in knots. Particles illustrate surface flow across the view. Winds aloft can differ.')
    if(!d.windKt||d.windDir==null)note('Flow is hidden without a steady wind direction and speed.')
    if(d.windKt&&d.windDir!=null){
      const angle=(d.windDir-pose.heading)*Math.PI/180
      const head=d.windKt*Math.cos(angle),side=d.windKt*Math.sin(angle)
      title('At viewing bearing '+degrees(pose.heading))
      row(head>=0?'Headwind':'Tailwind',speed(Math.abs(head)))
      row(Math.abs(side)<.05?'Crosswind':side>0?'From the right':'From the left',speed(Math.abs(side)))
    }
    check('Animate particles',state.animate,v=>state.animate=v)
  }else if(view==='fronts'){
    openView('Surface analysis','NOAA WPC  /  '+(d.station||'GPS'))
    boundaries.panel({body,child,button,note,title,manual:!stream&&!(tracking&&rawPose),close,
      focus(heading){Object.assign(pose,{heading,pitch:14,roll:0});dirty=true}})
  }else if(view==='scan'){
    openView('Cloud scan','On device  /  Daylight')
    note('Aim at a cloud in daylight. Tap to see the three most likely names and inspect the pixels. Keep the sun out of view.')
    if(stream){
      button(scanning?'Resume live scan':'Enable live scan',()=>{setScan(true);refreshHUD();close()},true)
      if(scanning)button('Turn off scan',()=>{setScan(false);refreshHUD();close()})
    }else if(xrSupport.vr&&!isPhone()){
      note('Use a phone for the live camera. You can explore the sample below in this browser.')
    }else button('Start camera',()=>{close();camera()},true)
    note('The scan runs on your device. No frames are saved or sent. With GPS, recent nearby cloud reports can help rank the matches.')
    child(body,'h2','Try a sample sky','scan-rule')
    note('Tap a cloud, then compare it with a patch of blue.')
    const practice=child(body,'button',null,'scan-practice')
    practice.setAttribute('aria-label','Inspect a point in the sample sky')
    const picture=child(practice,'img')
    picture.src='/sky.jpg';picture.alt='Illustration of a cumulus tower and blue sky'
    picture.draggable=false
    practice.onclick=e=>{
      const r=picture.getBoundingClientRect()
      if(!picture.naturalWidth)return notice('Sample image unavailable.')
      const x=e.detail?e.clientX-r.left:r.width/2, y=e.detail?e.clientY-r.top:r.height/2
      show('reading',{...probe.sample(picture,r.width,r.height,x,y,null,true),example:true})
    }
  }else if(view==='reading'){
    const reading=message
    openView(reading.prediction?.name||reading.label,reading.example?'Sample sky  /  On device':'Camera  /  On device')
    renderReading(reading,{body,child,note,row,openGuide:code=>show('guide',code)})
    const {options}=guideHint({scan:reading})
    if(!reading.prediction&&options.length){
      title('Compare shapes in the guide')
      const group=child(body,'div',null,'scan-options')
      for(const code of options){
        const entry=guideEntries.find(item=>item.code===code)
        child(group,'button',entry.name).onclick=()=>show('guide',code)
      }
    }
    if(reading.example)button('Try another spot',()=>show('scan'),true)
    else{
      button('Resume live scan',close,true)
      if(!d.demo&&d.source){
        child(body,'h2',(d.station||'Station')+' · '+shortTime(d.observed)+(stale()?' · Stale':''),'scan-rule')
        if(!d.clouds.length)note(d.skyCondition)
        for(const l of (d.report||d).clouds)row(l.cover+(l.type?' · '+l.type:''),l.baseFt>0?height(l.baseFt)+' AGL':'No reported base')
        note('The camera cannot measure cloud height or match this patch to a station layer.')
        button('Choose grid height',()=>show('cloud'))
      }
    }
  }else if(view==='guide'){
    openView('Cloud field guide',sub)
    appendGuide(body,{data:d.report||d,metric:state.metric,scan:lastScan,initial:message||lastScan?.prediction?.code||d.clouds[state.selected]?.type})
    button('Cloud profile',()=>show('cloud'))
  }else if(view==='cloud'){
    openView('Cloud profile',sub)
    note('Aim at least 2° above the horizon. The grid shows where your sightline crosses the selected base. Its range is horizontal.')
    check('Show cloud base grid',layers.cloud,v=>layers.cloud=v)
    if(!d.clouds.length)note(d.errors.metar||d.skyCondition)
    d.clouds.forEach((l,i)=>{
      const b=child(body,'button',null,'row layer')
      child(b,'b',l.symbol)
      const desc=child(b,'span',l.name)
      child(desc,'small',l.cover+(l.estimated?' · Estimated':l.inferred?' · Height group':l.type?' · Reported':''))
      child(b,'span',height(l.baseFt??l.visibilityFt)+(i===state.selected&&l.baseFt>0?' ✓':''))
      b.disabled=!(l.baseFt>0)
      b.onclick=()=>{state.selected=i;freeze=null;state.plane=0;layers.cloud=true;refreshHUD();close()}
    })
    if(d.estimate?.baseFt>0)note('The lowest base is interpolated from nearby airports with similar decks. The temperature panel shows the original station report.')
    if(!d.clouds.some(l=>l.baseFt>0)){
      title('Try a reference height')
      note('No base reported. You can plot a height you choose. It clears when the location changes or a reported base arrives.')
      const form=child(body,'form')
      const unit=state.metric?'m':'ft'
      const input=child(form,'input')
      input.id='referenceHeight'
      input.type='number';input.required=true;input.inputMode='numeric'
      input.min=state.metric?30:100;input.max=state.metric?18000:60000
      input.placeholder=unit+' AGL'
      input.setAttribute('aria-label','Reference height in '+unit+' AGL')
      if(state.manualBase)input.value=Math.round(state.manualBase.baseFt*(state.metric ? .3048 : 1))
      child(form,'button','Plot '+unit+' AGL','action')
      form.onsubmit=e=>{
        e.preventDefault()
        if(d!==state.data&&(!samePosition(d,state.data)||state.data.clouds.some(l=>l.baseFt>0)))return show('cloud')
        state.manualBase={manual:true,baseFt:Number(input.value)/(state.metric ? .3048 : 1),cover:'',symbol:''}
        layers.cloud=true;freeze=null;refreshHUD();close()
      }
      if(state.manualBase)button('Remove reference',()=>{state.manualBase=null;freeze=null;refreshHUD();show('cloud')})
    }else note('Heights are above ground at the airport. Only CB and TCU codes specify type. Vertical visibility gives no base. The camera cannot measure height.')
    button('Open cloud field guide',()=>show('guide'))
    title('Cloud simulation')
    note(simStatus()+'. Generated clouds use reported coverage and height. Their shapes, locations and drift are illustrative. The camera scan samples only the actual video.')
    if(!worldError)check('Generate clouds',layers.sim,()=>{toggle('sim');show('cloud')})
    title('On-device cloud scan')
    note('Tap a cloud to rank likely names from its shape, texture and any recent nearby station layers.')
    button('Open cloud scan',()=>show('scan'),true)
  }else if(view==='forecast'){
    openView('Hourly forecast',d.demo?sub:'NWS '+(d.office||'')+'  /  '+(d.location||d.station||'GPS'))
    if(expired())note('Last update failed or is overdue. Times may be out of date.')
    appendForecast(body,d,state.metric)
    button('Weather source',()=>show('location'))
  }else if(view==='alerts'){
    openView('NWS alerts',sub)
    appendWarnings(body,{...d,alerts:alerts(),errors:expired()?{...d.errors,alerts:'Alert check overdue'}:d.errors})
    note('For awareness only. Check official warnings directly. This viewer does not issue background notifications.')
    check('Show alert banner',layers.alerts,v=>layers.alerts=v)
    button('Weather source',()=>show('location'))
  }else if(view==='goes'){
    openView('GOES GeoColor','NOAA / NESDIS')
    child(body,'p',goes.status+'  '+goes.time).id='goesStatus'
    const map=child(body,'canvas')
    map.id='map';map.width=map.height=256
    drawMap()
    if(d.demo)note('Latest imagery for KSHV. The example sky and weather are from a separate demo.')
    note('North is up. The wedge follows your compass. The sky overlay projects the image onto a horizontal plane. Scan delay, surface detail and cloud-top parallax can shift features.')
    slider('Opacity',Math.round(goes.opacity*100),5,100,'%',v=>goes.opacity=v/100)
    const label=child(body,'label','Projection height','row')
    const plane=child(label,'select')
    for(const n of [0,1000,3000,5000,10000,15000]){
      const option=child(plane,'option',n?height(n/.3048):base()?(state.manualBase?'Manual':deck().estimated?'Est.':'Base')+' · '+height(base()):'Assume 5 km')
      option.value=n;option.selected=n===state.plane
    }
    plane.onchange=()=>{state.plane=+plane.value;dirty=true}
    button(layers.goes?'Refresh satellite image':'Enable GOES',()=>{layers.goes=true;goes.load(d.lat,d.lon);refreshHUD();show('goes')})
    button('View sky',close,true)
  }else if(view==='compass'){
    openView('Compass & tilt')
    check('Horizon & compass sectors',layers.horizon,()=>toggle('horizon'))
    row('Reference',calibrated?'North aligned':rawPose?.reference||'Manual')
    note('Face true north with the camera level and tap Align. Recheck alignment after rotating the screen. Device compass readings may use magnetic north.')
    button('Align to true north',()=>{
      if(Math.abs(pose.pitch)>45&&rawPose){note('Lower the camera toward the horizon first.');return}
      offset=rawPose?-rawPose.heading:0;pose.heading=0;calibrated=!!rawPose;dirty=true;close()
    },true)
    button(tracking?'Use manual controls':'Enable motion sensors',()=>{tracking?stopMotion():startMotion();close()})
    button('Reset view',()=>{stopMotion();Object.assign(pose,{heading:120,pitch:14,roll:0});close()})
    slider('Lens field of view',fov,40,110,'°',v=>{fov=v;prefs.set('fov',v);resize()})
    note('Set the camera’s long-axis angle. In manual mode, drag or use the arrow keys to change the bearing and elevation.')
  }else if(view==='headset'){
    openView('Mixed reality','XRWX  /  WebXR')
    note('Choose a location, then face a known true north at eye level before entering. Pinch or pull the trigger once to align. Select again for layers, the cloud guide or realignment.')
    row('Scene',world?'A-Frame 1.8.0':worldError?'Basic WebXR':'Starting A-Frame…')
    row('Pass-through AR',xrSupport.ar?'Available':'Unavailable')
    row('Immersive VR',xrSupport.vr?'Available':'Unavailable')
    if(xrSupport.ar)button('Enter mixed reality',()=>enter('immersive-ar'),true)
    if(xrSupport.vr)button('Enter VR',()=>enter('immersive-vr'),true)
    if(!xrSupport.ar&&!xrSupport.vr)note('This browser does not report an immersive session. Open this site in your headset browser or use the phone camera.')
    note('Meta Quest can use passthrough when available. On Apple Vision Pro, use the Safari window or enter VR for a synthetic sky. WebXR heading is relative until you align it.')
    if(!stream&&!xrSupport.ar&&!xrSupport.vr)button('Use phone camera',()=>{close();camera()})
    button('Weather source',()=>show('location'))
  }else if(view==='settings'){
    openView('Display settings')
    button('Cloud scan · On device',()=>show('scan'))
    check('Metric units',state.metric,v=>{state.metric=v;prefs.set('metric',v)})
    check('Horizon & compass sectors',layers.horizon,()=>toggle('horizon'))
    if(!worldError)check('Simulate cloud layers',layers.sim,()=>toggle('sim'))
    row('3D scene',world?(world.quality==='low'?'A-Frame · Lightweight':'A-Frame · Standard'):worldError?'2D fallback':'Starting…')
    check('Animate wind and cloud drift',state.animate,v=>state.animate=v)
    check('Show alert banner',layers.alerts,v=>layers.alerts=v)
    button('Compass & field of view',()=>show('compass'))
    button('Cloud profile & camera scan',()=>show('cloud'))
    button('Cloud field guide',()=>show('guide'))
    button('Surface analysis',()=>layers.fronts?show('fronts'):toggle('fronts'))
    button('GOES map & opacity',()=>show('goes'))
    button('Observation & raw METAR',()=>show('summary'))
    button('About XRWX',()=>show('about'))
  }else{
    openView('XRWX 2.2','Armani Cassel  /  Sky viewer')
    note('XRWX loads nearby weather immediately with existing GPS permission. Otherwise, a five-second countdown precedes the location request. Tap Skip to stay in the demo or Live here to locate immediately. Select the station for manual lookup. Start camera enables the rear camera and motion sensors.')
    note('Sim generates cloud layers from METAR coverage and height. Their appearance and placement are illustrative. Measure shows the original one-mile reference cylinder when 3D is available.')
    note('With Scan active, tap a cloud for an on-device daylight reading. Turn Scan off to tap the sky for the station profile. Tap the heading to align north or the wind dial for surface wind details.')
    note('Measure estimates horizontal distance using a flat base and the elevation angle. Terrain and actual bases vary. Tap the reticle to freeze the estimate.')
    note('Data from AviationWeather.gov, the National Weather Service and NOAA NESDIS. Independent demonstration for exploration only. Do not rely on it for navigation, flight decisions or warnings.')
    button('Choose weather source',()=>show('location'),true)
    const link=child(body,'a','Send feedback ↗','wx-example')
    link.href='https://forms.gle/KLKyTmUQWibkPt5Z7';link.target='_blank';link.rel='noopener noreferrer'
  }
  if(!panel.open)panel.showModal()
  startup.sync()
  panel.scrollTop=previous
}

async function enter(xrMode){
  close();stopCamera();immersive=true
  let xrPose
  try{
    await startXR({mode:xrMode,scene:world?.enter(),onPose:world?.onPose,guideImage,onToggle:toggle,
      draw(c,w,h,p){xrPose=p;drawSky(c,w,h,p,state,true)},
      getState(){
        const d=state.data, l=deck()
        const distance=(layers.range||layers.cloud)&&xrPose?groundRange(base(),xrPose.pitch):null
        return {
          layers,guide:xrGuide,front:boundaries.summary(),
          station:d.station||'GPS',wind:layers.wind?(d.estimate?.windKt!=null?'Est. ':'')+wind(d):'',
          cloud:layers.cloud&&l?[l.manual?'Manual':l.estimated?'Est.':l.cover,height(base())+' AGL',distance!=null?rangeLabel(distance,state.metric):''].filter(Boolean).join('  '):distance!=null?rangeLabel(distance,state.metric):d.weather,
          alert:layers.alerts&&!d.demo&&(expired()||alerts().length||d.errors.alerts)?alertText():'',
          status:[d.demo?'Sample':stale()?'Stale':d.source||'No METAR',shortTime(d.observed),layers.sim&&world?simStatus():'',layers.goes?goes.status+' '+goes.time:''].filter(Boolean).join(' · ')
        }
      },
      onEnd(){world?.leave();immersive=false;startup.sync();resize();refreshHUD()},
      onError(e){notice(e.message)}
    })
  }catch(e){world?.leave();immersive=false;startup.sync();resize();refreshHUD();notice(e.message||'Cannot enter XR on this device.')}
}
// Some phones expose immersive VR with a viewer. Keep their rear camera
// available alongside WebXR, even when that session type is advertised.
function isPhone(){
  const ua=navigator.userAgent||''
  return /iPhone|Mobile|Android/i.test(ua)&&!/OculusBrowser|Quest|VisionOS/i.test(ua)
}
detectXR().then(info=>{
  xrSupport=info
  if(info.vr&&!isPhone()){
    $('camera').hidden=true
    $('headset').classList.add('primary')
    $('headset').classList.remove('square')
    child($('headset'),'span','Enter XR')
  }
  if(mode==='headset')show(mode)
})
resize();refreshHUD();requestAnimationFrame(frame)
mountWorld({state,pose,invalidate:()=>{dirty=true},lost:noWorld}).then(result=>{
  world=result
  resize();refreshHUD()
  if(panel.open&&['headset','cloud','settings'].includes(mode))show(mode)
}).catch(noWorld)
const params=new URLSearchParams(location.search)
const station=params.get('station')
function openRequestedView(){
  if(panel.open)return
  if(params.get('view')==='sim'&&!layers.sim&&!worldError)toggle('sim')
  if(params.get('view')==='guide')show('guide')
  if(params.get('view')==='scan')show('scan')
  if(params.get('view')==='fronts'&&!layers.fronts)toggle('fronts')
}
if(station&&/^[a-z][a-z0-9]{3}$/i.test(station)){
  startup.cancel()
  load({station}).then(()=>{
    if(!state.data.demo&&state.data.station===station.toUpperCase())openRequestedView()
  })
}else{
  const view=params.get('view')
  if(['demo','scan','guide','fronts'].includes(view))startup.cancel()
  if(view==='sim')manualSim=true
  openRequestedView()
  startup.sync()
  startup.resumeGranted(navigator.permissions)
}
