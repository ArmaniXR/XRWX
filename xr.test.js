import { test } from 'node:test'
import assert from 'node:assert/strict'
import { xrPose, detectXR, startXR, viewExtents, menuPoint, menuHit } from './public/xr.js'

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

test('asymmetric projections choose one HUD scale and include outer sky rays', () => {
  const left = [...I], right = [...I]
  left[0] = .8
  left[8] = -.35
  right[5] = 1.6
  right[9] = .2
  const views = [left,right].map(projectionMatrix=>({projectionMatrix}))
  const extents = viewExtents(views)
  assert.equal(extents.hud, .47)
  assert.ok(extents.sky > 1.35/.8)
  assert.deepEqual(extents,viewExtents(views.reverse()))
})

function rayAt(x, y, half=.58) {
  const m = [...I]
  m[8] = -(x-384)/384*half
  m[9] = (y-384)/384*half
  return m
}

test('pointer rays correctly transform from a translated and rotated visor', () => {
  const east = [...EAST.slice(0,12),9,2,17,1]
  assert.deepEqual(menuPoint(east,.58,east), {x:.5,y:.5})
  assert.equal(menuPoint(east,.58,I),null)
  const rightHand = [...east]
  rightHand[14] += .58
  const point = menuPoint(east,.58,rightHand)
  assert.ok(Math.abs(point.x-.75)<1e-6)
  assert.equal(point.y,.5)
  const hit = (x,y,guide) => menuHit(menuPoint(I,.58,rayAt(x,y)),guide)
  assert.equal(hit(560,281),'fronts')
  assert.equal(hit(215,281),'cloud')
  assert.equal(hit(556,463),'guide')
  assert.equal(hit(556,463,true),null)
  assert.equal(hit(600,605,true),'next')
  assert.equal(hit(150,605),'calibrate')
  assert.equal(hit(385,605),'end')
  assert.equal(hit(780,35),null)
})

async function mockXR(t,mode='immersive-ar') {
  const space = new EventTarget()
  const session = new EventTarget()
  const views = [0, 1].map(eye => ({ eye, projectionMatrix: I, transform: { inverse: { matrix: I } } }))
  const draws = [], viewports = [], colors = [], text = [], layers={}, toggles=[], images=[]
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
    viewport: x => viewports.push(x),
    clearColor: (...args)=>colors.push(args)
  }, { get: (target, key) => target[key] ?? noop })
  const canvas = Object.assign(new EventTarget(), {
    getContext: type => type === '2d'
      ? new Proxy({ canvas, fillText: s=>text.push(s),drawImage: img=>images.push(img.src) }, { get: (target, key) => target[key] ?? noop })
      : gl
  })
  function replace(object, name, value) {
    const previous = Object.getOwnPropertyDescriptor(object, name)
    Object.defineProperty(object, name, { value, configurable: true })
    t.after(() => previous ? Object.defineProperty(object, name, previous) : delete object[name])
  }
  replace(globalThis, 'navigator', { xr: { requestSession: async () => session } })
  replace(globalThis, 'document', { createElement: () => canvas })
  replace(globalThis, 'Image', class { complete=true; naturalWidth=720 })
  replace(globalThis, 'XRWebGLLayer', class {
    getViewport(view) { return { x: view.eye * 800, y: 0, width: 800, height: 800 } }
  })
  let time = 0
  const tick = matrix => render(time += 40, {
    getViewerPose: () => ({ transform: { matrix }, views })
  })
  const guide = [{code:'Cu',name:'Cumulus',description:'Heaps'},{code:'St',name:'Stratus',description:'Layer'}]
  const control = await startXR({
    mode, getState: () => ({layers,guide,front: layers.fronts?'Cold front 30 mi':''}),
    guideImage: code=>'test:'+code,
    onToggle: id=>{toggles.push(id);layers[id]=!layers[id]},
    draw: (_, w, h, pose) => draws.push(pose.heading),
    onEnd: () => { ended++ }, onError: assert.fail
  })
  const controller = {targetRaySpace:{},targetRayMode:'tracked-pointer'}
  const transient = {targetRaySpace:{},targetRayMode:'transient-pointer'}
  const press = (x,y,source=controller,event='select') => {
    session.dispatchEvent(Object.assign(new Event(event),{
      inputSource:source,frame:{getPose:()=>({transform:{matrix:rayAt(x,y)}})}
    }))
  }
  return {space,session,draws,viewports,tick,control,ended:()=>ended,colors,press,toggles,layers,text,transient,images}
}

test('headset waits for a level north selection, tracks, resets and cleans up', async t => {
  const {space,session,draws,viewports,tick,control,ended,colors} = await mockXR(t)
  assert.deepEqual(colors,[[0,0,0,0]])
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
  assert.equal(ended(), 1)
})

test('Quest-style trigger selects every layer, returns to sky, realigns and exits', async t => {
  const {tick,press,toggles,draws,text,ended} = await mockXR(t)
  tick(I)
  press(390,300)
  tick(I)
  press(390,300)
  tick(I)
  assert.ok(text.includes('XRWX   /   SKY LAYERS'))
  for (let i=0;i<7;i++) {
    press(i%2 ? 560:210,194+Math.floor(i/2)*92)
    tick(I)
  }
  assert.deepEqual(toggles,['horizon','wind','cloud','fronts','goes','alerts','range'])
  press(600,600)
  tick(I)
  assert.ok(text.includes('Cold front 30 mi'))
  press(380,330)
  tick(I)
  press(130,600)
  const before = draws.length
  tick(EAST)
  assert.equal(draws.length,before)
  press(380,330)
  tick(EAST)
  assert.equal(draws.at(-1),0)
  tick(I)  // Point the visor and the mock controller in the same direction.
  press(380,330)
  tick(I)
  press(385,605)
  assert.equal(ended(),1)
})

test('visionOS transient pinch selects initial gaze target despite hand movement and browses plates', async t => {
  const {tick,press,toggles,text,transient,images,colors,control} = await mockXR(t,'immersive-vr')
  assert.equal(colors[0][3],1)
  function pinch(x,y){
    press(x,y,transient,'selectstart')
    press(211,197,transient,'select')
    press(211,197,transient,'selectend')
    tick(I)
  }
  tick(I)
  pinch(385,330)
  pinch(385,330)
  pinch(560,280)
  assert.deepEqual(toggles,['fronts'])
  pinch(555,467)
  assert.ok(text.includes('Cu   ·   Cumulus'))
  pinch(600,605)
  assert.ok(text.includes('St   ·   Stratus'))
  pinch(160,605)
  assert.deepEqual(images,['test:Cu','test:St','test:Cu'])
  pinch(390,605)
  pinch(560,280)
  assert.deepEqual(toggles,['fronts','fronts'])
  await control.end()
})
