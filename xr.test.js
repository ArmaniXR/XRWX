import { test } from 'node:test'
import assert from 'node:assert/strict'
import { xrPose, detectXR, startXR } from './public/xr.js'

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const EAST = [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1]
const UP = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1]

test('headset compass uses -Z forward, +Y up, and excludes local translation', () => {
  assert.equal(xrPose(I).heading, 0)
  assert.equal(xrPose(EAST).heading, 90)
  assert.equal(xrPose(EAST, 90).heading, 0)
  assert.equal(xrPose(I, 90).heading, 270)
  assert.equal(xrPose(UP).pitch, 90)
  assert.equal(xrPose(UP).roll, 0)
  assert.equal(xrPose([0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, -5, 28, 4, 1]).roll, 90)
  assert.deepEqual(xrPose([...I.slice(0, 12), 18, -9, 203, 1]), xrPose(I))
})

test('denial or lack of MR does not disable VR support', async () => {
  assert.deepEqual(await detectXR(null), { ar: false, vr: false })
  const xr = {
    async isSessionSupported(mode) {
      if (mode === 'immersive-ar') throw new Error('denied')
      return true
    }
  }
  assert.deepEqual(await detectXR(xr), { ar: false, vr: true })
})

test('headset waits for a level north selection, tracks, resets and cleans up', async t => {
  const space = new EventTarget()
  const session = new EventTarget()
  const views = [0, 1].map(eye => ({ eye, projectionMatrix: I, transform: { inverse: { matrix: I } } }))
  const draws = [], viewports = []
  let render, ended = 0
  Object.assign(session, {
    requestReferenceSpace: async type => {
      assert.equal(type, 'local')
      return space
    },
    updateRenderState: () => {},
    requestAnimationFrame: callback => { render = callback },
    end: async () => { session.dispatchEvent(new Event('end')) }
  })
  const noop = () => {}
  const gl = new Proxy({
    getProgramParameter: () => true,
    viewport: x => viewports.push(x)
  }, { get: (target, key) => target[key] ?? noop })
  const canvas = Object.assign(new EventTarget(), {
    getContext: type => type === '2d'
      ? new Proxy({ canvas }, { get: (target, key) => target[key] ?? noop })
      : gl
  })
  function replace(object, name, value) {
    const previous = Object.getOwnPropertyDescriptor(object, name)
    Object.defineProperty(object, name, { value, configurable: true })
    t.after(() => previous ? Object.defineProperty(object, name, previous) : delete object[name])
  }
  replace(globalThis, 'navigator', { xr: { requestSession: async () => session } })
  replace(globalThis, 'document', { createElement: () => canvas })
  replace(globalThis, 'XRWebGLLayer', class {
    getViewport(view) { return { x: view.eye * 800, y: 0, width: 800, height: 800 } }
  })
  let time = 0
  const tick = matrix => render(time += 40, {
    getViewerPose: () => ({ transform: { matrix }, views })
  })
  const control = await startXR({
    mode: 'immersive-ar', getState: () => ({}),
    draw: (_, w, h, pose) => draws.push(pose.heading),
    onEnd: () => { ended++ }, onError: assert.fail
  })
  tick(UP)
  session.dispatchEvent(new Event('select'))
  tick(EAST)
  assert.equal(draws.length, 0)
  session.dispatchEvent(new Event('select'))
  tick(EAST)
  tick(I)
  assert.deepEqual(draws, [0, 270])
  space.dispatchEvent(new Event('reset'))
  tick(I)
  assert.equal(draws.length, 2)
  assert.deepEqual(viewports, [0, 800, 0, 800, 0, 800, 0, 800, 0, 800])
  await control.end()
  await control.end()
  assert.equal(ended, 1)
})
