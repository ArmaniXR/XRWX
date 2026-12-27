// Create nodes rather than interpolating provider strings into markup.
function add(parent, tag, cls, text) {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  if (text != null) el.textContent = text
  parent.append(el)
  return el
}

function vector(parent, tag, attrs, text) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k,v] of Object.entries(attrs)) n.setAttribute(k, v)
  if (text != null) n.textContent = text
  parent.append(n)
  return n
}

function localClock(weather) {
  const formats = ['clock','day','full'].map(key => new Intl.DateTimeFormat('en-US', {
    timeZone: weather.timeZone || 'UTC', hourCycle: 'h23',
    ...(key === 'day' ? {} : { hour:'2-digit', minute:'2-digit' }),
    ...(key === 'clock' ? {} : { weekday:'short', day:'numeric', month:'short' }),
    ...(key === 'full' ? { timeZoneName:'short' } : {})
  }))
  return (time, format = 0) => formats[format].format(new Date(time))
}

const pct = n => Number.isFinite(n) ? Math.round(n) + '%' : '—'
const mint = '#76ffda', blue = '#62bcff', lilac = '#d3baff'
const cap = (v, min, max) => Math.max(min, Math.min(v, max))

// Two labeled scales keep temperature separate from cloud cover and PoP.
function trend(parent, hours, temps, clock, select) {
  const count = hours.length
  const chart = vector(parent, 'svg', { class:'wx-trend', viewBox:'0 0 360 177',
    role:'slider', tabindex:0, 'aria-label':'Forecast hour', 'aria-valuemin':1, 'aria-valuemax':count })
  const numeric = temps.filter(Number.isFinite)
  const lo = numeric.length ? Math.min(...numeric) : 0
  const hi = numeric.length ? Math.max(...numeric) : 0
  const step = Math.max(1, Math.ceil((hi - lo + 2) / 4))
  const floor = Math.floor((hi + lo) / 2) - 2 * step
  const x = i => count === 1 ? 178 : 36 + 284 * i / (count - 1)
  const y = pct => 146 - 1.28 * cap(pct,0,100)
  const tempY = n => y(25 * (n - floor) / step)
  const label = (x,y,anchor,fill,value) => vector(chart,'text', {x,y,'text-anchor':anchor,fill}, value)
  for (let i=0; i<=4; i++) {
    const pos = y(i * 25)
    vector(chart,'path',{d:'M30 '+pos+'H326', stroke:'#c2dfff', opacity:0.18})
    if (numeric.length) label(26,pos+4,'end',mint, (floor+i*step)+'°')
    label(330,pos+4,'start','#c6d8ef',i*25+'%')
  }
  const tickCount = Math.min(5,count)
  for (let i=0; i<tickCount; i++) {
    const k = Math.round(i * (count-1) / Math.max(1,tickCount-1))
    label(x(k),168,'middle','#c6d8ef',clock(hours[k].time))
  }
  const width = Math.min(16, 185 / count)
  hours.forEach((h,i) => {
    if (h.precipPct > 0) vector(chart, 'rect', { x:x(i)-width/2, y:y(h.precipPct),
      width, height:146-y(h.precipPct), rx:2, fill:blue, opacity:0.56 })
  })
  function line(values, project, color, dashed) {
    // Gaps in a provider feed must remain visible.
    let d = '', join = false
    values.forEach((n,i) => {
      if (!Number.isFinite(n)) { join = false; return }
      if (i && Date.parse(hours[i].time)-Date.parse(hours[i-1].time) > 5400000) join = false
      d += (join ? 'L' : 'M') + x(i) + ' ' + project(n) + ' '
      vector(chart,'circle',{cx:x(i),cy:project(n),r:dashed ? 1.6 : 2, fill:color})
      join = true
    })
    if (d) vector(chart,'path',{ d, fill:'none', stroke:color, 'stroke-width':dashed ? 1.8 : 2.5,
      'stroke-dasharray':dashed ? '5 5' : 'none', 'stroke-linejoin':'round' })
  }
  line(hours.map(h => h.skyPct), y, lilac, true)
  line(temps, tempY, mint, false)
  const cursor = vector(chart, 'g', {})
  const point = e => {
    const rect = chart.getBoundingClientRect()
    select(Math.round(((e.clientX - rect.left) * 360 / rect.width - 36) / 284 * (count - 1)))
  }
  chart.addEventListener('pointerdown', e => { chart.setPointerCapture(e.pointerId); point(e) })
  chart.addEventListener('pointermove', e => { if (chart.hasPointerCapture(e.pointerId)) point(e) })
  chart.addEventListener('keydown', e => {
    const i = Number(chart.getAttribute('aria-valuenow'))-1
    const targets = { ArrowRight:i+1, ArrowUp:i+1, ArrowLeft:i-1, ArrowDown:i-1, Home:0, End:count-1 }
    if (Object.hasOwn(targets,e.key)) {
      e.preventDefault()
      e.stopPropagation()
      select(targets[e.key])
    }
  })
  return (i, caption) => {
    cursor.replaceChildren()
    vector(cursor,'path',{d:'M'+x(i)+' 12V151',stroke:'white',opacity:0.75})
    if (Number.isFinite(temps[i])) vector(cursor,'circle',{ cx:x(i),cy:tempY(temps[i]),
      r:5,fill:mint, stroke:'#0b2035','stroke-width':2 })
    chart.setAttribute('aria-valuenow',i+1)
    chart.setAttribute('aria-valuetext',caption)
  }
}

export function appendForecast(el, weather, metric) {
  const hours = weather.hourly
  const clock = localClock(weather)
  if (!hours.length) {
    add(el,'p','wx-muted',weather.errors.forecast || 'No hourly forecast available for this location.')
    return
  }
  const temps = hours.map(h => Number.isFinite(h.tempC) ? (metric ? h.tempC : h.tempC*1.8+32) : null)
  const temp = i => temps[i] == null ? '—' : Math.round(temps[i]) + (metric ? '°C' : '°F')
  const wind = h => metric && /\bmph\b/.test(h.wind) ? h.wind.replace(/\d+(?:\.\d+)?/g,
    n => Math.round(Number(n)*1.609344)).replace('mph','km/h') : h.wind
  const area = add(el,'section','wx-outlook')
  if (weather.demo) add(area,'div','wx-sample','Sample forecast')
  const picker = add(area,'div','wx-picker')
  const previous = add(picker,'button',null,'‹')
  previous.setAttribute('aria-label','Previous hour')
  const time = add(picker,'strong')
  const next = add(picker,'button',null,'›')
  next.setAttribute('aria-label','Next hour')
  const summary = add(area,'div','wx-summary')
  const condition = add(summary,'strong')
  const breeze = add(summary,'span')
  const legend = add(area,'div','wx-legend')
  const values = ['Temp','Precip chance','Sky cover'].map(key => {
    const item = add(legend,'span')
    add(item,'b',null,key)
    return add(item,'strong')
  })
  const mark = trend(area,hours,temps,clock,select)
  add(area,'div','wx-muted','Tap or drag across the chart to inspect an hour.')
  if (!hours.some(h => h.skyPct != null)) add(area,'div','wx-muted','Sky cover unavailable.')
  const list = add(el, 'div','wx-hours')
  const rows = hours.map((h,i) => {
    if (!i || clock(h.time,1) !== clock(hours[i-1].time,1)) {
      add(list,'div','wx-day',clock(h.time,1))
      const key = add(list,'div','wx-key')
      for (const label of ['Time','Temp','Precip','Sky']) add(key,'span',null,label)
    }
    const row = add(list,'button','wx-hour')
    row.setAttribute('aria-label', [clock(h.time,2),temp(i),'Precipitation '+pct(h.precipPct),
      'Sky cover '+pct(h.skyPct),h.summary,wind(h)].join(', '))
    for (const label of [clock(h.time),temp(i),pct(h.precipPct),pct(h.skyPct)]) add(row,'span',null,label)
    add(row,'div',null,[h.summary,wind(h)].filter(Boolean).join(' · '))
    row.addEventListener('click',() => {
      select(i)
      area.scrollIntoView({ block:'nearest' })
    })
    return row
  })
  let index = 0
  function select(i) {
    rows[index].removeAttribute('aria-current')
    index = cap(i,0,hours.length-1)
    const h = hours[index]
    previous.disabled = index === 0
    next.disabled = index === hours.length-1
    time.textContent = clock(h.time,2)
    condition.textContent = h.summary || 'Hourly outlook'
    breeze.textContent = wind(h)
    const labels = [temp(index),pct(h.precipPct),pct(h.skyPct)]
    values.forEach((value,k) => { value.textContent = labels[k] })
    rows[index].setAttribute('aria-current','time')
    mark(index,rows[index].getAttribute('aria-label'))
  }
  previous.addEventListener('click',() => select(index-1))
  next.addEventListener('click',() => select(index+1))
  select(0)
}

// North-up local projection with the forecast point included in the extent.
// Polygons can contain holes and can span the antimeridian.
function outline(parent, geometry, weather, example) {
  const { lat, lon } = weather
  const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates] :
    geometry?.type === 'MultiPolygon' ? geometry.coordinates : []
  if (!polygons?.length || !Number.isFinite(lat) || !Number.isFinite(lon)) return false
  const cos = Math.cos(lat * Math.PI / 180)
  let left=0, right=0, top=0, bottom=0
  const shapes = polygons.map(poly => poly.map(ring => ring.map(([lng,latitude]) => {
    const x = ((lng-lon+540)%360-180)*111.2*cos
    const y = (lat-latitude)*111.2
    left = Math.min(left,x)
    right = Math.max(right,x)
    top = Math.min(top,y)
    bottom = Math.max(bottom,y)
    return [x,y]
  })))
  const scale = Math.min(262/(right-left),146/(bottom-top))
  if (!Number.isFinite(scale)) return false
  const cx = 161-scale*(left+right)/2
  const cy = 91-scale*(top+bottom)/2
  const map = vector(parent,'svg',{viewBox:'0 0 340 210',class:'wx-map',role:'img',
    'aria-label':(example ? 'Simulated' : 'NWS') + ' alert boundary and selected point. North is up.'})
  for (let i=0; i<340; i+=34) {
    vector(map,'path',{d:'M'+i+' 0V210M0 '+i+'H340',stroke:'#b8ccde',opacity:0.09})
  }
  for (const poly of shapes) {
    const d = poly.map(ring => 'M'+ring.map(([x,y]) =>
      (cx+x*scale).toFixed(1)+' '+(cy+y*scale).toFixed(1)).join('L')+'Z').join('')
    vector(map,'path',{d,fill:'currentColor','fill-rule':'evenodd','fill-opacity':0.17,
      'stroke-linejoin':'round',stroke:'currentColor','stroke-width':2})
  }
  vector(map,'circle',{cx,cy,r:11,fill:mint,opacity:0.23})
  vector(map,'circle',{cx,cy,r:5,fill:mint,stroke:'#0b2035','stroke-width':2})
  vector(map,'text',{x:318,y:19,fill:'white','text-anchor':'middle'},'N')
  vector(map,'path',{d:'M318 24L324 43L318 39L312 43Z',fill:'white'})
  const power = 10 ** Math.floor(Math.log10(74/scale))
  const km = power * [5,2,1].find(n => n * power * scale <= 74.001)
  vector(map,'path',{d:'M16 188v5h'+(km*scale)+'v-5',stroke:'white', fill:'none'})
  vector(map,'text',{x:24+km*scale,y:195,fill:'white'},Number(km.toPrecision(2))+' km')
  const legend = add(parent,'div','wx-mapkey')
  add(legend,'span',null,'Selected point')
  add(legend,'span',null,example ? 'Simulated boundary' : 'NWS boundary')
  return true
}

function alertCard(el, alert, weather, clock, expanded) {
  const card = add(el,'details','wx-alert')
  card.dataset.level = alert.severity
  card.open = expanded
  const head = add(card,'summary')
  add(head,'span',null,alert.severity+' · Expires '+clock(alert.expires,2))
  add(head,'strong',null,alert.event)
  if (alert.instruction) add(card,'div','wx-instructions',alert.instruction)
  if (!outline(card,alert.geometry,weather,false))
    add(card,'div','wx-muted','NWS did not supply a polygon for this alert.')
  if (alert.area) add(card,'div','wx-area',alert.area)
  if (alert.headline && alert.headline !== alert.event) add(card,'div','wx-message',alert.headline)
  if (alert.description) add(card,'div','wx-message',alert.description)
}

export function appendWarnings(el, weather) {
  const clock = localClock(weather)
  if (weather.demo) {
    add(el,'p','wx-muted','Live alerts are off in the sky demo. Choose a station or use your location to check NWS alerts.')
    const btn = add(el,'button','wx-example','Show a simulated warning area')
    btn.setAttribute('aria-expanded','false')
    const sample = add(el,'div','wx-alert')
    sample.hidden = true
    add(sample,'div','wx-sample','Simulation · No live warning data')
    const coords = [[-0.20,-0.08],[0.05,-0.12],[0.17,0.09],[-0.14,0.12],[-0.20,-0.08]]
    outline(sample,{ type:'Polygon', coordinates:[coords.map(([x,y]) => [weather.lon+x,weather.lat+y])] },weather,true)
    btn.addEventListener('click', () => {
      sample.hidden = !sample.hidden
      btn.setAttribute('aria-expanded',String(!sample.hidden))
      btn.textContent = sample.hidden ? 'Show a simulated warning area' : 'Hide simulation'
    })
    return
  }
  const unavailable = weather.errors.alerts
  const stale = !weather.fetchedAt || Date.now() - Date.parse(weather.fetchedAt) > 5*60000
  if (unavailable) add(el,'p','wx-muted',unavailable+'. Check weather.gov for current information.')
  else {
    if (weather.fetchedAt) add(el,'div','wx-muted','NWS check · '+clock(weather.fetchedAt,2))
    if (stale) add(el,'p','wx-muted','This snapshot may be out of date. Refresh for current alerts.')
    else if (!weather.alerts.length) add(el,'p','wx-message','No active NWS alerts returned for this point.')
  }
  weather.alerts.forEach((alert,i) => alertCard(el,alert,weather,clock,i===0))
  const link = add(el,'a','wx-example','Open weather.gov ↗')
  link.href = 'https://www.weather.gov/'
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
}
