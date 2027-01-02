import test from 'node:test'
import assert from 'node:assert/strict'
import {baseProjection,drawSky,groundRange,horizonPlane} from './public/instruments.js'
import {sightline} from './public/probe.js'
import {demoWeather} from './public/weather.js'

const rad=Math.PI/180
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' ≠ '+b)
const view={heading:120,pitch:26,roll:0,hfov:43}

test('horizontal mesh intersects the reticle at the selected AGL for every orientation',()=>{
  for(const [w,h,hfov] of [[390,664,43],[812,375,73],[1024,1024,140]]){
    for(const pitch of [2,14,45,89.9,90])for(const roll of [-90,-21,0,43,180]){
      const pose={heading:335,pitch,roll,hfov}
      const p=baseProjection(w,h,pose,2400)
      const [x,y]=p.project(p.east,p.north)
      near(x,w/2);near(y,h/2)
      near(Math.hypot(p.east,p.north),groundRange(2400,pitch))
      // Independently back-project each corner. It must be above the horizon
      // and at the same altitude even when one eye has a very wide FOV.
      for(const e of [p.east-p.half,p.east+p.half])for(const n of [p.north-p.half,p.north+p.half]){
        const corner=p.project(e,n)
        const ray=sightline(pose,w,h,...corner)
        assert.ok(ray.elevation>0)
        near(Math.hypot(e,n)*Math.tan(rad*ray.elevation),2400*.3048)
        if(ray.azimuth!==null)near(Math.sin(rad*ray.azimuth),e/Math.hypot(e,n))
        assert.ok(horizonPlane(w,h,pose).sky(...corner)>0)
      }
    }
  }
})

test('no invented plane for clear or obscured skies and unreliable low angles',()=>{
  for(const ft of [undefined,null,0,-10,Infinity,NaN])
    assert.equal(baseProjection(390,664,view,ft),null)
  for(const pitch of [-90,-20,0,1.99,91])
    assert.equal(baseProjection(390,664,{...view,pitch},3000),null)
})

function draw({clouds=demoWeather.clouds,selected=0,manualBase=null,xr=false,metric=false,
  w=390,h=664,pose=view,enabled=true,scanning=false,horizon=false}={}){
  const texts=[],boxes=[],lines=[]
  const ctx=new Proxy({
    fillText:s=>texts.push(s),
    roundRect:(...rect)=>boxes.push(rect),
    createLinearGradient(...coords){lines.push(coords);return {addColorStop(){}}}
  },{get:(o,k)=>o[k]??(()=>{})})
  drawSky(ctx,w,h,pose,{data:{station:'KDWH',clouds},layers:{cloud:enabled,horizon},selected,manualBase,metric,scanning},xr)
  return {texts,boxes,lines}
}

test('one selected source, with distinct labels for station, estimated and manual height',()=>{
  const a=draw({selected:1})
  assert.ok(a.texts.includes('KDWH')&&a.texts.includes('4,200 ft')&&a.texts.includes('AGL'))
  assert.ok(!a.texts.includes('2,400 ft'))
  assert.ok(a.lines.length>=10&&a.lines.length<40)
  const b=draw({clouds:[{estimated:true,baseFt:3000}],metric:true})
  assert.ok(b.texts.includes('EST')&&b.texts.includes('914 m'))
  assert.ok(b.texts.some(s=>s.includes('km')))
  const fallback=draw({clouds:[{cover:'VV',baseFt:null}],manualBase:{manual:true,baseFt:5000}})
  assert.ok(fallback.texts.includes('SET')&&fallback.texts.includes('5,000 ft'))
  assert.equal(draw({clouds:[]}).lines.length,0)
  assert.equal(draw({enabled:false}).lines.length,0)
  const stereo=draw({xr:true})
  assert.deepEqual(stereo.lines,draw().lines)
  assert.equal(stereo.texts.length,0)
})

test('mobile readout fits above the scan box, between the compass and elevation tape',()=>{
  for(const [w,h] of [[320,568],[390,664],[430,886]]){
    const {boxes}=draw({w,h,scanning:true})
    const [x,y,width,height]=boxes[0]
    assert.ok(x>=0&&x+width<w-60)
    assert.ok(y>=180&&y+height<h/2-.215*w)
  }
})

test('steep rolls keep the height readout clear of the horizon and rose sectors',()=>{
  for(const roll of [-150,-91,-62,-35,45,80,90,120,180]){
    const pose={...view,pitch:8,roll}
    const plane=horizonPlane(390,664,pose)
    const {texts,boxes}=draw({horizon:true,pose})
    assert.ok(texts.includes('2,400 ft'))
    const [x,y,w,h]=boxes[0]
    const corners=[plane.sky(x,y),plane.sky(x+w,y),plane.sky(x,y+h),plane.sky(x+w,y+h)]
    assert.ok(Math.min(...corners)>10||Math.max(...corners)<-37)
  }
})
