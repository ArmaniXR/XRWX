import {regional,drawSurface,colors} from './surface.js'
import {bearing} from './instruments.js'
const names={cold:'Cold front',warm:'Warm front',stationary:'Stationary front',occluded:'Occluded front',dryline:'Dryline',trough:'Trough / boundary'}
const units=metric=>metric?' km':' mi'
const km=(m,metric)=>m*(metric?1:1.609344)
const dist=(n,metric)=>'~'+Math.round(n/km(1,metric))+units(metric)
const age=analysis=>Date.now()-Date.parse(analysis.valid)
const recent=a=>a&&age(a)<6*3600000&&age(a)>=-600000
const title=f=>names[f.type]||'Boundary'
const bearingString=f=>String(Math.round(f.bearing)%360).padStart(3,'0')+'° '+bearing(f.bearing)
const stamp=a=>a.valid.slice(5,10)+' · '+a.valid.slice(11,16)+'Z'
export function createBoundaries(state,pose,changed){
  let analysis,region,center,loading=false,failed=false,selected=0,lastTry=0
  let range=0
  function sync(){
    const pos=[state.data.lat,state.data.lon].join('/')
    if(!recent(analysis)){region=analysis=null}
    if(analysis&&(!region||pos!==center)){
      center=pos;region=regional(analysis,state.data);selected=0;range=0
    }
    const f=region?.fronts[selected]
    state.front=state.layers.fronts&&f?{...f,color:colors[f.type],
      label:title(f)+' · '+dist(f.distance,state.metric)}:null
  }
  async function refresh(force=false){
    if(loading||!state.layers.fronts)return
    const interval=failed?60000:600000
    if(!force&&Date.now()-lastTry<interval&&(failed||recent(analysis)))return
    lastTry=Date.now();loading=true;failed=false
    changed()
    const request=new AbortController()
    const timer=setTimeout(()=>request.abort(),16000)
    try{
      const res=await fetch('/api/fronts',{signal:request.signal,cache:'no-store'})
      if(!res.ok)throw Error()
      const a=await res.json()
      if(!recent(a)||!Array.isArray(a.fronts)||!Array.isArray(a.centers))throw Error()
      if(a.valid!==analysis?.valid||a.resolutionDeg!==analysis?.resolutionDeg){
        analysis=a;region=null
      }
    }catch{failed=true}
    finally{clearTimeout(timer);loading=false;changed()}
  }
  function summary(){
    if(!state.layers.fronts)return ''
    if(!analysis)return loading?'Loading WPC analysis…':'WPC analysis unavailable'
    const f=state.front
    return (f?f.label+' '+bearingString(f):'No boundaries within '+dist(2000,state.metric))+' · '+analysis.valid.slice(11,16)+'Z'+(failed?' · Cached':'')
  }
  function draw(){
    const canvas=document.getElementById('surface')
    if(!canvas||!region)return
    drawSurface(canvas,region,{radius:km(range,state.metric),heading:pose.heading,selected,metric:state.metric})
  }
  function panel({body,child,button,note,title:heading,manual,focus,close}){
    sync()
    if(!analysis){
      note(loading?'Checking the latest NOAA surface analysis…':'A recent NOAA analysis could not be loaded. Boundaries are hidden until an analysis is available.')
      if(!loading)button('Retry WPC analysis',()=>refresh(true),true)
      return
    }
    const {metric,data}=state
    const f=region.fronts[selected]
    child(body,'p','Valid '+stamp(analysis)+' · '+analysis.resolutionDeg+'° coordinates'+(failed?' · Cached':loading?' · Updating…':'')).id='analysisTime'
    if(data.demo)child(body,'div','Latest WPC data at KSHV. The demo weather is a separate sample.','note')
    const choices=metric?[250,500,1000,2000]:[150,300,600,1250]
    const autoRadius=()=>choices.find(n=>km(n,metric)>Math.max(400,(f?.distance||0)*1.15))||choices.at(-1)
    if(!choices.includes(range))range=autoRadius()
    const canvas=child(body,'canvas')
    canvas.id='surface'
    canvas.setAttribute('role','img')
    canvas.setAttribute('aria-label','North-up surface analysis centered on '+(data.station||'your point')+' with range rings and a viewing wedge.')
    const keys=child(body,'div');keys.id='frontKeys'
    function swatch(el,type){
      const mark=child(el,'i',null,'front-rule '+type)
      for(const [name,value] of [['line-color',colors[type]],['cold',colors.cold],['warm',colors.warm]])mark.style.setProperty('--'+name,value)
    }
    for(const [type,name] of Object.entries(names)){
      if(!region.fronts.some(b=>b.type===type&&b.distance<=km(range,metric)))continue
      const key=child(keys,'span')
      swatch(key,type)
      child(key,'span',name)
    }
    const label=child(body,'label','Map radius','row')
    const radius=child(label,'select')
    for(const val of choices){
      const option=child(radius,'option',val+units(metric))
      option.value=val;option.selected=val===range
    }
    radius.onchange=()=>{range=+radius.value;changed()}
    if(f){
      const action=manual?'Look toward ':'Follow '
      button(action+title(f).toLowerCase()+' · '+bearingString(f),()=>{if(manual)focus(f.bearing);close()},true)
      heading('Nearest boundaries')
      region.fronts.slice(0,8).forEach((b,i)=>{
        const entry=child(body,'button',null,'row boundary')
        entry.setAttribute('aria-pressed',selected===i)
        swatch(entry,b.type)
        child(entry,'span',title(b))
        child(entry,'strong',dist(b.distance,metric)+' · '+bearingString(b))
        entry.onclick=()=>{selected=i;range=0;changed()}
      })
    }else note('No coded boundaries within '+dist(2000,metric)+' of this point.')
    note('North is up. The green wedge follows your heading. Select a line in the list to highlight its bearing span on the horizon. The pointer marks the nearest point.')
    note('Approximate positions from the WPC surface analysis. Distances are rounded. The map does not estimate motion or arrival time. Check NOAA for updates.')
    if(!loading)button('Refresh surface analysis',()=>refresh(true))
    const link=child(body,'a','Open NOAA surface analysis ↗','wx-example')
    link.href='https://www.wpc.ncep.noaa.gov/html/sfc2.shtml'
    link.target='_blank';link.rel='noopener noreferrer'
  }
  return {refresh,sync,summary,panel,draw}
}
