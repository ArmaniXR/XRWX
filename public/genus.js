// Local, daylight-only ranking of the ten genera in the field guide.
// The scores are normalized heuristic weights conditional on a cloud at
// the reticle. They have not been calibrated on labelled phone images.
import { guideEntries } from './guide.js'

const side = 128
const maxStationKm = 25
const clamp = value => Math.max(0, Math.min(1, value))
const ramp = (x, min, max) => clamp((x - min) / (max - min))
const light = (rgba, i) => .21 * rgba[4*i] + .72 * rgba[4*i+1] + .07 * rgba[4*i+2]

// Compare cloud interiors at two separations. Blue gaps contribute to
// outline geometry, never to the estimate of cloud shading or brightness.
function texture(rgba, mask) {
  let count = 0, sum = 0, short = 0, long = 0, pairs = 0, farPairs = 0, edges = 0
  let gapX = 0, gapY = 0
  for (let y = 16; y < 112; y++) {
    for (let x = 16; x < 112; x++) {
      const i = y * side + x
      // Two orthogonal transects across the mask, sampled three pixels
      // apart to reduce the sensitivity to small holes and camera noise.
      edges += (mask[i] ^ mask[i+3]) + (mask[i] ^ mask[i+3*side])
      if (!mask[i]) {
        gapX += x - 63.5
        gapY += y - 63.5
        continue
      }
      const v = light(rgba, i)
      sum += v
      count++
      if (mask[i+3]) { short += Math.abs(v - light(rgba, i+3)); pairs++ }
      if (mask[i+3*side]) { short += Math.abs(v - light(rgba, i+3*side)); pairs++ }
      if (mask[i+15]) { long += Math.abs(v - light(rgba, i+15)); farPairs++ }
      if (mask[i+15*side]) { long += Math.abs(v - light(rgba, i+15*side)); farPairs++ }
    }
  }
  // Mean run length = area / (half the boundary crossings per axis).
  // Pixel width is only a relative cue. Lens FOV, cropping and perspective
  // preclude applying the Atlas's angular size cutoffs directly.
  const width = Math.min(96, 12 * count / Math.max(1, edges))
  const fine = short / Math.max(1, pairs)
  const broad = long / Math.max(1, farPairs)
  // Gaps clustered on one side of a large shaded mass favor a distinct
  // heap. Ignore the centroid when only a few background pixels remain.
  const gapOffset = Math.hypot(gapX, gapY) / Math.max(480, 96 * 96 - count)
  return {
    width, fill: count / (96 * 96),
    offCenter: ramp(gapOffset, 10, 30),
    brightness: sum / Math.max(1, count),
    shading: ramp(broad, 4, 22),
    grain: ramp(fine / Math.max(4, broad), .35, .95),
    repeated: ramp(count / Math.max(1, width * width), 1.6, 6)
  }
}

function visualWeights(kind, f) {
  // Small background weights keep other genera possible even in an
  // apparently clean crop. A small view cannot establish vertical growth.
  const w = { Cu:.2, Sc:.2, Ac:.2, Cc:.1, St:.1, As:.1, Cs:.1, Ci:.1, Ns:.04, Cb:.04 }
  const lightSheet = ramp(f.brightness, 176, 228)
  const dark = 1 - ramp(f.brightness, 98, 170)
  let cue
  // At a broad sunlit edge the short gradients can all point in the
  // same direction. Look for a much wider shaded mass behind that edge.
  const heap = (1 - f.repeated) * f.shading * f.offCenter
  const shadedEdge = kind === 'streak' && heap > .5 && f.width > 40
  if (kind === 'streak' && !shadedEdge) {
    const veil = ramp(f.fill, .35, .9)
    w.Ci += 4.4 - 2.6 * veil
    w.Cs += .7 + 2.2 * veil
    w.Ac += .4 + f.shading
    w.Cc += .35 * (1 - f.shading)
    cue = veil > .5 ? 'Aligned streaks across a broad veil.' : 'Aligned strands with sky between them.'
  } else if (kind === 'layer') {
    w.St += 2.3 - .8 * f.shading
    w.As += 1.9 + .4 * f.shading
    w.Cs += 1.8 * lightSheet
    w.Ns += 1.6 * dark
    w.Sc += f.shading
    cue = dark > .5 ? 'Dark, nearly continuous sheet.' : 'Even sheet with little edge texture.'
  } else if (kind === 'puffy' || shadedEdge) {
    const deck = ramp(f.fill, .36, .88) * (1 - .65 * heap)
    const small = (1 - ramp(f.width, 11, 28)) * f.repeated
    const grains = (1 - ramp(f.width, 6, 13)) * (1 - f.shading) * f.repeated
    const isolated = (1 - f.repeated) * (1 - deck)
    w.Cu += .65 + 4 * isolated + f.shading * (1 - deck)
    w.Sc += (1 - small) * (.5 + 3.2 * deck + f.repeated)
    w.Ac += .35 + 2.9 * small + .7 * f.grain - 1.7 * grains
    w.Cc += 3.4 * grains
    w.Cb += .25 * f.shading
    cue = grains > .5 ? 'Fine, repeated grains with little shading.'
      : small > .4 ? 'Several small rounded elements.'
      : heap > .5 ? 'A shaded heap with gaps to one side.'
      : isolated > .5 ? 'A distinct rounded mass with gaps around it.'
      : 'Broad, uneven cloud elements close together.'
  } else {
    // A partial cloud with a poorly resolved outline gives a diffuse rank.
    w.Cu += .8
    w.Sc += .7 + .5 * f.shading
    w.Ac += .6
    w.Cs += .5 * lightSheet
    w.As += .3
    w.St += .25
    cue = 'Cloud edge only partly resolved.'
  }
  return { weights:w, cue }
}

// Only use actual, recent station layers supplied for a GPS scan. Several
// layers can occupy the sightline. Average their support so adding another
// report level cannot make the entire ranking more certain.
function adjustForReport(weights, data) {
  if (!data || data.demo || data.stale || data.interpolated ||
      !['AWC','NWS'].includes(data.source) || !Array.isArray(data.clouds)) return null
  const km = data.distanceKm
  const minutes = (Date.now() - Date.parse(data.observed)) / 60000
  if (!Number.isFinite(km) || km < 0 || km >= maxStationKm || !(minutes >= -5 && minutes < 90)) return null
  const layers = data.clouds.filter(l => ['FEW','SCT','BKN','OVC'].includes(l?.cover)
    && Number.isFinite(l.baseFt) && l.baseFt >= 0)
  if (!layers.length) return null
  const strength = (1 - km / maxStationKm) * (1 - ramp(minutes, 20, 90))
  for (const {code, bandFt:[lo,hi]} of guideEntries) {
    let support = 0
    for (const {baseFt, type} of layers) {
      // Smooth transitions around the guide's overlapping height bands.
      const distance = Math.max(lo - baseFt, baseFt - hi, 0)
      support += .75 * (1 - clamp(distance / 3500))
      if ((code === 'Cu' && type === 'TCU') || (code === 'Cb' && type === 'CB')) support += 1
    }
    weights[code] *= 1 + strength * support / layers.length
  }
  return layers.length === 1 ? 'One nearby METAR layer considered.' : 'Multiple nearby METAR layers considered.'
}

// Pass the same 128 × 128 camera pixels and analyzeTarget result together.
// No pixels, history, weather or location are retained by this module.
export function rankGenera(rgba, reading, data = null) {
  if (rgba?.length !== side * side * 4 || reading?.mask?.length !== side * side ||
      !['puffy','layer','streak','cloud'].includes(reading.kind)) return null
  const { weights, cue } = visualWeights(reading.kind, texture(rgba, reading.mask))
  const report = adjustForReport(weights, data)
  const total = Object.values(weights).reduce((a,b) => a + b, 0)
  // Blend in a small uniform distribution. Even distinct textures can
  // come from several genera or a mixture of clouds at different levels.
  const rank = guideEntries.map(({code,name}) => ({
    code, name, probability:.88 * weights[code] / total + .12 / guideEntries.length
  }))
    .sort((a,b) => b.probability - a.probability)
  return { ...rank[0], alternatives:rank.slice(1,3), evidence:report ? [cue, report] : [cue] }
}
