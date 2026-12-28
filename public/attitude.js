// W3C Device Orientation, appendix A.2. Columns of Rz(alpha) Rx(beta)
// Ry(gamma) give the native device axes in an east/north/up frame.
// https://www.w3.org/TR/orientation-event/#alternative-orientation-representations
const rad = Math.PI / 180
const wrap = value => ((value % 360) + 360) % 360
const delta = value => wrap(value + 180) - 180

export function phonePose(event, screenAngle = 0, last = 0) {
  const {alpha, beta, gamma, webkitCompassHeading: compass} = event
  if (![beta, gamma].every(Number.isFinite)) return null

  const a = Number.isFinite(alpha) ? alpha * rad : 0
  const b = beta * rad, g = gamma * rad
  const s = Number.isFinite(screenAngle) ? screenAngle * rad : 0
  const ca = Math.cos(a), sa = Math.sin(a)
  const cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g)
  const cs = Math.cos(s), ss = Math.sin(s)

  // The optical axis of the rear lens is -Z. A display rotation changes
  // which edges are screen right and top, without changing that axis.
  const east = -ca * sg - sa * sb * cg
  const north = -sa * sg + ca * sb * cg
  const vertical = -cb * cg
  const horizontal = Math.hypot(east, north)
  const pitch = Math.atan2(vertical, horizontal) / rad
  const yaw = Math.atan2(east, north) / rad

  // Project earth up onto the *displayed* right and top. Positive canvas
  // angles run clockwise, so the horizon slopes down toward a raised edge.
  const nativeRight = -cb * sg
  const rightUp = nativeRight * cs - sb * ss
  const topUp = nativeRight * ss + sb * cs
  let roll = Math.atan2(rightUp, topUp) / rad

  const magnetic = Number.isFinite(compass) && compass >= 0 &&
    !(Number.isFinite(event.webkitCompassAccuracy) && event.webkitCompassAccuracy < 0)
  const reference = magnetic ? 'Device compass' :
    event.absolute && Number.isFinite(alpha) ? 'Absolute' : 'Relative'
  let heading = wrap(magnetic ? compass : yaw)
  let compassOffset = magnetic ? delta(heading - yaw) : 0
  if (horizontal < .03) {
    // Heading is singular straight up or down. Keep the last azimuth and
    // use the projected right vector to preserve the apparent sky rotation.
    const prior = Number.isFinite(last) ? last : last?.heading
    heading = Number.isFinite(prior) ? wrap(prior) : 0
    compassOffset = magnetic && Number.isFinite(last?.compassOffset) ? last.compassOffset : 0
    const eastRight = (ca * cg - sa * sb * sg) * cs + sa * cb * ss
    const northRight = (sa * cg + ca * sb * sg) * cs - ca * cb * ss
    const direction = Math.atan2(-northRight, eastRight) / rad + compassOffset
    roll = Math.sign(vertical) * delta(direction - heading)
  }
  return {heading, pitch, roll:delta(roll), reference, compassOffset}
}
