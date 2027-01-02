// Count only time the user can see the prompt. Use a deadline so a busy
// rendering frame cannot add a full second to every subsequent tick.
export function locationCountdown({visible,display,locate}){
  let remaining=5000, deadline=null, timer
  function pause(){
    if(deadline!==null)remaining=Math.max(0,deadline-performance.now())
    deadline=null
    clearTimeout(timer)
    display(0)
  }
  function cancel(){
    pause()
    remaining=null
  }
  function sync(){
    if(remaining===null)return
    if(!visible())return pause()
    const now=performance.now()
    if(deadline===null)deadline=now+remaining
    const left=deadline-now
    if(left<=0){
      cancel()
      locate()
      return
    }
    const seconds=Math.ceil(left/1000)
    display(seconds)
    clearTimeout(timer)
    timer=setTimeout(sync,Math.ceil(left-(seconds-1)*1000))
  }
  // A returning visitor can already have granted location permission. A
  // delayed permissions reply must never override Skip or an airport choice.
  async function resumeGranted(permissions){
    if(!permissions?.query||remaining===null)return
    try{
      const access=await permissions.query({name:'geolocation'})
      if(access.state==='granted'&&remaining!==null&&visible()){
        cancel()
        locate()
      }
    }catch{ /* Some browsers expose geolocation without the Permissions API. */ }
  }
  return {sync,cancel,resumeGranted}
}
