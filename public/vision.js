// Daylight-only appearance check. This is a color and texture
// heuristic, not a trained classifier. The thresholds are intentionally
// conservative; phones vary in exposure, color processing and field of view.
const SIDE = 128
const COUNT = SIDE * SIDE
const CENTER = 8
const START = (SIDE - CENTER) / 2
const END = START + CENTER
const skip = (label, detail) => ({ label, detail, fraction: null })
const reject = (label, detail) => ({
  ...skip(label, detail), kind: 'unknown', mask: null, confidence: 'none'
})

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

// Preserve the original whole-crop readout for the one-shot camera check.
export function classifyCrop(rgba) {
  const { label, detail, fraction } = inspect(rgba, false)
  return { label, detail, fraction }
}

// 128 × 128 opaque RGBA pixels. The label describes the central target.
// The mask and fraction describe cloud-like pixels in the entire sample.
// No video, DOM, location, network access or frame history is needed.
export function analyzeTarget(rgba) {
  return inspect(rgba, true)
}

function inspect(rgba, aimed) {
  if (rgba?.length !== COUNT * 4) return reject('No frame', 'Wait for the camera to start.')
  const signal = new Float32Array(COUNT)
  const tint = new Uint8Array(COUNT)
  const histogram = new Uint16Array(256)
  let dark = 0, clipped = 0, other = 0, blue = 0
  let centerDark = 0, centerClip = 0, centerOther = 0
  let sum = 0, sum2 = 0
  for (let i = 0; i < COUNT; i++) {
    const r = rgba[4 * i], g = rgba[4 * i + 1], b = rgba[4 * i + 2]
    const center = aimed && i >= START * SIDE && i < END * SIDE && i % SIDE >= START && i % SIDE < END
    const light = .21 * r + .72 * g + .07 * b
    sum += light
    sum2 += light * light
    const excess = (b - r) / Math.max(64, b)
    signal[i] = .55 * light / 255 - .45 * excess
    // Code 255 is reserved for unusable pixels, excluded from the mask.
    tint[i] = 255
    if (light < 48) {
      dark++
      if (center) centerDark++
    } else if (Math.min(r, g, b) > 246) {
      clipped++
      if (center) centerClip++
    // Warm sunlight can raise both red and green over blue on a cloud.
    // Reject a green peak relative to BOTH neighbors, plus strong red casts.
    } else if (rgba[4 * i + 3] < 200 || r - b > Math.max(24, b * .22) || g > Math.max(r, b) + 12 ||
        Math.abs(g - (b + r) / 2) > 40 || b - g > 105) {
      other++
      if (center) centerOther++
    } else {
      if (excess > .28) blue++
      tint[i] = Math.round(Math.max(0, excess) * 254)
      histogram[tint[i]]++
    }
  }
  const mean = sum / COUNT
  if (dark > COUNT * .12 || mean < 65 || centerDark > 8) return reject('Too dark', 'Use daylight and keep the sky in the center.')
  if (clipped > COUNT * .08 || mean > 240 || centerClip > 8) return reject('Glare or clipping', 'Aim away from bright glare and retry.')
  if (other > COUNT * .10 || centerOther > 8) return reject('Sky unclear', 'Avoid ground, trees, buildings and strong color casts.')

  // Relative red/blue contrast helps distinguish a cool, shaded cloud from
  // a much bluer background. Clamp this adjustment for gray overcast frames.
  let reference = 254, tail = 0
  while (reference > 0 && (tail += histogram[reference]) < COUNT * .1) reference--
  const limit = aimed ? Math.min(80, Math.max(40, reference * .52)) : 40
  const mask = new Uint8Array(COUNT)
  let cloud = 0, centerCloud = 0, centerBlue = 0
  for (let i = 0; i < COUNT; i++) {
    if (tint[i] <= limit) {
      mask[i] = 1
      cloud++
    }
  }
  for (let y = START; y < END; y++) {
    for (let x = START; x < END; x++) {
      const i = y * SIDE + x
      centerCloud += mask[i]
      if (tint[i] > Math.max(71, limit + 12) && tint[i] < 255) centerBlue++
    }
  }

  // Compare short gradients. Aligned edges across the crop
  // suggest streaks. Rounded edges tend to vary more in orientation.
  let xx = 0, yy = 0, xy = 0, edges = 0, energy = 0
  let dxSum = 0, dySum = 0, strength = 0
  let local = 0, local2 = 0
  const columns = new Uint8Array(SIDE)
  for (let y = 3; y < SIDE; y++) {
    let row = 0
    for (let x = 3; x < SIDE; x++) {
      const i = y * SIDE + x
      const dx = signal[i] - signal[i - 3], dy = signal[i] - signal[i - 3 * SIDE]
      energy += dx * dx + dy * dy
      // Prefer texture around the reticle. Distant streaks should not
      // determine the shape of an isolated puff under the crosshair.
      if (!aimed || (x >= 32 && x < 96 && y >= 32 && y < 96)) {
        // Symmetric differences give both components the same center,
        // including along diagonal boundaries.
        const gx = aimed ? signal[i + 2] - signal[i - 2] : dx
        const gy = aimed ? signal[i + 2 * SIDE] - signal[i - 2 * SIDE] : dy
        xx += gx * gx
        yy += gy * gy
        xy += gx * gy
        dxSum += gx
        dySum += gy
        strength += Math.sqrt(gx * gx + gy * gy)
        local += signal[i]
        local2 += signal[i] * signal[i]
      }
      if (Math.abs(dx) > .16) columns[x]++
      if (Math.abs(dy) > .16) row++
      if (Math.abs(dx) + Math.abs(dy) > .09) edges++
    }
    if (row > .72 * SIDE) return reject('Possible obstruction', 'Center an unobstructed patch of daylight sky.')
  }
  if (Math.max(...columns) > .72 * SIDE || edges > .6 * COUNT) {
    return reject('Possible obstruction', 'Move away from buildings, foliage or other objects.')
  }
  const texture = Math.sqrt(energy / COUNT)
  const textureAtTarget = aimed ? Math.sqrt((xx + yy) / (64 * 64)) : texture
  // One sharp boundary across the target has almost no opposing gradients.
  // A streak normally has both a leading and a trailing edge.
  if (aimed && textureAtTarget > .06 && Math.hypot(dxSum, dySum) > strength * .8) {
    return reject('Possible obstruction', 'Move the reticle away from hard edges.')
  }
  const alignment = Math.hypot(xx - yy, 2 * xy) / (xx + yy || 1)
  const contrast = Math.sqrt(Math.max(0, sum2 / COUNT - mean * mean))
  const localContrast = Math.sqrt(Math.max(0, local2 / 4096 - (local / 4096) ** 2))
  const fraction = cloud / COUNT
  const result = (kind, label, confidence, detail) => ({ kind, label, confidence, detail, mask, fraction })
  if (aimed ? centerBlue >= 48 : blue > .94 * COUNT && fraction < .02 && texture < .035) {
    return result('blue', aimed ? 'Blue sky' : 'Mostly blue sky', 'moderate', 'Moderate confidence. Thin clouds or haze can be missed.')
  }
  if (aimed && centerCloud < 32) {
    return reject('Unclear target', 'Center the reticle inside the cloud, away from its edge.')
  }
  if (fraction > .94 && contrast > 2.5 && contrast < 32 && texture < .035) {
    return result('layer', 'Uniform layer', 'low', 'Low confidence. Haze and gray surfaces can look similar.')
  }
  if (blue > .12 * COUNT && fraction > .025 && alignment > .62 && textureAtTarget > .025) {
    return result('streak', 'Wispy streaks', 'low', 'Low confidence. Aligned streaks cannot establish cloud type or height.')
  }
  const distinct = aimed ? localContrast > .055 && fraction > .015 : contrast > 12 && fraction > .07
  if (distinct && textureAtTarget > .035 && alignment < .62) {
    return result('puffy', 'Puffy or cellular', 'moderate', 'Moderate confidence in texture only. Cloud type and height are unknown.')
  }
  if (aimed && blue > .05 * COUNT && contrast > 5 && fraction > .01) {
    return result('cloud', 'Cloud-like patch', 'low', 'Low confidence. The target differs from the blue sky, but its shape is unclear.')
  }
  return reject('Inconclusive', 'Color or texture is ambiguous. Try an unobstructed patch of sky in daylight.')
}
