// Reference airports from data/stations.cache.json, rounded to 0.01° to avoid loading the catalog on mobile.
const airports = [
  ['KSEA',-122.31,47.44], ['KSFO',-122.37,37.62], ['KLAX',-118.39,33.94], ['KLAS',-115.16,36.07],
  ['KPHX',-112.00,33.43], ['KSLC',-111.97,40.77], ['KDEN',-104.66,39.85], ['KDFW',-97.02,32.90],
  ['KIAH',-95.36,29.98], ['KMSY',-90.28,30.00], ['KORD',-87.93,41.96], ['KSTL',-90.37,38.75],
  ['KMCI',-94.73,39.30], ['KMSP',-93.23,44.89], ['KATL',-84.44,33.63], ['KMIA',-80.32,25.79],
  ['KJFK',-73.76,40.64], ['KBOS',-71.01,42.36], ['KIAD',-77.45,38.93], ['KDTW',-83.33,42.23],
  ['KCLT',-80.95,35.22], ['KPHL',-75.23,39.87], ['KPDX',-122.61,45.60], ['KGEG',-117.53,47.62],
  ['KBOI',-116.24,43.57], ['KRNO',-119.77,39.51], ['KFAT',-119.72,36.78], ['KSAN',-117.20,32.74],
  ['KTUS',-110.96,32.13], ['KABQ',-106.61,35.04], ['KELP',-106.38,31.81], ['KAMA',-101.72,35.22],
  ['KLBB',-101.82,33.67], ['KSAT',-98.48,29.54], ['KAUS',-97.68,30.21], ['KSHV',-93.82,32.45],
  ['KOKC',-97.60,35.38], ['KTUL',-95.88,36.20], ['KMEM',-89.99,35.06], ['KLIT',-92.24,34.73],
  ['KJAN',-90.08,32.32], ['KMOB',-88.25,30.69], ['KTLH',-84.35,30.39], ['KTPA',-82.54,27.96],
  ['KJAX',-81.69,30.50], ['KMCO',-81.32,28.42], ['KDSM',-93.65,41.53], ['KOMA',-95.90,41.31],
  ['KICT',-97.43,37.65], ['KSGF',-93.39,37.24], ['KGRB',-88.14,44.48], ['KCMH',-82.88,39.99],
  ['KPIT',-80.21,40.48], ['KBUF',-78.74,42.94], ['KBTV',-73.15,44.47], ['KRDU',-78.78,35.89],
  ['KORF',-76.19,36.90], ['KCHS',-80.04,32.90], ['KSAV',-81.20,32.13], ['KSDF',-85.73,38.18],
  ['KBNA',-86.69,36.11], ['KCVG',-84.67,39.04], ['KAVL',-82.54,35.43], ['KBHM',-86.74,33.57],
  ['KMSN',-89.35,43.14], ['KBIL',-108.55,45.81], ['KGTF',-111.38,47.47], ['KJAC',-110.74,43.61],
  ['KCPR',-106.47,42.90], ['KRAP',-103.05,44.05], ['KBIS',-100.76,46.78], ['KFAR',-96.81,46.92],
  ['KDLH',-92.19,46.84], ['KABR',-98.41,45.44], ['KLBF',-100.67,41.12], ['KMAF',-102.21,31.95],
  ['KCRP',-97.51,27.77], ['KBRO',-97.42,25.91], ['KLRD',-99.46,27.55], ['KABI',-99.68,32.41],
  ['KLCH',-93.23,30.13], ['KPWM',-70.30,43.64], ['KBGR',-68.82,44.80], ['KCRW',-81.59,38.38],
  ['KIND',-86.28,39.73], ['KTYS',-83.99,35.82], ['KGRR',-85.52,42.88], ['KROA',-79.97,37.32],
  ['KCAE',-81.12,33.94], ['KALB',-73.80,42.75], ['CYVR',-123.17,49.18], ['CYYC',-114.01,51.12],
  ['CYYZ',-79.63,43.68], ['CYWG',-97.25,49.92], ['CYEG',-113.59,53.31], ['CYUL',-73.74,45.47],
  ['CYHZ',-63.51,44.88], ['CYOW',-75.66,45.31], ['CYYT',-52.75,47.63], ['CYQB',-71.40,46.79],
  ['CYXS',-122.68,53.88], ['CYXE',-106.69,52.17], ['CYQR',-104.67,50.43], ['CYQT',-89.33,48.37],
  ['CYYR',-60.42,53.32], ['CYZF',-114.45,62.48], ['CYXY',-135.06,60.71], ['CYFB',-68.54,63.75],
  ['CYYQ',-94.07,58.74], ['CYGL',-77.70,53.63], ['PANC',-150.03,61.17], ['PAFA',-147.88,64.80],
  ['PAJN',-134.56,58.35], ['PAKN',-156.66,58.68], ['PADQ',-152.49,57.75], ['PABR',-156.78,71.28],
  ['PACD',-162.73,55.22], ['PAOT',-162.61,66.89], ['PHNL',-157.92,21.32], ['MMMX',-99.07,19.44],
  ['MMMY',-100.10,25.77], ['MMUN',-86.86,21.04], ['MMGL',-103.31,20.52], ['MMTJ',-116.98,32.54],
  ['MMMZ',-106.27,23.16], ['MMHO',-111.05,29.10], ['MMMD',-89.66,20.94], ['MMCU',-105.97,28.70],
  ['MMVR',-96.19,19.14], ['MMSD',-109.72,23.16], ['MROC',-84.22,9.99], ['MGGT',-90.53,14.59],
  ['MHTG',-87.22,14.06], ['MSLP',-89.06,13.44], ['MPTO',-79.39,9.06], ['MKJP',-76.80,17.94],
  ['MUHA',-82.41,22.99], ['MYNN',-77.47,25.04], ['TJSJ',-66.01,18.43], ['TXKF',-64.68,32.36],
  ['MDSD',-69.67,18.43], ['MTPP',-72.31,18.58],
]

export const colors = {
  cold:'#59afff', warm:'#ff7377', stationary:'#ffc3cc',
  occluded:'#d393ff', trough:'#ffb346', dryline:'#dc925b'
}
const rad = Math.PI/180, earth = 6371.0088, limit = 2000
const valid = (lon,lat) => Number.isFinite(lon) && Math.abs(lon)<=180 && Number.isFinite(lat) && Math.abs(lat)<=90
const bearing = (x,y) => Math.hypot(x,y)<1e-8 ? 0 : (Math.atan2(x,y)/rad+360)%360
const nearestFirst = (a,b) => a.distance-b.distance

// Spherical azimuthal equidistant projection about the observer. Opposite
// hemisphere points cannot be joined across the projection's antipode.
function projection(observer) {
  const sin = Math.sin(observer.lat*rad), cos = Math.cos(observer.lat*rad)
  return (lon,lat) => {
    if (!valid(lon,lat)) return null
    const d = (lon-observer.lon)*rad, a = Math.sin(lat*rad), b = Math.cos(lat*rad)
    const z = sin*a + cos*b*Math.cos(d)
    if (z<0) return null
    const x = b*Math.sin(d), y = cos*a - sin*b*Math.cos(d)
    const cross = Math.hypot(x,y)
    const scale = cross ? earth*Math.atan2(cross,z)/cross : 0
    return [x*scale,y*scale]
  }
}

function boundary(type,points) {
  let distance = Infinity, nearest
  for (let i=1; i<points.length; i++) {
    const [x,y] = points[i-1], dx = points[i][0]-x, dy = points[i][1]-y
    const squared = dx*dx+dy*dy
    if (!squared) continue
    const t = Math.max(0,Math.min(1,-(x*dx+y*dy)/squared))
    const u = x+t*dx, v = y+t*dy
    const range = Math.hypot(u,v)
    if (range<distance) { distance=range; nearest=[u,v] }
  }
  return distance<=limit ? {type,points,distance,nearest,bearing:bearing(...nearest)} : null
}

// WPC may split a single feature into multiple coded lines. Continue only
// across an exact, unambiguous endpoint with the same feature type. A gap,
// fork or change of classification must stay visible as separate features.
function joinSections(features){
  const lines=features.filter(f=>Array.isArray(f?.points)&&f.points.length>=2)
  const joins=new Map(), seen=new Set(), result=[]
  const key=(line,end)=>{
    const p=end?line.points.at(-1):line.points[0]
    return valid(p?.[0],p?.[1])?[line.type,...p].join('/'):null
  }
  for(const line of lines){
    for(const end of [0,1]){
      const id=key(line,end)
      if(!id)continue
      if(!joins.has(id))joins.set(id,[])
      joins.get(id).push({line,end})
    }
  }
  for(const first of lines){
    if(seen.has(first))continue
    seen.add(first)
    const points=[...first.points]
    for(const side of [0,1]){
      let line=first, end=side
      while(true){
        const neighbors=joins.get(key(line,end))
        if(neighbors?.length!==2)break
        const next=neighbors.find(v=>!seen.has(v.line))
        if(!next)break
        line=next.line;seen.add(line)
        const extension=next.end===side?[...line.points].reverse():line.points
        if(side)points.push(...extension.slice(1))
        else points.unshift(...extension.slice(0,-1))
        end=1-next.end
      }
    }
    result.push({type:first.type,points})
  }
  return result
}

export function regional(analysis,observer) {
  const fronts = [], centers = [], places = []
  if (!valid(observer?.lon,observer?.lat)) return {fronts,centers,places}
  const project = projection(observer)
  for (const feature of joinSections(analysis?.fronts || [])) {
    if (!Object.hasOwn(colors,feature?.type) || !Array.isArray(feature.points)) continue
    let points = []
    function finish() {
      const line = boundary(feature.type,points)
      if (line) fronts.push(line)
      points = []
    }
    for (const vertex of feature.points) {
      const p = project(vertex?.[0],vertex?.[1])
      const prev = points.at(-1)
      // Break implausible jumps rather than drawing chords through the map.
      if (!p || (prev && Math.hypot(p[0]-prev[0],p[1]-prev[1])>5000)) finish()
      if (p) points.push(p)
    }
    finish()
  }
  function add(list,record) {
    const p = project(record.lon,record.lat)
    if (!p) return
    const [x,y] = p, distance = Math.hypot(x,y)
    if (distance<=limit) list.push({...record,x,y,distance,bearing:bearing(x,y)})
  }
  for (const center of analysis?.centers || [])
    if (['high','low'].includes(center?.type) && Number.isFinite(center.pressure)) add(centers,center)
  for (const [station,lon,lat] of airports) if (station!==observer.station) add(places,{station,lon,lat})
  return {fronts:fronts.sort(nearestFirst),centers:centers.sort(nearestFirst),places:places.sort(nearestFirst)}
}

const mint = '#73ffad', ink = '#051b1a', rim = 154, tau = Math.PI*2
function circle(c,x,y,r,fill=false) {
  c.beginPath(); c.arc(x,y,r,0,tau)
  fill ? c.fill() : c.stroke()
}
function line(c,x,y,u,v) {
  c.beginPath(); c.moveTo(x,y); c.lineTo(u,v); c.stroke()
}
function text(c,label,x,y,color,size,weight=600) {
  c.font = weight+' '+size+'px ui-monospace, monospace'
  c.lineWidth = 3; c.strokeStyle = ink; c.strokeText(label,x,y)
  c.fillStyle = color; c.fillText(label,x,y)
}

function grid(c,heading) {
  c.fillStyle = '#061d21'; circle(c,0,0,rim,true)
  c.lineWidth = 0.9
  for (let i=1; i<=4; i++) {
    c.strokeStyle = i===4 ? '#6deea8bb' : '#79e9af46'
    circle(c,0,0,rim*i/4)
  }
  c.save()
  for (let i=0; i<72; i++) {
    if (i%9===0) {
      c.strokeStyle = '#8ee9b838'; line(c,0,0,0,-rim)
    }
    c.strokeStyle = i%9 ? '#8dfbb679' : mint
    line(c,0,-rim,0,-rim+(i%9===0 ? 9 : i%3===0 ? 6 : 3))
    c.rotate(5*rad)
  }
  c.restore()
  const labels = ['N','NE','E','SE','S','SW','W','NW']
  labels.forEach((label,i) => {
    const a=i*45*rad
    text(c,label,169*Math.sin(a),-169*Math.cos(a),i ? '#b4dcca' : mint,i%2 ? 11 : 14)
  })
  if (!Number.isFinite(heading)) return
  c.save(); c.rotate(heading*rad)
  c.beginPath(); c.moveTo(0,0); c.arc(0,0,rim,-110*rad,-70*rad); c.closePath()
  c.fillStyle = '#5aff9e1e'; c.fill()
  c.strokeStyle = '#72ffaba0'; c.setLineDash([3,4]); line(c,0,0,0,-rim); c.setLineDash([])
  c.beginPath(); c.arc(0,0,rim,-110*rad,-70*rad)
  c.lineWidth = 2; c.strokeStyle = mint; c.stroke()
  c.beginPath(); c.moveTo(-5,-rim-3); c.lineTo(0,-rim+6); c.lineTo(5,-rim-3)
  c.fillStyle = mint; c.fill(); c.restore()
}

function strokeFront(c,{points,type},scale,selected) {
  // CODSUS has no reliable motion vector. Keep the strokes non-directional.
  c.save()
  c.beginPath()
  points.forEach(([x,y],i) => i ? c.lineTo(x*scale,-y*scale) : c.moveTo(x*scale,-y*scale))
  const width = selected ? 3.8 : 2.6
  if (type==='trough') c.setLineDash([9,6])
  if (type==='dryline') c.setLineDash([2,4])
  c.lineWidth = width+3; c.strokeStyle = selected ? '#dcfff548' : '#021917a8'; c.stroke()
  c.lineWidth = width
  c.strokeStyle = type==='stationary' ? colors.cold : colors[type]; c.stroke()
  if (type==='stationary') {
    c.strokeStyle = colors.warm; c.setLineDash([11,11]); c.stroke()
  }
  c.restore()
}

export function drawSurface(canvas,region,{radius=800,heading=null,selected=-1,metric=false}={}) {
  const side = Math.min(canvas.clientWidth,canvas.clientHeight) || 360
  const pixels = Math.round(side*Math.min(globalThis.devicePixelRatio || 1,3))
  if (canvas.width!==pixels || canvas.height!==pixels) canvas.width=canvas.height=pixels
  const c = canvas.getContext('2d')
  if (!c) return
  c.save()
  c.setTransform(pixels/360,0,0,pixels/360,pixels/2,pixels/2)
  c.clearRect(-180,-180,360,360)
  c.lineJoin = 'round'; c.textAlign = 'center'; c.textBaseline = 'middle'
  grid(c,heading)
  const scale = rim/radius
  c.save(); c.beginPath(); c.arc(0,0,rim,0,tau); c.clip()
  const target = region.fronts[selected]
  const active = target && target.distance<=radius
  // Reserve the observer, selected fix and pressure centers before placing
  // reference labels. Skip crowded airports as range increases.
  const occupied = [[0,0,15,15]]
  const room = (x,y,w,h) => !occupied.some(([a,b,u,v])=>Math.abs(a-x)<w+u && Math.abs(b-y)<h+v)
  if (active) occupied.push([target.nearest[0]*scale,-target.nearest[1]*scale,8,8])
  const centers = []
  for (const center of region.centers) {
    const x=center.x*scale, y=-center.y*scale
    if (Math.hypot(x,y)>rim-16 || !room(x,y+5,15,15)) continue
    centers.push({type:center.type,pressure:center.pressure,px:x,py:y}); occupied.push([x,y+5,15,15])
  }
  const units = metric ? ' km' : ' mi'
  const range = Math.round(radius/2/(metric ? 1 : 1.609344))+units
  for (const x of [-rim/2,rim/2]) {
    if (!room(x,0,26,9)) continue
    text(c,range,x,0,'#93dfbf',10); occupied.push([x,0,26,9]); break
  }
  let count = 0
  for (const place of region.places) {
    const x=place.x*scale, y=-place.y*scale
    if (Math.hypot(x,y)>rim-18 || !room(x,y+5,21,14)) continue
    occupied.push([x,y+5,21,14])
    c.fillStyle = '#9ccec0'; circle(c,x,y,1.8,true)
    text(c,place.station,x,y+10,'#acccca',10,500)
    if (++count===12) break
  }
  for (const front of region.fronts)
    if (front!==target && front.distance<=radius) strokeFront(c,front,scale,false)
  if (active) {
    strokeFront(c,target,scale,true)
    const x=target.nearest[0]*scale, y=-target.nearest[1]*scale
    c.strokeStyle = '#fff'; c.lineWidth=1.6; circle(c,x,y,6)
  }
  for (const {type,pressure,px,py} of centers) {
    const high=type==='high'
    text(c,high?'H':'L',px,py,high ? '#7fc5ff' : '#ff878c',19,800)
    text(c,String(pressure),px,py+14,'#f0fffa',11)
  }
  c.fillStyle = ink; circle(c,0,0,6,true)
  c.fillStyle = mint; circle(c,0,0,3.5,true)
  c.strokeStyle = mint; c.lineWidth=1.5; circle(c,0,0,8)
  c.restore(); c.restore()
}
