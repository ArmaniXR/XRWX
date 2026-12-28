import test from 'node:test'
import assert from 'node:assert/strict'
import {phonePose} from './public/attitude.js'
import {cameraAxes} from './public/goes.js'
import {horizonPlane} from './public/instruments.js'

const near = (a,b,tol=1e-8) => assert.ok(Math.abs(a-b)<tol, a+' differs from '+b)
const input = (alpha,beta,gamma) => ({alpha,beta,gamma,absolute:true})

// Independent reference: rotate native unit vectors one axis at a time.
function turn(v, axis, degrees) {
  const a=degrees*Math.PI/180, c=Math.cos(a), s=Math.sin(a)
  const x=(axis+1)%3, y=(axis+2)%3
  const result=[...v]
  result[x]=v[x]*c-v[y]*s
  result[y]=v[x]*s+v[y]*c
  return result
}
function reference(v, {alpha,beta,gamma}, screen){
  v=turn(v,2,-screen)
  v=turn(v,1,gamma)
  v=turn(v,0,beta)
  return turn(v,2,alpha)
}

test('clockwise phone rolls tilt the displayed horizon counterclockwise and vice versa',()=>{
  for(const angle of [-80,-42,-15,0,18,37,75]){
    // At level pitch the rear lens faces north. The top edge tips toward
    // the right for positive angle and the native right axis points down.
    const p=phonePose(input(angle>0?270:angle<0?90:0,90-Math.abs(angle),Math.sign(angle)*90))
    near(p.heading,0)
    near(p.pitch,0)
    near(p.roll,-angle)
  }
})

test('display rotation cancels a physical quarter turn in both landscapes',()=>{
  const right=input(270,0,90)
  const left=input(90,0,-90)
  for(const [event,angle] of [[right,270],[right,-90],[left,90],[left,-270],[input(0,90,0),0],[input(180,-90,0),180]]){
    const p=phonePose(event,angle)
    near(p.roll,0)
    near(p.pitch,0)
    near(p.heading,0)
  }
  // Orientation lock leaves portrait axes in place.
  near(phonePose(right,0).roll,-90)
  near(phonePose(left,0).roll,90)
})

test('camera rays reproduce W3C axes at mixed pitch, yaw, roll and screen rotation',()=>{
  for(const alpha of [0,47,216,350])for(const beta of [-173,-122,-90,-40,0,25,90,155,180])
  for(const gamma of [-90,-51,0,17,86])for(const screen of [0,90,180,270]){
    const event=input(alpha,beta,gamma)
    const p=phonePose(event,screen,97)
    const basis=cameraAxes(p)
    for(const [name,axis] of [['forward',[0,0,-1]],['right',[1,0,0]],['up',[0,1,0]]]){
      const expected=reference(axis,event,screen)
      expected.forEach((v,i)=>near(basis[name][i],v))
    }
  }
})

test('a compass reading cannot change the horizon, and invalid samples fail safely',()=>{
  const event=input(41,55,-27)
  const old=phonePose(event,90)
  const compass=phonePose({...event,webkitCompassHeading:293},90)
  near(compass.heading,293)
  near(compass.roll,old.roll)
  near(compass.pitch,old.pitch)
  assert.equal(compass.reference,'Device compass')
  const invalid=phonePose({...event,webkitCompassHeading:293,webkitCompassAccuracy:-1},90)
  near(invalid.heading,old.heading)
  assert.equal(invalid.reference,'Absolute')
  assert.equal(phonePose({beta:null,gamma:0}),null)
  assert.equal(phonePose(input(0,0,NaN)),null)
  assert.equal(phonePose({alpha:null,beta:90,gamma:0}).reference,'Relative')
})

test('crossing straight up holds heading near zenith without spinning the sky',()=>{
  for(const magnetic of [false,true]){
    let last
    for(const beta of [177,179,180,-179,-177]){
      const event=input(330,beta,0)
      if(magnetic)event.webkitCompassHeading=beta<0?217:37
      const pose=phonePose(event,0,last)
      if(Math.abs(beta)>=179)near(pose.heading,magnetic?37:30)
      const right=cameraAxes(pose).right
      if(last)cameraAxes(last).right.forEach((v,i)=>near(right[i],v))
      last=pose
    }
  }
})

test('actual HUD horizon lies on earth-horizontal rays through a rolled rear camera',()=>{
  const w=390,h=844,f=490
  const hfov=360/Math.PI*Math.atan(w/2/f)
  for(const gamma of [-85,-58,29,68])for(const screen of [0,90,180,270]){
    const event=input(70,59,gamma)
    const p={...phonePose(event,screen),hfov}
    const horizon=horizonPlane(w,h,p)
    for(const azimuth of [-15,0,15]){
      const x=horizon.x(p.heading+azimuth)
      const u=x*Math.cos(horizon.angle)-horizon.y*Math.sin(horizon.angle)
      const v=x*Math.sin(horizon.angle)+horizon.y*Math.cos(horizon.angle)
      near(reference([u/f,-v/f,-1],event,screen)[2],0)
      near(horizon.sky(w/2+u,h/2+v),0)
    }
  }
})
