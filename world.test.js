import test from 'node:test'
import assert from 'node:assert/strict'
import {aimCamera,cylinderVertices,MILE,AFRAME_URLS} from './public/world.js'
import {readFile} from 'node:fs/promises'
import {server} from './server.js'
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8)
test('A-Frame camera uses the same roll, pitch, yaw and projection as the HUD',()=>{
  const pose={heading:120,pitch:30,roll:-15,hfov:85}
  let angles,count=0
  const camera={rotation:{set(...args){angles=args}},updateProjectionMatrix(){count++}}
  for(const aspect of [1.78,.46]){
    aimCamera(camera,pose,aspect)
    near(Math.tan(camera.fov*Math.PI/360)*aspect,Math.tan(pose.hfov*Math.PI/360))
    near(angles[0],Math.PI/6);near(angles[1],-2*Math.PI/3);near(angles[2],-Math.PI/12)
    assert.equal(angles[3],'YXZ')
    aimCamera(camera,pose,aspect)
  }
  assert.equal(count,2)
})
test('the original one-mile cylinder has an adjustable top and lies on constant ground radius',()=>{
  const data=cylinderVertices()
  assert.equal(MILE,1.609344)
  assert.equal(data.length%6,0)
  for(let i=0;i<data.length;i+=3){
    near(Math.hypot(data[i],data[i+2]),1.609344)
    assert.ok(0<=data[i+1]&&data[i+1]<=1)
  }
})
test('the camera has a single pose controller and both pinned script URLs are allowed',async()=>{
  const html=await readFile(new URL('./public/index.html',import.meta.url),'utf8')
  assert.match(html,/<a-scene embedded/)
  assert.match(html,/xrwx-atmosphere/)
  assert.doesNotMatch(html,/look-controls/)
  assert.match(html,/id="source" aria-label="Load live weather at my location"/)
  assert.match(html,/data-layer="sim"/)
  const headers={}
  const api=server()
  api.emit('request',{method:'GET',url:'/api/health'},{setHeader(k,v){headers[k]=v},writeHead(){},end(){}})
  const policy=headers['Content-Security-Policy']
  for(const u of AFRAME_URLS){
    assert.ok(policy.includes(u))
    // A-Frame 1.7.1 used Function() during boot, incompatible with this CSP.
    assert.ok(u.includes('1.8.0'))
  }
  assert.ok(!policy.includes('unsafe-eval'))
})
