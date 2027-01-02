import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleBox,sightline,makeProbe,paintCloudMask} from './public/probe.js'

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' differs from '+b)
test('taps map through the visible cover crop at any aspect ratio and screen edge',()=>{
  for(const [w,h,W,H] of [[390,844,1080,1920],[812,375,1920,1080],[320,568,1920,1080],[800,800,720,1280]]){
    const scale=Math.max(w/W,h/H)
    for(const [x,y] of [[w/2,h/2],[.66*w,.37*h],[w-16,29],[20,h-20]]){
      const {left,top,side,span}=sampleBox(w,h,W,H,x,y)
      assert.ok(left>=-1e-6&&top>=-1e-6&&left+side<=W+1e-6&&top+side<=H+1e-6)
      near((left+side/2-W/2)*scale+w/2,x)
      near((top+side/2-H/2)*scale+h/2,y)
      near(side*scale,span)
    }
    assert.equal(sampleBox(w,h,W,H,3,10),null)
    assert.equal(sampleBox(w,h,0,H),null)
  }
})

test('target angles follow pitch and roll, hiding ambiguous bearings near zenith',()=>{
  const pose={heading:350,pitch:0,roll:0,hfov:90}
  const ray=(x,y)=>sightline(pose,400,400,x,y)
  near(ray(200,200).azimuth,350)
  near(ray(400,200).azimuth,35)
  near(ray(200,0).elevation,45)
  pose.roll=90
  near(ray(400,200).elevation,45)
  pose.pitch=89
  assert.equal(ray(200,200).azimuth,null)
})

test('the scanner reads a small local image at most twice per second and clears every crop',t=>{
  const calls=[],video={videoWidth:1920,videoHeight:1080,readyState:4}
  let clears=0
  const data=new Uint8ClampedArray(128*128*4)
  for(let i=0;i<data.length;i+=4)data.set([70,151,216,255],i)
  const ctx={drawImage(...args){calls.push(args)},clearRect(){clears++},getImageData(){return {data}}}
  const canvas={getContext:()=>ctx}
  globalThis.document={createElement:()=>canvas}
  t.after(()=>{delete globalThis.document})
  const probe=makeProbe()
  const tick=ms=>probe.tick(ms,video,390,844,null)
  assert.equal(tick(0).kind,'blue')
  assert.equal(tick(499),null)
  assert.equal(tick(1000).pixels,null)
  assert.equal(calls.length,2)
  assert.equal(calls[0][0],video)
  assert.deepEqual(calls[0].slice(-4),[0,0,128,128])
  const read=probe.sample(video,390,844,200,205,null,true)
  assert.equal(read.pixels.data,data)
  assert.equal(clears,3)
  const low=probe.sample(video,390,844,195,422,{pitch:-12,hfov:55})
  assert.equal(low.label,'Below horizon')
  assert.equal(calls.length,3)
  ctx.getImageData=()=>{throw Error('blocked')}
  assert.equal(probe.sample(video,390,844).fraction,null)
  assert.equal(clears,4)
  probe.reset()
  assert.equal(canvas.width,0)
})

test('overlay marks boundaries more strongly than interiors and skips rejected readings',()=>{
  const mask=new Uint8Array(128*128)
  for(let y=4;y<8;y++)for(let x=4;x<8;x++)mask[128*y+x]=1
  let pixels
  const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData:img=>pixels=img.data,clearRect(){pixels=null}}
  const canvas={getContext:()=>ctx}
  paintCloudMask(canvas,mask)
  const alpha=(x,y)=>pixels[(128*y+x)*4+3]
  assert.equal(alpha(3,5),0)
  assert.ok(alpha(4,5)>alpha(5,5)&&alpha(5,5)>0)
  paintCloudMask(canvas,null)
  assert.equal(pixels,null)
})

test('daylight inspection keeps genus probability separate from pixel coverage, with no METAR prior in practice',async t=>{
  const {probability,coverage}=await import('./public/probe.js')
  const data=new Uint8ClampedArray(128*128*4)
  for(let i=0;i<128*128;i++)data.set(Math.hypot(i%128-64,(i>>7)-64)<17?[220,230,235,255]:[71,120,199,255],i*4)
  const ctx={drawImage(){},clearRect(){},getImageData:()=>({data})}
  globalThis.document={createElement:()=>({getContext:()=>ctx})}
  t.after(()=>{delete globalThis.document})
  const probe=makeProbe()
  const station={source:'AWC',distanceKm:2,observed:new Date().toISOString(),clouds:[{cover:'FEW',baseFt:1500}]}
  const camera={videoWidth:1920,videoHeight:1080,readyState:4}
  const picture={naturalWidth:1920,naturalHeight:1080}
  const read=source=>probe.sample(source,390,664,195,332,null,true,station)
  const target=read(camera),practice=read(picture)
  assert.equal(target.prediction.name,'Cumulus')
  assert.equal(target.prediction.evidence.length,2)
  assert.equal(practice.prediction.evidence.length,1)
  assert.notEqual(probability(target.prediction),coverage(target))
  assert.equal(coverage(target),coverage(practice))
  assert.equal(probability(null),'')
})
