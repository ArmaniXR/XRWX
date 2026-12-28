// Original sky studies inspired by shrimbly/cloud-field-guide. No external
// engine, photography, audio or terrain is embedded. Profiles use the WMO
// International Cloud Atlas temperate levels, which deliberately overlap.
const entries = [
  ['Cu','Cumulus','Low base','Look for separate heaps with bright, crisp turrets above a darker, level base.','A tall, cauliflower-shaped cloud may be towering cumulus (TCU).','Cb'],
  ['Cb','Cumulonimbus','Low base','A deep tower develops a smoother or fibrous crown. It can spread into an anvil.','Rain may hide the base while the top reaches the high level.','Cu'],
  ['Sc','Stratocumulus','Low','Broad rolls or rounded clumps form a deck with shaded undersides and occasional gaps.','Well above the horizon, most clumps appear wider than 5°.','Ac'],
  ['St','Stratus','Low','A low blanket has a smooth underside. Wisps can hang below it, sometimes with drizzle.','Look for the flatter base compared with stratocumulus.','Sc'],
  ['Ns','Nimbostratus','Middle body','Steady rain or snow blurs the bottom of a thick, dark sheet. Ragged scraps can drift below.','The base often drops into the low level.','As'],
  ['As','Altostratus','Middle','A broad gray sheet softens the light. The solar disk may look blurred through thinner parts.','The sheet can extend into the high level. A halo favors cirrostratus.','Cs'],
  ['Ac','Altocumulus','Middle','Rows of rounded patches often show a mix of white tops and shaded sides.','Well above the horizon, most patches span about 1° to 5°.','Cc'],
  ['Cc','Cirrocumulus','High','Look for grains or ripples arranged in fine rows with very little shading.','Well above the horizon, most grains appear less than 1° wide.','Ac'],
  ['Cs','Cirrostratus','High','A pale, thin veil spreads across the sky. A halo may surround the Moon or Sun.','Its continuous veil differs from separate cirrus streaks.','Ci'],
  ['Ci','Cirrus','High','Separate silky strands of ice sweep across blue sky, sometimes curling at one end.','Check for fine fibers instead of regularly spaced grains.','Cc']
]
export const guideEntries = entries.map(([code,name,level,description,detail,compare]) => ({
  code,name,level,description,detail,compare,
  // Each unit uses the Atlas's published approximate limits.
  band: level.startsWith('Low') ? [0,2] : level==='High' ? [5,13] : [2,7],
  bandFt: level.startsWith('Low') ? [0,6500] : level==='High' ? [16500,45000] : [6500,23000]
}))
export const xrGuide = guideEntries.map(({code,name,description})=>({code,name,description}))
const byCode = code => {
  const key=String(code||'').toUpperCase()
  return guideEntries.find(entry=>entry.code.toUpperCase()===(key==='TCU'?'CU':key))
}
const looks = {'Wispy streaks':['Ci','Cs'],'Puffy or cellular':['Cu','Sc','Ac','Cc'],'Uniform layer':['St','As','Cs','Ns']}

export function guideHint({data,scan,initial}={}){
  const report=data?.clouds?.find(l=>l.type==='CB'||l.type==='TCU')
  const options=Object.hasOwn(looks,scan?.label) ? looks[scan.label] : []
  const first=byCode(initial)||byCode(report?.type)||byCode(options[0])||guideEntries[0]
  return {first,report,options}
}

// The same standalone vector plate can be decoded by an <img> or drawn into
// a headset canvas. Every interpolated value is local to the renderer.
const lights={
  day:['#15478c','#5ba5d6','#f5e8c6','#fffced','#e1ebf8','#798eaa','#394e70','#254566'],
  dusk:['#29346a','#d17a86','#ffd488','#ffdf9a','#f99b74','#915975','#463c64','#302d50'],
  night:['#041129','#163560','#617d99','#e2f3ff','#8aa8cd','#445f87','#273b5b','#10213e']
}
const repeat=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('')
const path=(d,fill,opacity=1)=>`<path d="${d}" fill="${fill}" opacity="${opacity}"/>`
const orb=(x,y,r,fill,opacity=1)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" opacity="${opacity}"/>`
const group=(x,y,w,h,content)=>`<g transform="translate(${x} ${y}) scale(${w} ${h})">${content}</g>`
const gradient=(id,colors)=>`<linearGradient id="${id}" x2="0%" y2="100%">${colors.map((color,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${color}"/>`).join('')}</linearGradient>`
const lit='url(#lit)', veil='url(#veil)', shadow='url(#shade)'
function plate(code,light){
  const [top,mid,rim,sun,white,gray,deep,hill]=lights[light]
  const defs=gradient('sky',[top,mid,rim])+gradient('lit',[sun,white,gray])+
    gradient('shade',[white,gray,deep])+gradient('veil',[sun,white])+
    `<radialGradient id="glow"><stop stop-color="${sun}"/><stop offset="1" stop-color="${sun}" stop-opacity="0"/></radialGradient>`
  const night=light==='night'
  const sunX=code==='Cs'||code==='As'?215:287
  const sunY=code==='Cs'||code==='As'?65:light==='dusk'?116:37
  const stars=night?repeat(38,i=>orb((i*149+39)%353,(i*i*61+31)%123,0.4+(i%4)*0.19,sun,.72)):''
  const glow=orb(sunX,sunY,64,'url(#glow)',.39)+orb(sunX,sunY,night?9:11,sun)
  const hillPath='M0 133L26 129L45 132L78 124L91 126L125 136L147 131L180 138L224 126L258 132L287 125L320 132L344 124L360 124V160H0Z'
  const terrain=path(hillPath,hill,.45)+path('M0 137L42 142L66 139L101 143L151 147L178 142L220 141L243 138L282 142L336 133L360 134V160H0Z',hill,.8)+
    path('M0 142Q68 156 183 150T360 145V160H0Z','#071c34',.76)
  const rain=(x,y,width,count)=>group(x,y,1,1,repeat(count,i=>{
    const a=Math.round(i*width/count)
    return path(`M${a} 0l-15 79h${1+i%4}l15-79Z`,deep,.16+(i%5)*.04)
  }))
  const heap=path('M0 0Q-5-11 7-14Q8-24 21-23Q19-35 33-38Q35-50 49-48Q65-53 69-35Q78-36 81-23Q94-22 95-11Q108-10 105 0Q44 4 0 0Z',lit)+
    path('M7-14Q7-24 23-21Q21-35 36-36Q45-46 55-31Q73-33 75-17Q86-19 87-6L75-3L15-3Z',lit,.88)+
    path('M1-1Q5-13 21-8Q25-22 44-20Q56-27 62-13Q77-16 82-7Q94-10 104 0Q40 5 1-1Z',shadow,.63)
  function rolls(gap,rows,scale){
    return repeat(rows,i=>repeat(Math.ceil(370/gap)+1,j=>{
      const x=j*gap-(i%2)*gap/2
      const y=20+i*(82/rows)+Math.round(7*Math.cos(j*.64))+Math.round(3*Math.sin(i+j))
      const w=scale*(.89+((i*17+j*19)%6)*.05)
      return group(x,y,+w.toFixed(2),+(w*.75).toFixed(2),
        path('M-16 2Q-17-4-9-6Q-5-12 5-9Q11-8 12-5Q20-2 16 2Q12 6 1 5Q-12 7-16 2Z',code==='Cc'?veil:lit))
    }))
  }
  const wisp=path('M0 40Q59 4 143 4Q173 5 192-7Q175 12 146 11Q54 11 0 40Z',veil,.9)+
    path('M18 39Q58 15 156 12Q68 19 18 39M48 38Q95 16 140 17Q91 21 48 38M66 15Q109-3 151 1Q109 3 66 15',veil,.73)
  const scenes={
    Cu:()=>group(-9,107,.63,.64,heap)+group(259,115,.84,.69,heap)+group(70,101,1.54,1.48,heap),
    Cb:()=>rain(124,94,86,35)+path('M98 111Q91 100 99 93Q87 84 99 72Q86 55 101 46Q79 45 62 23Q58 13 78 17Q85 3 114 12Q122 2 149 8Q176 10 192 20Q237 22 306 15Q275 36 215 42Q205 55 213 74Q221 82 215 92Q236 96 229 111Q172 115 98 111Z',shadow)+
      path('M178 24Q239 24 307 15Q273 27 200 32L185 43Z',sun,.57)+group(77,82,.85,1.02,heap)+group(46,111,1.07,.84,heap)+group(183,111,.7,.6,heap),
    Sc:()=>rolls(69,3,2.25),
    St:()=>path('M0 0H360V96Q338 102 303 98Q240 101 203 98Q151 103 90 99L0 102Z',shadow)+
      path('M0 86Q99 77 176 89T360 78V94Q306 95 196 95T0 98Z',deep,.24)+path('M72 108Q102 103 153 107Q133 110 72 108Z',deep,.48),
    Ns:()=>rain(0,67,375,112)+path('M0 0H360V72Q313 85 265 75Q211 89 180 76Q111 89 63 76Q25 80 0 73Z',shadow)+
      path('M-10 54Q54 61 101 53T211 54T380 42V65Q317 84 237 71Q143 84 67 71L0 75Z',deep,.6)+
      path('M25 98Q44 84 54 91Q61 85 74 91L108 93Q72 96 47 96L23 100ZM216 91Q241 77 252 86Q283 83 321 94Q257 93 216 91Z',deep,.66),
    As:()=>path('M0 0H360V129Q160 105 0 133Z',shadow,.74)+orb(215,65,38,'url(#glow)',.59)+
      repeat(7,i=>path(`M0 ${i*15}q110 5 360 -16v3q-184 21-360 19Z`,white,.1)),
    Ac:()=>rolls(38,4,1.04),
    Cc:()=>rolls(15,6,.39),
    Cs:()=>path('M0 0H360V128Q188 87 0 126Z',veil,.33)+group(-10,45,1.4,.68,wisp)+group(100,6,1.72,.75,wisp)+
      `<circle cx="215" cy="65" r="49" stroke="${sun}" stroke-width="4" opacity=".42" fill="none"/><circle cx="215" cy="65" r="46" stroke="#ffbf96" stroke-width="1" opacity=".52" fill="none"/>`,
    Ci:()=>group(49,17,1.08,.94,wisp)+group(-15,53,.88,.77,wisp)+group(151,62,.97,.85,wisp)
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="320" viewBox="0 0 360 160"><defs>${defs}</defs><rect width="360" height="160" fill="url(#sky)"/>${stars}${glow}${scenes[code]()}${terrain}</svg>`
}
export function guideImage(code,light='day'){
  const svg=plate(byCode(code)?.code||'Cu',Object.hasOwn(lights,light)?light:'day')
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
}

function add(parent,tag,cls='',text=''){
  const el=document.createElement(tag)
  if(cls)el.className=cls
  if(text)el.textContent=text
  parent.append(el)
  return el
}
function control(parent,text,label,action){
  const b=add(parent,'button','',text)
  b.type='button'
  b.setAttribute('aria-label',label)
  b.title=label
  b.addEventListener('click',action)
  return b
}
function link(parent,text,href){
  const a=add(parent,'a','',text)
  a.href=href
  a.target='_blank'
  a.rel='noopener noreferrer'
}
function svg(parent,tag,attrs){
  const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value)
  parent.append(el)
  return el
}

// Every genus uses the same altitude axis. Only reported cloud bases get
// diamonds. Vertical visibility reports are not cloud base measurements.
function altitude(parent,data,metric){
  const bases=(data?.clouds||[]).map(layer=>layer.baseFt).filter(ft=>Number.isFinite(ft)&&ft>=0)
  const extent=metric?15:50000
  const scale=ft=>metric?ft*.0003048:ft
  const x=v=>16+v/extent*316
  const unit=metric?'km':'ft'
  const band=add(parent,'div','cg-band')
  const level=add(band,'strong')
  add(band,'span','','Temperate · AGL')
  const axis=svg(parent,'svg',{viewBox:'0 0 348 34','aria-hidden':'true'})
  svg(axis,'rect',{x:16,y:5,width:316,height:7,rx:3,fill:'#405368'})
  const active=svg(axis,'rect',{y:5,height:7,rx:3,fill:'var(--mint)'})
  for(let i=0;i<=5;i++){
    const v=extent*i/5,px=x(v)
    svg(axis,'path',{d:`M${px} 14v3`,stroke:'#b8ccde','stroke-width':1})
    svg(axis,'text',{x:px,y:31,fill:'#b8ccde','text-anchor':'middle','font-size':12})
      .textContent=metric||v===0?v:v/1000+'k'
  }
  for(const ft of bases){
    if(scale(ft)>extent)continue
    svg(axis,'path',{d:`M${x(scale(ft))} 1l6 7-6 7-6-7Z`,stroke:'#081d32','stroke-width':1.4,fill:'white'})
  }
  if(bases.length){
    const marks=bases.map(ft=>metric?Math.round(ft*.3048).toLocaleString('en-US'):ft.toLocaleString('en-US'))
    const source=data.demo?'Sample METAR':data.stale?'Older METAR':'METAR'
    const overflow=bases.some(ft=>scale(ft)>extent)?' · Some above scale':''
    add(parent,'p','cg-bases',`◆ ${source} bases · ${marks.join(' / ')} ${metric?'m':'ft'}${overflow}`)
  }
  return entry=>{
    const [lo,hi]=metric?entry.band:entry.bandFt
    const label=v=>v.toLocaleString('en-US')
    level.textContent=`${entry.level} · ${label(lo)}–${label(hi)} ${unit}`
    active.setAttribute('x',x(lo))
    active.setAttribute('width',x(hi)-x(lo))
  }
}

export function appendGuide(el,{data,metric=false,scan,initial}={}){
  const {first,report,options}=guideHint({data,scan,initial})
  const root=add(el,'section','cloud-guide')
  let entry=first,light='day'
  const head=add(root,'div','cg-head')
  const step=by=>show(guideEntries[(guideEntries.indexOf(entry)+by+guideEntries.length)%guideEntries.length])
  control(head,'‹','Previous cloud',()=>step(-1))
  const title=add(head,'h2')
  title.setAttribute('aria-live','polite')
  title.tabIndex=-1
  const code=add(title,'span')
  const name=add(title,'b')
  control(head,'›','Next cloud',()=>step(1))
  const picture=add(root,'img','cg-plate')
  picture.width=720
  picture.height=320
  const group=(cls,label)=>{
    const g=add(root,'div',cls)
    g.setAttribute('role','group')
    g.setAttribute('aria-label',label)
    return g
  }
  const sky=group('cg-light','Illustration lighting')
  const lighting=Object.keys(lights).map(key=>control(sky,key,'Show '+key+' lighting',()=>{
    light=key
    paint()
  }))
  const description=add(root,'p','cg-text')
  const updateBand=altitude(add(root,'div','cg-profile'),data,metric)
  const compare=control(root,'','Compare clouds',()=>show(byCode(entry.compare)))
  compare.className='cg-compare'
  const grid=group('cg-list','Cloud genera')
  const buttons=guideEntries.map(e=>control(grid,e.code,e.code+' · '+e.name,()=>show(e)))
  if(report){
    const hint=add(root,'div','cg-hint')
    const genus=report.type==='CB'?'cumulonimbus':'towering cumulus'
    add(hint,'span','',(data.demo?'Sample METAR':data.stale?'Older METAR':'METAR')+' reports '+genus+'.')
    control(hint,report.type,'View '+genus,()=>show(byCode(report.type)))
  }
  if(options.length){
    add(root,'p','cg-scan',`Camera texture · ${scan.label}. Compare these shapes by eye.`)
    const hint=group('cg-hint','Possible shapes to compare')
    for(const key of options)control(hint,key,byCode(key).name,()=>show(byCode(key)))
  }
  const note=add(root,'p','cg-note','Height and texture alone can’t identify a genus. The green band shows approximate ')
  link(note,'WMO levels','https://cloudatlas.wmo.int/en/some-useful-concepts-levels.html')
  note.append(' above local ground for temperate regions.')
  const credit=add(root,'p','cg-note','Original illustrations inspired by ')
  link(credit,'shrimbly’s Cloud Field Guide','https://github.com/shrimbly/cloud-field-guide')
  credit.append(' (')
  link(credit,'MIT code','https://github.com/shrimbly/cloud-field-guide/blob/main/LICENSE')
  credit.append(') and Cloud Lab by Lovis Odin. ')
  link(credit,'Explore the full guide ↗','https://cloudfieldguide.app')
  function paint(){
    picture.src=guideImage(entry.code,light)
    picture.alt=entry.name+' illustration · '+light
    lighting.forEach(button=>button.setAttribute('aria-pressed',String(button.textContent===light)))
  }
  function show(next){
    entry=next
    code.textContent=next.code
    name.textContent=next.name
    description.textContent=next.description+' '+next.detail
    updateBand(next)
    const label='Compare '+byCode(next.compare).name
    compare.textContent=label+' →'
    compare.title=label
    compare.setAttribute('aria-label',label)
    buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(guideEntries[i]===next)))
    paint()
    const panel=root.closest('dialog')
    if(panel?.scrollTop>0){
      panel.scrollTop=0
      title.focus({preventScroll:true})
    }
  }
  show(first)
}
