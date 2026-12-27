// WebXR has a platform-defined local origin. A session never inherits the
// phone's compass, and an origin reset invalidates any previous alignment.
const DEG = 180 / Math.PI
const SKY_HALF = 1.4
const COMPASS = 'N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW'.split(' ')
const wrap = angle => (angle % 360 + 360) % 360

export async function detectXR(xr = globalThis.navigator?.xr) {
  const supports = async mode => {
    try { return !!(await xr?.isSessionSupported(mode)) } catch { return false }
  }
  const [ar, vr] = await Promise.all([supports('immersive-ar'), supports('immersive-vr')])
  return { ar, vr }
}

// Columns of the viewer transform are right, up and back, in local space.
// At zenith the view has no azimuth. Use the right axis to keep the texture
// oriented and suppress the numerical heading on the instrument.
export function xrPose(m, north = 0) {
  const horizontal = Math.hypot(m[8], m[10])
  const vertical = horizontal < 1e-6
  const yaw = vertical ? Math.atan2(m[2], m[0]) : Math.atan2(-m[8], m[10])
  return {
    heading: wrap(yaw * DEG - north),
    pitch: Math.atan2(-m[9], horizontal) * DEG,
    roll: vertical ? 0 : Math.atan2(m[1], m[5]) * DEG,
    hfov: 2 * Math.atan(SKY_HALF) * DEG
  }
}

function canvas2D(size) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('XR drawing surface unavailable')
  return ctx
}

function instrument(ctx, pose, north, state, vr) {
  const aligned = north !== null
  const bearing = Math.round(pose.heading) % 360
  const cardinal = COMPASS[Math.round(bearing / 22.5) % 16]
  const compass = aligned && Math.abs(pose.pitch) < 87
    ? String(bearing).padStart(3, '0') + '° ' + cardinal
    : '—'
  const pitch = Math.round(pose.pitch)
  const title = compass + '    /    ' + (pitch > 0 ? '+' : '') + pitch + '° EL'
  const prompt = aligned ? 'Select facing true north to realign'
    : Math.abs(pitch) > 45 ? 'Look level to align' : 'Face true north and select to align'
  const { station, wind, cloud, alert, status } = state
  const key = [title, prompt, station, wind, cloud, alert, status, vr].join('|')
  if (ctx.lastHUD === key) return false
  ctx.lastHUD = key
  const paper = '#d0ffdb', mint = '#73ff8e', amber = '#ffda88'
  const panel = (top, width, height, color = 'rgba(4,18,29,.84)') => {
    ctx.fillStyle = color
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(384 - width / 2, top, width, height, 18)
    else ctx.rect(384 - width / 2, top, width, height)
    ctx.fill()
  }
  const line = (text, y, size, color = paper, width = 620) => {
    ctx.fillStyle = color
    ctx.font = '600 ' + size + 'px system-ui, sans-serif'
    ctx.fillText(text || '', 384, y, width)
  }
  ctx.clearRect(0, 0, 768, 768)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  panel(60, 512, 90)
  line(title, 92, 32, mint)
  line(prompt, 128, 19, aligned ? paper : amber, 485)
  if (!aligned) {
    panel(287, 600, 106)
    line('Align the compass', 316, 29, mint)
    line('Look north, then press the trigger, pinch or tap.', 358, 21, paper, 556)
  } else {
    ctx.strokeStyle = paper
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(384, 384, 8, 0, Math.PI * 2)
    ctx.stroke()
  }
  if (alert) {
    panel(498, 660, 50, '#8b3129')
    line(alert, 523, 23)
  }
  panel(560, 660, 134)
  line([station, wind].filter(Boolean).join('    /    '), 588, 27, mint)
  line(cloud, 629, 25)
  line([vr ? 'VR' : 'MR', status].filter(Boolean).join('   ·   '), 670, 20, '#b9d8e6')
  return true
}

// The sky is direction-only (w=0), so there is no false binocular parallax
// for distant clouds. The separate, head-relative HUD sits 2 m away. Every
// eye uses the runtime's actual asymmetric projection and inverse pose.
function createRenderer(gl) {
  const program = gl.createProgram()
  function attach(type, source) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  attach(gl.VERTEX_SHADER, `
    attribute vec2 position;
    uniform mat4 projection, eye, source;
    uniform vec2 plane;
    varying mediump vec2 uv;
    varying mediump vec3 ray;
    void main() {
      uv = vec2(.5 + .5 * position.x, .5 - .5 * position.y);
      vec4 point = source * vec4(position * plane.x, -1., plane.y);
      ray = point.xyz;
      gl_Position = projection * eye * point;
      gl_Position.z = 0.;
    }`)
  attach(gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform sampler2D image;
    uniform bool skyBackground;
    varying mediump vec2 uv;
    varying mediump vec3 ray;
    void main() {
      vec4 c = texture2D(image, uv);
      if (skyBackground) {
        float a = normalize(ray).y;
        vec3 sky = mix(vec3(.36,.59,.72), vec3(.04,.16,.30), smoothstep(0., .94, a));
        vec3 ground = mix(vec3(.05,.13,.17), vec3(.18,.34,.37), smoothstep(-.5, .0, a));
        c += (1. - c.a) * vec4(mix(ground, sky, smoothstep(-.008,.008,a)), 1.);
      }
      gl_FragColor = c;
    }`)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('XR shader failed to link')
  gl.useProgram(program)
  const location = name => gl.getUniformLocation(program, name)
  const plane = location('plane'), background = location('skyBackground')
  const projection = location('projection'), eye = location('eye'), source = location('source')
  const position = gl.getAttribLocation(program, 'position')
  const quad = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, quad)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)

  function surface(size) {
    const ctx = canvas2D(size)
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    function upload() {
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, ctx.canvas)
    }
    function project(matrix, half, distanceW, vr = false) {
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.uniformMatrix4fv(source, false, matrix)
      gl.uniform2f(plane, half, distanceW)
      gl.uniform1i(background, vr ? 1 : 0)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    return { ctx, upload, project, texture }
  }
  const sky = surface(1024), hud = surface(768)
  function setView(layer, view) {
    const v = layer.getViewport(view)
    gl.viewport(v.x, v.y, v.width, v.height)
    gl.uniformMatrix4fv(projection, false, view.projectionMatrix)
    gl.uniformMatrix4fv(eye, false, view.transform.inverse.matrix)
  }
  function dispose() {
    gl.deleteTexture(sky.texture)
    gl.deleteTexture(hud.texture)
    gl.deleteProgram(program)
    gl.deleteBuffer(quad)
  }
  return { sky, hud, setView, dispose }
}

export async function startXR({ mode, draw, getState, onEnd, onError }) {
  if (!navigator.xr || !globalThis.XRWebGLLayer) throw new Error('WebXR is unavailable here')
  // Request directly from the initiating gesture, before any other awaits.
  const session = await navigator.xr.requestSession(mode)
  const canvas = document.createElement('canvas')
  let running = false, ended = false, space, renderer, gl
  let north = null, lastPose, skyMatrix, lastDraw = -Infinity
  function align() {
    if (lastPose && Math.abs(lastPose.pitch) <= 45) {
      north = lastPose.heading
      lastDraw = -Infinity
    }
  }
  function reset() {
    north = lastPose = skyMatrix = null
    lastDraw = -Infinity
  }
  function finish() {
    if (ended) return
    ended = true
    session.removeEventListener('select', align)
    space?.removeEventListener('reset', reset)
    canvas.removeEventListener('webglcontextlost', lost)
    renderer?.dispose()
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    if (running) onEnd?.()
  }
  async function end() {
    if (!ended) await session.end().catch(() => {}).finally(finish)
  }
  function fail(error) {
    if (!ended) end().then(() => onError?.(error))
  }
  function lost() { fail(new Error('XR display disconnected')) }
  session.addEventListener('end', finish, { once: true })
  try {
    const options = { alpha: true, antialias: false, depth: false, xrCompatible: true }
    gl = canvas.getContext('webgl2', options) || canvas.getContext('webgl', options)
    if (!gl) throw new Error('WebGL unavailable for this headset')
    space = await session.requestReferenceSpace('local')
    if (ended) throw new Error('Session closed before setup completed')
    const layer = new XRWebGLLayer(session, gl, options)
    session.updateRenderState({ baseLayer: layer })
    renderer = createRenderer(gl)
    const { sky, hud } = renderer
    const vr = mode === 'immersive-vr' || session.environmentBlendMode === 'opaque'
    if (vr) gl.clearColor(.05, .15, .23, 1)
    session.addEventListener('select', align)
    space.addEventListener('reset', reset)
    canvas.addEventListener('webglcontextlost', lost)

    function frame(time, xrFrame) {
      if (ended) return
      try {
        const viewer = xrFrame.getViewerPose(space)
        gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer)
        gl.clear(gl.COLOR_BUFFER_BIT)
        if (viewer) {
          const matrix = viewer.transform.matrix
          lastPose = xrPose(matrix)
          const pose = { ...lastPose, heading: wrap(lastPose.heading - (north ?? 0)) }
          // Share one weather upload across both eyes. Reproject its original
          // orientation at headset refresh even between canvas updates.
          if (!skyMatrix || (north !== null && time - lastDraw >= 33)) {
            sky.ctx.clearRect(0, 0, 1024, 1024)
            if (north !== null) {
              sky.ctx.save()
              draw(sky.ctx, 1024, 1024, pose)
              sky.ctx.restore()
            }
            sky.upload()
            skyMatrix = matrix
            lastDraw = time
          }
          if (instrument(hud.ctx, pose, north, getState(), vr)) hud.upload()
          for (const view of viewer.views) {
            renderer.setView(layer, view)
            sky.project(north === null ? matrix : skyMatrix, SKY_HALF, 0, vr)
            // Fit the panel on narrower hand-held AR displays as well.
            const p = view.projectionMatrix
            hud.project(matrix, Math.min(.59, .94 / p[0], .94 / p[5]), .5)
          }
        } else {
          lastPose = null
        }
        session.requestAnimationFrame(frame)
      } catch (error) { fail(error) }
    }
    session.requestAnimationFrame(frame)
    running = true
    return { end }
  } catch (error) {
    await end()
    throw error
  }
}
