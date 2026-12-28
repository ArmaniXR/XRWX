import test from 'node:test'
import assert from 'node:assert/strict'
import {guideEntries,guideHint,guideImage,xrGuide} from './public/guide.js'

test('the viewer and XR cards cover the same ten genera with matching codes',()=>{
  assert.deepEqual(xrGuide,guideEntries.map(({name,description,code})=>({name,description,code})))
  const codes=xrGuide.map(e=>e.code)
  assert.deepEqual(codes.slice().sort(),['Ac','As','Cb','Cc','Ci','Cs','Cu','Ns','Sc','St'])
  for(const e of guideEntries){
    assert.ok(codes.includes(e.compare))
    assert.notEqual(e.compare,e.code)
    for(const [start,end] of [e.band,e.bandFt])assert.ok(start>=0&&end>start)
  }
})

test('all sky studies are distinct standalone images and input selects only known plates',()=>{
  const seen=new Set()
  for(const {code} of xrGuide)for(const light of ['day','dusk','night']){
    const uri=guideImage(code,light)
    assert.match(uri,/^data:image\/svg\+xml;charset=utf-8,/)
    const svg=decodeURIComponent(uri.slice(uri.indexOf(',')+1))
    assert.match(svg,/^<svg .*viewBox="0 0 360 160">.*<\/svg>$/s)
    assert.doesNotMatch(svg,/NaN|undefined|Infinity|<script|<image|href=/i)
    seen.add(svg)
  }
  assert.equal(seen.size,30)
  assert.equal(guideImage('TCU'),guideImage('Cu'))
  assert.equal(guideImage('toString','<svg>'),guideImage('Cu'))
})

test('a selected card takes precedence over a METAR genus, then a scan suggestion',()=>{
  const data={clouds:[{cover:'SCT',baseFt:3000},{type:'CB',baseFt:4500}]}
  const scan={label:'Puffy or cellular'}
  assert.equal(guideHint({data,scan,initial:'as'}).first.code,'As')
  const {first,report,options}=guideHint({data,scan})
  assert.equal(report.type,'CB')
  assert.equal(first.code,'Cb')
  assert.deepEqual(options,['Cu','Sc','Ac','Cc'])
  assert.equal(guideHint({data:{clouds:[{type:'TCU'}]}}).first.code,'Cu')
})

test('base height, vertical visibility and inconclusive scans do not identify a genus',()=>{
  const data={clouds:[{cover:'VV',baseFt:null,visibilityFt:400},{cover:'BKN',baseFt:30000}]}
  const {first,report,options}=guideHint({data,scan:{label:'Too dark'}})
  assert.equal(report,undefined)
  assert.equal(first,guideHint().first)
  assert.deepEqual(options,[])
  assert.deepEqual(guideHint({data,scan:{label:'Wispy streaks'}}).options,['Ci','Cs'])
  assert.deepEqual(guideHint({data,scan:{label:'Uniform layer'}}).options,['St','As','Cs','Ns'])
})
