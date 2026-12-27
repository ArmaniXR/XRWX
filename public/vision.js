// On-demand, daylight-only appearance check. This is a color and texture
// heuristic, not a trained classifier. The thresholds are intentionally
// conservative; phones vary in exposure, color processing and field of view.
const SIDE = 128
const COUNT = SIDE * SIDE
const skip = (label, detail) => ({ label, detail, fraction: null })

export function analyzeSky(video) {
  if (!video?.videoWidth || !video.videoHeight || video.readyState < 2) {
    return skip('Camera not ready', 'Start the rear camera and wait for a clear daylight view.')
  }
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = SIDE
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const w = video.videoWidth, h = video.videoHeight
    const side = Math.min(w, h) * .72
    ctx.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, SIDE, SIDE)
    return classifyCrop(ctx.getImageData(0, 0, SIDE, SIDE).data)
  } catch {
    return skip('Frame unavailable', 'The browser could not sample this camera. Try a fresh camera view.')
  }
}

// Input is the RGBA center crop. The fraction describes only these pixels,
// never the whole sky, the station observation or an area around the user.
export function classifyCrop(rgba) {
  const signal = new Float32Array(COUNT)
  let dark = 0, clipped = 0, other = 0, blue = 0, cloud = 0
  let sum = 0, sum2 = 0
  for (let i = 0; i < COUNT; i++) {
    const r = rgba[4 * i], g = rgba[4 * i + 1], b = rgba[4 * i + 2]
    const light = .21 * r + .72 * g + .07 * b
    sum += light
    sum2 += light * light
    if (light < 48) dark++
    if (Math.min(r, g, b) > 246) clipped++
    // Reject strong color casts, vegetation, and many built surfaces.
    if (r - b > Math.max(24, b * .22) || Math.abs(g - (b + r) / 2) > 32 || b - g > 105) other++
    const excess = (b - r) / Math.max(64, b)
    if (excess > .28) blue++
    if (excess < .16) cloud++
    signal[i] = .55 * light / 255 - .45 * excess
  }
  const mean = sum / COUNT
  if (dark > COUNT * .12 || mean < 65) return skip('Too dark', 'Use daylight and keep the sky in the center.')
  if (clipped > COUNT * .08 || mean > 240) return skip('Glare or clipping', 'Aim away from bright glare and retry.')
  if (other > COUNT * .10) return skip('Sky unclear', 'Avoid ground, trees, buildings and strong color casts.')

  // Compare gradients three samples apart. Aligned edges across the crop
  // suggest streaks. Rounded edges tend to vary more in orientation.
  let xx = 0, yy = 0, xy = 0, edges = 0
  const columns = new Uint8Array(SIDE)
  for (let y = 3; y < SIDE; y++) {
    let row = 0
    for (let x = 3; x < SIDE; x++) {
      const i = y * SIDE + x
      const dx = signal[i] - signal[i - 3], dy = signal[i] - signal[i - 3 * SIDE]
      xx += dx * dx
      yy += dy * dy
      xy += dx * dy
      if (Math.abs(dx) > .16) columns[x]++
      if (Math.abs(dy) > .16) row++
      if (Math.abs(dx) + Math.abs(dy) > .09) edges++
    }
    if (row > .72 * SIDE) return skip('Possible obstruction', 'Center an unobstructed patch of daylight sky.')
  }
  if (Math.max(...columns) > .72 * SIDE || edges > .6 * COUNT) {
    return skip('Possible obstruction', 'Move away from buildings, foliage or other objects.')
  }
  const texture = Math.sqrt((xx + yy) / COUNT)
  const alignment = Math.hypot(xx - yy, 2 * xy) / (xx + yy || 1)
  const contrast = Math.sqrt(Math.max(0, sum2 / COUNT - mean * mean))
  const fraction = cloud / COUNT

  if (blue > .94 * COUNT && fraction < .02 && texture < .035) {
    return { label: 'Mostly blue sky', detail: 'Moderate confidence. Thin clouds or haze can be missed.', fraction }
  }
  if (fraction > .94 && contrast > 2.5 && contrast < 32 && texture < .035) {
    return { label: 'Uniform layer', detail: 'Low confidence. Haze and gray surfaces can look similar.', fraction }
  }
  if (blue > .12 * COUNT && fraction > .025 && alignment > .62 && texture > .025) {
    return { label: 'Wispy streaks', detail: 'Low confidence. Aligned streaks cannot establish cloud type or height.', fraction }
  }
  if (fraction > .07 && texture > .035 && contrast > 12 && alignment < .62) {
    return { label: 'Puffy or cellular', detail: 'Moderate confidence in texture only. Cloud type and height are unknown.', fraction }
  }
  return skip('Inconclusive', 'Color or texture is ambiguous. Try an unobstructed patch of sky in daylight.')
}
