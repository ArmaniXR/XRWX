// Keep the provider report intact for the METAR panel and field guide.
// Only fields with enough stations move to an estimated value on the HUD.
export function displayWeather(report) {
  const e=report.estimate
  if(!e)return report
  const d={...report,report}
  if(Number.isFinite(e.tempC))d.tempC=e.tempC
  if(Number.isFinite(e.dewpointC))d.dewpointC=e.dewpointC
  if(Number.isFinite(e.windKt)){
    d.windKt=e.windKt
    d.windDir=e.windDir??null
    d.windVariable=false
    d.gustKt=null
  }
  if(e.baseFt>0&&report.clouds[0]?.baseFt>0){
    d.clouds=report.clouds.map((layer,i)=>i?layer:{...layer,baseFt:e.baseFt,estimated:true})
  }
  return d
}

export function movedKm(a,b){
  const rad=Math.PI/180
  const x=Math.sin((a.lat-b.lat)*rad/2)**2+
    Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lon-b.lon)*rad/2)**2
  return 12742*Math.asin(Math.min(1,Math.sqrt(x)))
}

// An observation can paint while the NWS grids load. Both requests share
// upstream work. Only the latest point can update the view.
export function weatherFeed({fetchWeather,receive,error,busy,now=Date.now}){
  let current=null,goal=null,active=null,fix=null,started=0,resuming=false
  function cancel(){
    active?.abort()
    active=null
    goal=fix=null
    resuming=false
  }
  async function load(point,auto=false){
    active?.abort()
    if(!auto){fix=null;resuming=false}
    const next=active=new AbortController()
    const timer=setTimeout(()=>next.abort(),18000)
    goal=point
    started=now()
    busy(!auto&&point.lat!=null)
    const fast=!current || point.lat!==current.lat || point.lon!==current.lon || point.station!==current.station
    const accept=data=>{
      if(active!==next||next.signal.aborted)return
      current=point
      receive(data,point,auto)
    }
    if(fast){
      fetchWeather({...point,fast:true,signal:next.signal})
        .then(d=>{if(d.partial&&d.source)accept(d)})
        .catch(()=>{}) // The full request handles provider errors.
    }
    try{
      const full=await fetchWeather({...point,signal:next.signal})
      accept(full)
    }catch(e){
      if(active!==next)return
      // Retry the requested coordinates on transient errors. A bad manual
      // airport code must not replace a working point or keep retrying.
      if(point.station&&point!==current&&!auto)goal=current?.station?current:null
      error(next.signal.aborted?'Request timed out':e.message,auto||point===current)
    }finally{
      clearTimeout(timer)
      if(active===next){
        active=null
        next.abort()
        busy(false)
      }
    }
  }
  function refresh(){
    if(!goal||active)return
    return load(fix&&goal.lat!=null&&movedKm(fix,goal)>=1?fix:goal,true)
  }
  function position({coords}){
    if(goal?.lat==null||coords.accuracy>2000||!Number.isFinite(coords.latitude)||!Number.isFinite(coords.longitude))return
    fix={lat:coords.latitude,lon:coords.longitude}
    const resume=resuming
    resuming=false
    if(movedKm(fix,goal)<Math.max(1,(coords.accuracy||0)/1000))return
    // A resumed tab may have moved a long way. Replace the refresh for its
    // old position as soon as a new fix arrives, even on a slow connection.
    if(resume)return load(fix,true)
    if(!active&&now()-started>=15000)return refresh()
  }
  return {load,refresh,position,cancel,resume(){resuming=true},reset(){cancel();current=null}}
}

// Never start a watch before a user-approved fix. Invalidate queued callbacks
// after hiding the page, revoking permission, or switching to a station.
export function foregroundGPS(geo,onPosition,onDenied){
  let id=null,version=0
  function stop(){
    version++
    if(id!=null)geo.clearWatch(id)
    id=null
  }
  function start(){
    if(id!=null||!geo?.watchPosition)return
    const key=++version
    try{
      id=geo.watchPosition(p=>{if(version===key)onPosition(p)},e=>{
        if(key!==version||e.code!==1)return
        stop()
        onDenied()
      },{maximumAge:15000,timeout:30000,enableHighAccuracy:false})
    }catch{ /* The original point can still refresh without a watch. */ }
  }
  return {start,stop}
}
