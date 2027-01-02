import { test } from 'node:test'
import assert from 'node:assert/strict'
import { guideEntries } from './public/guide.js'
import { rankGenera } from './public/genus.js'
import { analyzeTarget } from './public/vision.js'

const sky = [70,151,216], white = [228,232,236]
function frame(pixel) {
  const data = new Uint8ClampedArray(128 * 128 * 4)
  for (let i=0; i<128*128; i++) data.set([...pixel(i%128, i>>7),255], 4*i)
  return data
}

function cells(step, r) {
  const offset = x => (x - 64 + 128 * step + step/2) % step - step/2
  return frame((x,y) => Math.hypot(offset(x), offset(y)) < r ? white : sky)
}
const puff = cells(128,19)
const sheet = frame((x,y) => white.map(c => c - 34 + 8 * Math.sin(.08*x + .04*y)))
const strands = frame((x,y) => {
  const density = Math.max(0, Math.sin(.26*y + .06*x)) ** 2
  return sky.map((v,i) => v + density * (white[i] - v))
})
const classify = (rgba, data) => rankGenera(rgba, analyzeTarget(rgba), data)
const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString()
const station = (...bases) => ({
  source:'AWC', observed:ago(5), distanceKm:4,
  clouds:bases.map(baseFt => ({baseFt, cover:'SCT'}))
})

test('distinguishes isolated heaps, broad decks and two sizes of repeating cell', () => {
  for (const [rgba, code] of [[puff,'Cu'], [cells(45,22),'Sc'], [cells(24,9),'Ac'], [cells(14,5),'Cc']]) {
    // The old texture label alone gives the same answer for every case.
    const reading = analyzeTarget(rgba)
    assert.equal(reading.kind, 'puffy')
    const result = rankGenera(rgba, reading)
    assert.equal(result.code, code)
    assert.ok(result.evidence[0].length)
    assert.equal(result.alternatives.length, 2)
    const ranked = [result, ...result.alternatives]
    assert.equal(new Set(ranked.map(entry => entry.code)).size, 3)
    let total = 0, previous = 1
    for (const item of ranked) {
      assert.equal(item.name, guideEntries.find(g => g.code === item.code).name)
      assert.ok(item.probability <= previous && item.probability > 0)
      total += item.probability
      previous = item.probability
    }
    assert.ok(total < 1, 'the other seven genera keep nonzero probability')
  }
})

test('ranks streaks, a wide shaded heap with one aligned edge and a smooth layer differently', () => {
  const heap = frame((x,y) => Math.hypot(x-92,y-92) < 65
    ? white.map(c => c - 60 + 45 * Math.sin(x/8) * Math.cos(y/10)) : sky)
  assert.equal(classify(strands).name, 'Cirrus')
  assert.equal(classify(heap).name, 'Cumulus')
  assert.equal(classify(sheet).name, 'Stratus')
  assert.equal(classify(sheet, station(12500)).name, 'Altostratus')
  assert.ok(classify(sheet).probability < .5)
  assert.ok(classify(cells(128,54)).probability < classify(puff).probability)
})

test('keeps the local photo, cloud mask and cloud coverage distinct from model probabilities', () => {
  const rgba = puff.slice()
  const reading = analyzeTarget(rgba)
  const before = structuredClone(reading)
  const result = rankGenera(rgba, reading)
  assert.deepEqual(reading, before)
  assert.deepEqual(rgba, puff)
  assert.ok(reading.fraction < .1 && result.probability > .4)
  assert.deepEqual(Object.keys(result).sort(), ['alternatives','code','evidence','name','probability'])
  assert.deepEqual(result, rankGenera(rgba, reading))
})

test('withholds a genus for clear targets, glare, darkness, obstructions and inconclusive crops', () => {
  for (const rgb of [sky, [255,255,255], [18,22,33], [29,155,78], [156,156,156]]) {
    assert.equal(classify(frame(() => rgb), station(1500)), null)
  }
  assert.equal(classify(frame((x,y) => Math.hypot(x-24,y-64) < 17 ? white : sky)), null)
  assert.equal(rankGenera(null, analyzeTarget(puff)), null)
  assert.equal(rankGenera(puff, null), null)
  assert.equal(rankGenera(puff, {kind:'puffy', mask:new Uint8Array(12)}), null)
})

test('recent station support tapers with age and distance and mixes every reported layer', () => {
  const p = data => classify(sheet, data).probability
  const near = station(2400)
  assert.ok(p(near) > p({...near,distanceKm:19}))
  assert.ok(p({...near,distanceKm:19}) > p(null))
  assert.ok(p(near) > p({...near,observed:ago(65)}))
  assert.ok(p(station(2400,13000)) < p(near))
  assert.deepEqual(classify(sheet,station(2400,13000)), classify(sheet,station(13000,2400)))
  assert.equal(p(station(2400,2400)), p(near))
  const tcu = {...near,clouds:[{baseFt:2400,cover:'FEW',type:'TCU'}]}
  assert.ok(classify(puff,tcu).probability > classify(puff,near).probability)
  assert.ok(classify(puff,tcu).probability < .85)
  assert.equal(classify(strands,tcu).code, 'Ci', 'a nearby TCU does not override a streak')
})

test('rejects sample, stale, distant, missing and obscured layer context', () => {
  const cameraOnly = classify(sheet)
  for (const changes of [
    {demo:true}, {stale:true}, {source:'Sample'}, {interpolated:true},
    {distanceKm:25}, {distanceKm:null}, {distanceKm:-1}, {observed:ago(95)},
    {observed:ago(-10)}, {observed:null}, {clouds:[{cover:'VV', baseFt:100}]},
    {clouds:[{cover:'FEW', baseFt:null}]}, {clouds:[]}
  ]) assert.deepEqual(classify(sheet,{...station(2400),...changes}), cameraOnly)
})
