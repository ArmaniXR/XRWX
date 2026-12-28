import test from 'node:test'
import assert from 'node:assert/strict'
import {locationCountdown} from './public/location.js'

function clock(t){
  let now=0,visible=true,calls=0
  const ticks=[]
  t.mock.timers.enable({apis:['setTimeout']})
  t.mock.method(performance,'now',()=>now)
  const timer=locationCountdown({
    visible:()=>visible,
    display:s=>ticks.push(s),
    locate:()=>calls++
  })
  const advance=ms=>{now+=ms;t.mock.timers.tick(ms)}
  const show=value=>{visible=value;timer.sync()}
  return {timer,ticks,advance,show,get calls(){return calls}}
}

test('startup shows five seconds and requests location only once',t=>{
  const c=clock(t)
  c.timer.sync()
  for(let i=0;i<4;i++)c.advance(1000)
  c.advance(999)
  assert.deepEqual(c.ticks,[5,4,3,2,1])
  assert.equal(c.calls,0)
  c.advance(1)
  assert.equal(c.calls,1)
  assert.equal(c.ticks.at(-1),0)
  c.show(false);c.show(true);c.advance(10000)
  assert.equal(c.calls,1)
})

test('hidden tabs and open dialogs pause the countdown, including a partial second',t=>{
  const c=clock(t)
  c.show(false);c.advance(18000)
  c.show(true);c.advance(2250)
  assert.equal(c.ticks.at(-1),3)
  c.show(false);c.advance(20000)
  assert.equal(c.ticks.at(-1),0)
  c.show(true);c.advance(2749)
  assert.equal(c.calls,0)
  c.advance(1)
  assert.equal(c.calls,1)
})

test('manual choices cancel startup permanently, even on resume',t=>{
  const c=clock(t)
  c.timer.sync()
  c.advance(4999)
  c.timer.cancel()
  c.show(false);c.show(true)
  c.advance(30000)
  assert.equal(c.ticks.at(-1),0)
  assert.equal(c.calls,0)
})
