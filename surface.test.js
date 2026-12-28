import test from 'node:test'
import assert from 'node:assert/strict'
import {regional,drawSurface,colors} from './public/surface.js'

const origin = {lon:0,lat:0}
const close = (a,b,tolerance=.01) => assert.ok(Math.abs(a-b)<=tolerance,a+' ≠ '+b)
const front = (points,type='cold') => ({type,points})

test('observer-centered projection keeps range in km, north up and true clockwise azimuths',()=>{
  const {centers} = regional({centers:[
    {type:'high',pressure:1032,lon:0,lat:-4},
    {type:'low',pressure:1002,lon:-2,lat:0},
    {type:'low',pressure:983,lon:1,lat:0},
    {type:'high',pressure:1025,lon:0,lat:3},
    {type:'high',pressure:1022,lon:0,lat:20}
  ]},origin)
  assert.deepEqual(centers.map(c=>c.bearing),[90,270,0,180])
  close(centers[0].x,111.195)
  close(centers[0].y,0)
  close(centers[3].y,-444.78)
  close(centers[3].distance,444.78)
})

test('nearest fix can be interior to a segment with both vertices beyond range',()=>{
  const result = regional({fronts:[
    front([[2,0],[4,0]]),
    front([[20,-2],[20,2]],'trough'),
    front([[-19,1],[19,1]],'warm'),
    front([[-8,-1],[-3,0],[-5,0]],'stationary')
  ]},origin)
  assert.deepEqual(result.fronts.map(f=>f.type),['warm','cold','stationary'])
  const [warm,cold,stationary] = result.fronts
  close(warm.bearing,0)
  close(warm.nearest[0],0)
  close(warm.distance,warm.points[0][1])
  close(cold.distance,222.39)
  close(cold.bearing,90)
  close(stationary.distance,333.585)
  close(stationary.bearing,270)
})

test('dateline wraps while gaps, repeats and antipodal chords do not produce false fronts',()=>{
  const result = regional({fronts:[
    front([[179,0],[-179,0]],'occluded'),
    front([[0,0],[1,0]]),
    front([[179,0],null,[-179,0]]),
    front([[179,0],[179,0]]),
    front([[-125,0],[125,0]]),
    front([[179,0],[-179,0]],'invalid')
  ]},{lon:180,lat:0})
  assert.equal(result.fronts.length,1)
  close(result.fronts[0].distance,0)
  assert.equal(result.fronts[0].type,'occluded')
  assert.ok(Number.isFinite(result.fronts[0].bearing))
  assert.deepEqual(regional({},null),{fronts:[],centers:[],places:[]})
})

test('nearby reference airports exclude the selected station and sort by range',()=>{
  const {places} = regional({}, {lat:32.45,lon:-93.82,station:'KSHV'})
  assert.ok(!places.some(p=>p.station==='KSHV'))
  const dfw = places.find(p=>p.station==='KDFW')
  assert.ok(dfw.x<0 && dfw.y>0)
  assert.ok(places.every((p,i)=>p.distance<=2000 && (!i || p.distance>=places[i-1].distance)))
})

test('scope shows the correct range units, pressure labels, selection and compass',()=>{
  const analysis = {
    centers:[{type:'high',pressure:1025,lon:2,lat:2},{type:'low',pressure:986,lon:-2,lat:-2}],
    fronts:Object.keys(colors).map((type,i)=>front([[i+1,-3],[i+1,3]],type))
  }
  const labels=[], strokes=[]
  const context = new Proxy({
    fillText(s){labels.push(s)}, stroke(){strokes.push(this.strokeStyle)}
  },{get:(o,k)=>o[k] || (()=>{})})
  const canvas = {clientWidth:300,clientHeight:300,getContext:()=>context}
  const map = regional(analysis,origin)
  drawSurface(canvas,map,{metric:true,selected:2,heading:34})
  for (const s of ['N','SW','H','L','1025','986','400 km']) assert.ok(labels.includes(s),s)
  for (const key of ['cold','warm','occluded','trough','dryline']) assert.ok(strokes.includes(colors[key]))
  assert.ok(strokes.includes('#fff'))
  labels.length=0
  drawSurface(canvas,map,{radius:800})
  assert.ok(labels.includes('249 mi'))
  assert.equal(canvas.width,canvas.height)
})
