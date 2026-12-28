import test from 'node:test'
import assert from 'node:assert/strict'
import {createClouds} from './public/clouds.js'
import {demoWeather} from './public/weather.js'

// Test the generated atlas and buffers independently of WebGL or headset access.
class Resource { dispose(){this.disposed=true} }
const THREE={
  Mesh:class {
    position={set(x,y,z){Object.assign(this,{x,y,z})}}
    constructor(geometry,material){Object.assign(this,{geometry,material})}
  },
  CanvasTexture:class extends Resource { constructor(canvas){super();this.image=canvas} },
  MeshBasicMaterial:class extends Resource { constructor(props){super();Object.assign(this,props)} },
  BufferGeometry:class extends Resource {
    setAttribute(name,values){this[name]=values.array}
    setIndex(values){this.index=values}
  },
  Float32BufferAttribute:class {constructor(a){this.array=new Float32Array(a)}}
}
function fixture(t){
  const old=globalThis.document
  const tiles=[]
  globalThis.document={createElement:()=>({getContext:()=>({
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData:tile=>tiles.push(tile.data)
  })})}
  t.after(()=>{if(old)globalThis.document=old;else delete globalThis.document})
  const parent={
    add(mesh){assert.equal(this.mesh,undefined);this.mesh=mesh},
    remove(mesh){assert.equal(this.mesh,mesh);delete this.mesh}
  }
  return {clouds:createClouds(THREE,parent),parent,tiles}
}
const data=(cover,baseFt=2400)=>({...demoWeather,clouds:[{baseFt,cover}]})

test('clear sky, unknown bases and vertical visibility require no simulated cloud resources',t=>{
  const {clouds,tiles,parent}=fixture(t)
  for(const obs of [{clouds:[]},data('VV'),data('SCT',null),data('BKN',-1),data('OVC',Infinity)]){
    assert.equal(clouds.update(obs,'low'),0)
  }
  assert.equal(clouds.update(demoWeather,'off'),0)
  assert.equal(tiles.length,0)
  assert.ok(!parent.mesh)
})

test('one mesh serves all decks, respects quality and releases resources on disable',t=>{
  const {clouds,parent,tiles}=fixture(t)
  assert.equal(clouds.update(demoWeather,'low'),3)
  const first=parent.mesh
  assert.equal(tiles.length,8)
  assert.equal(first.material.map.image.width,384)
  for(const tile of tiles){
    let empty=0,cloud=0
    for(let i=3;i<tile.length;i+=4){
      if(!tile[i])empty++
      if(tile[i]>20)cloud++
    }
    assert.ok(empty>100&&cloud>100)
  }
  const prior=first.geometry
  clouds.update({...demoWeather,observed:'later'},'low')
  assert.equal(first.geometry,prior)
  clouds.update(demoWeather,'normal')
  assert.ok(prior.disposed&&first.material.disposed&&first.material.map.disposed)
  const second=parent.mesh
  assert.equal(second.material.map.image.width,768)
  assert.ok(second.geometry.index.length>prior.index.length)
  assert.ok(second.geometry.index.length<1800)
  assert.ok(second.geometry.position.every(Number.isFinite))
  assert.ok(second.geometry.uv.every(n=>n>=0&&n<=1))
  clouds.update(demoWeather,'off')
  clouds.dispose()
  assert.ok(!parent.mesh&&second.geometry.disposed&&second.material.map.disposed)
})

test('cloud placement is repeatable, sky coverage increases and overcast has a closed base',t=>{
  const {clouds,parent}=fixture(t)
  let prior=0,first
  for(const cover of ['FEW','SCT','BKN','OVC']){
    clouds.update(data(cover),'low')
    const {position,index}=parent.mesh.geometry
    if(!first)first=position
    assert.ok(position.every((v,i)=>i%3!==1||v>0))
    assert.ok(index.length>prior)
    prior=index.length
  }
  for(const i of [1,4,7,10])assert.ok(Math.abs(parent.mesh.geometry.position[i]-.73152)<1e-6)
  clouds.update(data('FEW'),'low')
  assert.deepEqual(first,parent.mesh.geometry.position)
})

test('a southerly drifts north and paused, variable or absent winds stay still',t=>{
  const {clouds,parent}=fixture(t)
  clouds.update(demoWeather,'low')
  const p=parent.mesh.position
  clouds.tick(100,true);clouds.tick(150,true)
  assert.ok(p.z<0&&Math.abs(p.x)<1e-8)
  const z=p.z
  clouds.tick(200,false)
  assert.equal(p.z,z)
  clouds.update({...demoWeather,windVariable:true},'low')
  clouds.tick(250,true)
  assert.equal(p.z,z)
  clouds.update({...demoWeather,windDir:null},'low')
  clouds.tick(300,true)
  assert.equal(p.z,z)
})
