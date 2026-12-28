import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyzeSky, analyzeTarget, classifyCrop } from './public/vision.js'

const sky = [70, 151, 216]
const white = [228, 232, 236]
function frame(pixel) {
  const data = new Uint8ClampedArray(128 * 128 * 4)
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      data.set([...pixel(x, y), 255], 4 * (y * 128 + x))
    }
  }
  return data
}

test('daylight classification distinguishes blue, textured, streaked and layered crops', () => {
  const clear = classifyCrop(frame(() => sky))
  assert.equal(clear.label, 'Mostly blue sky')
  assert.equal(clear.fraction, 0)
  const puffy = classifyCrop(frame((x, y) =>
    Math.hypot(x % 32 - 16, y % 32 - 16) < 12 ? white : sky))
  assert.equal(puffy.label, 'Puffy or cellular')
  assert.ok(puffy.fraction > .4 && puffy.fraction < .48)
  const streaks = classifyCrop(frame((x, y) => {
    const amount = Math.max(0, Math.sin(.26 * y + .06 * x)) ** 2
    return sky.map((v, i) => v + amount * (white[i] - v))
  }))
  assert.equal(streaks.label, 'Wispy streaks')
  const layer = classifyCrop(frame((x, y) => white.map(c => c - 32 + 7 * Math.sin(.1 * y + .03 * x))))
  assert.equal(layer.label, 'Uniform layer')
  assert.equal(layer.fraction, 1)
  for (const sample of [clear, puffy, layer, streaks]) {
    assert.match(sample.detail, /confidence/)
    assert.ok(sample.fraction >= 0 && sample.fraction <= 1)
  }
})

test('withhold estimates for glare, darkness, non-sky colors, straight edges and ambiguous gray', () => {
  for (const [pixel, expected] of [
    [() => [250, 250, 250], 'Glare or clipping'],
    [() => [22, 30, 46], 'Too dark'],
    [() => [32, 144, 78], 'Sky unclear'],
    [x => x < 44 ? white : sky, 'Possible obstruction'],
    [() => [154, 154, 154], 'Inconclusive']
  ]) {
    const result = classifyCrop(frame(pixel))
    assert.equal(result.label, expected)
    assert.equal(result.fraction, null)
  }
})

test('single-frame sampling handles missing camera and blocked pixels', t => {
  assert.equal(analyzeSky(null).fraction, null)
  const camera = { videoWidth: 1920, videoHeight: 1080, readyState: 4 }
  let draw
  const ctx = {
    drawImage: (...args) => { draw = args },
    getImageData: () => ({ data: frame(() => sky) })
  }
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) }
  t.after(() => { delete globalThis.document })
  assert.equal(analyzeSky(camera).fraction, 0)
  assert.deepEqual(draw.slice(1).map(Math.round), [571, 151, 778, 778, 0, 0, 128, 128])
  ctx.getImageData = () => { throw new Error('blocked') }
  assert.equal(analyzeSky(camera).fraction, null)
})

test('reticle describes the center while the mask and fraction describe the whole crop', () => {
  const sample = x0 => frame((x, y) => Math.hypot(x - x0, y - 64) < 19 ? white : sky)
  const input = sample(64)
  const before = input.slice()
  const hit = analyzeTarget(input)
  const miss = analyzeTarget(sample(23))
  assert.deepEqual(input, before)
  assert.equal(hit.kind, 'puffy')
  assert.equal(miss.kind, 'blue')
  assert.equal(hit.fraction, miss.fraction)
  assert.ok(hit.mask instanceof Uint8Array)
  assert.equal(hit.mask.length, 128 * 128)
  assert.ok(hit.mask.every(value => value === 0 || value === 1))
  assert.equal(hit.mask[64 * 128 + 64], 1)
  assert.equal(miss.mask[64 * 128 + 64], 0)
  assert.equal(hit.fraction, hit.mask.reduce((n, v) => n + v, 0) / hit.mask.length)
  assert.ok(hit.fraction > .06 && hit.fraction < .08)
  assert.equal(hit.confidence, 'moderate')
})

test('cloud shading, diffuse layers and directional texture get distinct local readings', () => {
  const shaded = frame((x, y) => Math.hypot(x - 64, y - 64) < 24 ? [145, 170, 190] : sky)
  assert.equal(analyzeTarget(shaded).kind, 'puffy')
  const layer = frame((x, y) => white.map(c => c - 34 + 8 * Math.sin(.08 * x + .04 * y)))
  assert.equal(analyzeTarget(layer).kind, 'layer')
  const streak = frame((x, y) => {
    const amount = Math.max(0, Math.sin(.26 * y + .06 * x)) ** 2
    return sky.map((v, i) => v + amount * (white[i] - v))
  })
  assert.equal(analyzeTarget(streak).kind, 'streak')
  const large = frame((x, y) => Math.hypot(x - 64, y - 64) < 54 ? white : sky)
  assert.equal(analyzeTarget(large).kind, 'cloud')
  assert.equal(analyzeTarget(large).confidence, 'low')
})

test('a small blocked or clipped reticle overrides an otherwise clear field', () => {
  const spot = color => frame((x, y) => Math.hypot(x - 64, y - 64) < 6 ? color : sky)
  for (const crop of [
    spot([255, 255, 255]), spot([7, 16, 24]), spot([30, 126, 27]),
    frame((x, y) => x > y - 12 ? white : sky), frame(() => [170, 170, 170]),
    null, new Uint8Array(24)
  ]) {
    const result = analyzeTarget(crop)
    assert.equal(result.kind, 'unknown', result.label)
    assert.equal(result.confidence, 'none')
    assert.equal(result.mask, null)
    assert.equal(result.fraction, null)
    assert.ok(result.detail)
  }
})

test('sunlit and shaded cloud patches survive color screening while green peaks and glare fail',()=>{
  const patch=color=>frame((x,y)=>Math.hypot(x-64,y-64)<24?color:[90,143,180])
  for(const rgb of [[239,224,197],[250,237,211],[135,157,180]]){
    const result=analyzeTarget(patch(rgb))
    assert.equal(result.kind,'puffy')
    assert.equal(result.mask[64*128+64],1)
  }
  for(const rgb of [[62,145,55],[235,142,70],[255,255,255]]){
    assert.equal(analyzeTarget(patch(rgb)).kind,'unknown')
  }
})
