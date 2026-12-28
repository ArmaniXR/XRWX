// WebXR has a platform-defined local origin. A session never inherits the
// phone's compass, and an origin reset invalidates any previous alignment.
const DEG = 180 / Math.PI
const SKY_HALF = 1.4
const MENU_DEPTH = 2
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

// A common angular scale keeps corresponding points at the same stereo depth.
// The outermost eye ray determines sky coverage, the innermost the HUD size.
export function viewExtents(views) {
  let sky = SKY_HALF, hud = .58
  for (const view of views) {
    const p = view.projectionMatrix
    for (const [axis, offset] of [[0,8],[5,9]]) {
      if (!p[axis]) continue
      const extent = Math.abs(p[offset])
      const focal = Math.abs(p[axis])
      sky = Math.max(sky, (1 + extent) / focal + .09)
      hud = Math.min(hud, (1 - extent) / focal - .03)
    }
  }
  return { sky: Math.min(sky, 3), hud: Math.max(.16, hud) }
}

const layerNames = [
  ['horizon','Horizon'], ['wind','Wind'],
  ['cloud','Clouds'], ['fronts','Fronts'],
  ['goes','GOES'], ['alerts','Alerts'],
  ['range','Measure'], ['guide','Cloud guide'],
  ['sim','Simulated clouds']
]
const controls = layerNames.map(([id, name], i) =>
  ({ id, name, x: 55 + i % 2 * 337, y: 151 + Math.floor(i / 2) * 82, w: id==='sim' ? 658 : 321, h: 74 }))
const footer = (keys, names) => keys.map((id, i) =>
  ({ id, name: names[i], x: 55 + i * 224, y: 565, w: 210, h: 76 }))
const menuButtons = [...controls, ...footer(['calibrate','end','close'], ['Realign','Exit XR','Done'])]
const guideButtons = footer(['prev','menu','next'], ['Previous','Layers','Next'])

// Intersect the -Z ray with the same physical plane used by the vertex
// shader. The panel remains where it opened while the viewer looks around.
export function menuPoint(anchor, half, ray) {
  if (!ray || !anchor || !(half > 0)) return null
  function dot(axis, x, y, z) {
    return anchor[axis]*x + anchor[axis+1]*y + anchor[axis+2]*z
  }
  const origin = axis => dot(axis, ray[12]-anchor[12], ray[13]-anchor[13], ray[14]-anchor[14])
  const direction = axis => -dot(axis, ray[8], ray[9], ray[10])
  const dz = direction(8)
  if (dz >= -1e-5) return null
  const t = (-MENU_DEPTH - origin(8)) / dz
  if (!(t > 0)) return null
  const uv = axis => (origin(axis) + direction(axis)*t) / (2 * half * MENU_DEPTH)
  const x = .5 + uv(0), y = .5 - uv(4)
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? {x, y} : null
}

export function menuHit(point, guide = false) {
  if (!point) return null
  return (guide ? guideButtons : menuButtons).find(({x,y,w,h}) =>
    point.x*768 >= x && point.x*768 <= x+w && point.y*768 >= y && point.y*768 <= y+h)?.id ?? null
}

const paper = '#d0ffdb', mint = '#73ff8e', amber = '#ffda88'
function block(ctx,x,y,w,h,color,r=16) {
  ctx.fillStyle = color
  ctx.beginPath()
  if (ctx.roundRect) ctx.roundRect(x,y,w,h,r)
  else ctx.rect(x,y,w,h)
  ctx.fill()
}
function write(ctx,text,x,y,size,color,width=670) {
  ctx.fillStyle = color
  ctx.font = '600 ' + size + 'px system-ui, sans-serif'
  ctx.fillText(text || '', x, y, width)
}
function controlPanel(ctx, menu, state, picture, simulation) {
  const {layers={}, guide=[], alert, front} = state
  const entry = guide[menu.page]
  const key = ['menu', menu.page, !!picture, alert, front, ...layerNames.map(([id])=>layers[id])].join('|')
  if (ctx.lastHUD === key) return false
  ctx.lastHUD = key
  ctx.clearRect(0, 0, 768, 768)
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  block(ctx, 24, 30, 720, 698, 'rgba(3,22,29,.96)', 29)
  if (entry) {
    write(ctx, 'CLOUD FIELD GUIDE    ' + (menu.page+1) + ' / ' + guide.length, 384, 73, 21, mint)
    write(ctx, [entry.code,entry.name].filter(Boolean).join('   ·   '), 384, 118, 32, paper)
    if (picture) ctx.drawImage(picture, 107, 150, 554, 246)
    else if (entry.code) write(ctx, entry.code, 384, 272, 90, mint)
    const lines = []
    for (const word of (entry.description || '').split(/\s+/)) {
      if (lines.length === 0 || lines.at(-1).length + word.length >= 49) lines.push(word)
      else lines[lines.length-1] += ' ' + word
    }
    const step = Math.min(29, 134 / lines.length)
    lines.forEach((text,i) => write(ctx, text, 384, 478 + (i - (lines.length-1)/2)*step, Math.min(23,step*.88), paper, 632))
  } else {
    write(ctx, 'XRWX   /   SKY LAYERS', 384, 76, 28, mint)
    write(ctx, 'Look or point, then pinch or press the trigger.', 384, 118, 21, paper)
  }
  for (const {id,name,x,y,w,h} of entry ? guideButtons : menuButtons) {
    if (id==='sim' && !simulation) continue
    const toggle = id in layers
    const enabled = toggle && layers[id]
    const action = id==='close' || id==='menu'
    block(ctx, x,y,w,h, action ? mint : enabled ? '#15513d' : '#182e3a')
    write(ctx, name, x+w/2-(toggle?39:0), y+h/2, 25, action?'#07231c':paper, w-(toggle?110:26))
    if (toggle) write(ctx, enabled?'ON':'OFF', x+w-48, y+h/2, 21, enabled?mint:'#a2b5c0')
  }
  write(ctx, alert || front || 'Select outside the panel to return to the sky.', 384, 685, 20, alert?amber:paper, 650)
  return true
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
  const prompt = aligned ? 'Pinch or trigger for layers and guide'
    : Math.abs(pitch) > 45 ? 'Look level to align' : 'Face true north and select to align'
  const { station, wind, cloud, alert, status, front } = state
  const key = [title, prompt, station, wind, cloud, alert, status, front, vr].join('|')
  if (ctx.lastHUD === key) return false
  ctx.lastHUD = key
  const panel = (top, width, height, color = 'rgba(4,18,29,.84)') =>
    block(ctx,384-width/2,top,width,height,color)
  const line = (text, y, size, color = paper, width = 620) =>
    write(ctx,text,384,y,size,color,width)
  ctx.clearRect(0, 0, 768, 768)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  panel(24, 512, 84)
  line(title, 52, 31, mint)
  line(prompt, 87, 19, aligned ? paper : amber, 485)
  if (!aligned) {
    panel(287, 600, 106)
    line('Align the compass', 316, 29, mint)
    line('Look north, then press the trigger, pinch or tap.', 358, 21, paper, 556)
  } else {
    for (const [color,width] of [['#001409',5],[mint,2.5]]) {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.arc(384, 384, 8, 0, Math.PI * 2)
      ctx.stroke()
    }
  }
  if (alert) {
    panel(120, 660, 49, '#8b3129')
    line(alert, 145, 23)
  }
  panel(front ? 586 : 622, 660, front ? 151 : 115)
  if (front) line(front, 609, 22)
  line([station, wind].filter(Boolean).join('    /    '), 646, 26, mint)
  line(cloud, 683, 24)
  line([vr ? 'VR' : 'MR', status].filter(Boolean).join('   ·   '), 717, 19, '#b9d8e6')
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
    uniform vec4 pointers;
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
      // Controller pointers stay smooth even when menu text is unchanged.
      if (pointers.x >= 0.) {
        float d = min(distance(uv, pointers.xy), distance(uv, pointers.zw));
        if (d < .014) c = d < .009 ? vec4(1.) : vec4(.02,.12,.1,1.);
      }
      gl_FragColor = c;
    }`)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('XR shader failed to link')
  gl.useProgram(program)
  const location = name => gl.getUniformLocation(program, name)
  const plane = location('plane'), background = location('skyBackground'), pointers = location('pointers')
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
    function project(matrix, half, distanceW, vr = false, dots = []) {
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.uniformMatrix4fv(source, false, matrix)
      gl.uniform2f(plane, half, distanceW)
      gl.uniform1i(background, vr ? 1 : 0)
      gl.uniform4f(pointers, dots[0]?.x ?? -1, dots[0]?.y ?? -1, dots[1]?.x ?? -1, dots[1]?.y ?? -1)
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

// A-Frame owns the WebGL context, XR frame loop and both eye cameras. Put
// the instrument textures into that same scene, above the simulated clouds.
// The directional layer ignores eye translation (w=0). The menu, at 2 m,
// includes stereo separation and remains anchored to its opening pose.
function createSceneRenderer(scene, THREE, vr) {
  const { object3D: world, camera, renderer } = scene
  const { xr } = renderer
  const wasEnabled = xr.enabled, autoUpdate = xr.cameraAutoUpdate
  const before = world.onBeforeRender
  const background = world.background, alpha = renderer.getClearAlpha()
  const { near, far, fov, zoom } = camera
  const position = camera.position.clone(), orientation = camera.quaternion.clone()
  const scale = camera.scale.clone()
  const geometry = new THREE.PlaneGeometry(2, 2)
  const meshes = []
  function surface(size, order) {
    const ctx = canvas2D(size)
    const texture = new THREE.CanvasTexture(ctx.canvas)
    texture.generateMipmaps = false
    texture.minFilter = texture.magFilter = THREE.LinearFilter
    texture.premultiplyAlpha = true
    texture.flipY = false
    const uniforms = {
      source: { value: new THREE.Matrix4() },
      plane: { value: new THREE.Vector2() },
      pixels: { value: texture },
      pointers: { value: new THREE.Vector4(-1,-1,-1,-1) }
    }
    const material = new THREE.ShaderMaterial({
      uniforms, transparent: true, premultipliedAlpha: true,
      toneMapped: false, depthTest: false, depthWrite: false,
      vertexShader: `
        uniform mat4 source;
        uniform vec2 plane;
        varying vec2 screenUV;
        void main() {
          screenUV = vec2(uv.x, 1. - uv.y);
          vec4 point = source * vec4(position.xy * plane.x, -1., plane.y);
          gl_Position = projectionMatrix * viewMatrix * point;
          gl_Position.z = 0.;
        }`,
      fragmentShader: `
        uniform sampler2D pixels;
        uniform vec4 pointers;
        varying vec2 screenUV;
        void main() {
          vec4 c = texture2D(pixels, screenUV);
          if (pointers.x >= 0.) {
            float d = min(distance(screenUV, pointers.xy), distance(screenUV, pointers.zw));
            if (d < .014) c = d < .009 ? vec4(1.) : vec4(.02,.12,.1,1.);
          }
          gl_FragColor = c;
        }`
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = size === 1024 ? 'XRWX weather' : 'XRWX instruments'
    mesh.frustumCulled = false
    mesh.renderOrder = order
    mesh.visible = false
    meshes.push(mesh)
    world.add(mesh)
    return {
      ctx,
      upload() { texture.needsUpdate = true },
      project(matrix, half, distanceW, _vr, dots = []) {
        uniforms.source.value.fromArray(matrix)
        uniforms.plane.value.set(half, distanceW)
        uniforms.pointers.value.set(dots[0]?.x ?? -1, dots[0]?.y ?? -1, dots[1]?.x ?? -1, dots[1]?.y ?? -1)
        mesh.visible = true
      }
    }
  }
  function dispose() {
    world.onBeforeRender = before
    for (const mesh of meshes) {
      world.remove(mesh)
      mesh.material.uniforms.pixels.value.dispose()
      mesh.material.dispose()
    }
    geometry.dispose()
    world.background = background
    renderer.setClearAlpha(alpha)
    xr.enabled = wasEnabled
    xr.cameraAutoUpdate = autoUpdate
    camera.position.copy(position)
    camera.quaternion.copy(orientation)
    camera.scale.copy(scale)
    Object.assign(camera, { near, far, fov, zoom })
    camera.updateMatrixWorld(true)
    camera.updateProjectionMatrix()
  }
  try {
    const sky = surface(1024, 10000), hud = surface(768, 10001)
    xr.enabled = true
    xr.cameraAutoUpdate = true
    xr.setReferenceSpaceType('local')
    if (!vr) {
      world.background = null
      renderer.setClearAlpha(0)
    }
    camera.near = .05
    camera.far = 150000
    camera.updateProjectionMatrix()
    function onFrame(callback) {
      // One update per viewer frame before Three collects draw calls, never
      // an extra XR requestAnimationFrame loop competing with A-Frame.
      world.onBeforeRender = function (...args) {
        before?.apply(this, args)
        const frame = xr.getFrame()
        if (frame) callback(frame.predictedDisplayTime ?? performance.now(), frame)
      }
    }
    function hide() { for (const mesh of meshes) mesh.visible = false }
    return { sky, hud, onFrame, hide, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}

export async function startXR({ mode, scene, onPose, draw, getState, onToggle, guideImage, onEnd, onError }) {
  const THREE = globalThis.AFRAME?.THREE
  const useScene = !!(THREE && scene?.renderer?.xr?.setSession && scene.camera && scene.object3D)
  if (!navigator.xr || (!useScene && !globalThis.XRWebGLLayer)) throw new Error('WebXR is unavailable here')
  // Request directly from the initiating gesture, before any other awaits.
  // Standard input rays support controller triggers and transient visionOS
  // pinches without recording a hand skeleton or requesting camera access.
  const session = await navigator.xr.requestSession(mode)
  const canvas = useScene ? scene.renderer.domElement : document.createElement('canvas')
  let running = false, ended = false, space, renderer, gl, layer
  let north = null, lastPose, skyMatrix, lastDraw = -Infinity
  let viewerMatrix, menu = null, sizes, skyHalf
  const starts = new Map(), images = new Map()
  function picture(entry) {
    if (!guideImage || !entry?.code || !globalThis.Image) return null
    if (!images.has(entry.code)) {
      const image = new Image()
      images.set(entry.code, image)
      image.src = guideImage(entry.code, 'day')
    }
    const image = images.get(entry.code)
    return image.complete && image.naturalWidth ? image : null
  }
  function point(frame, source) {
    if (!menu) return null
    let ray
    try {
      if (source?.targetRaySpace) ray = frame?.getPose(source.targetRaySpace, space)?.transform.matrix
    } catch { /* A transient source may disappear before select is delivered. */ }
    if (!ray && (!source || source.targetRayMode === 'gaze')) ray = viewerMatrix
    return menuPoint(menu.anchor, menu.half, ray)
  }
  function down(e) {
    // Safari initially supplies the look target, then moves the ray with
    // the hand. Remember only the button pressed, never a gaze trajectory.
    if (!menu || e.inputSource?.targetRayMode !== 'transient-pointer') return
    starts.set(e.inputSource, { menu, page: menu.page, id: menuHit(point(e.frame,e.inputSource), menu.page >= 0) })
  }
  function up(e) { starts.delete(e.inputSource) }
  function select(e) {
    if (ended || !lastPose || !viewerMatrix) return
    if (north === null) {
      if (Math.abs(lastPose.pitch) <= 45) {
        north = lastPose.heading
        lastDraw = -Infinity
      }
      return
    }
    if (!menu) {
      menu = { anchor: new Float32Array(viewerMatrix), half: sizes.hud, page: -1 }
      return
    }
    const start = starts.get(e.inputSource)
    starts.delete(e.inputSource)
    if (start && (start.menu !== menu || start.page !== menu.page)) return
    const id = start ? start.id : menuHit(point(e.frame,e.inputSource), menu.page >= 0)
    if (id==='sim' && !useScene) return
    const count = getState().guide?.length || 0
    if (!id || id === 'close') menu = null
    else if (id === 'calibrate') reset()
    else if (id === 'end') end()
    else if (id === 'menu') menu.page = -1
    else if (id === 'guide') menu.page = count ? 0 : -1
    else if ((id === 'prev' || id === 'next') && count) menu.page = (menu.page + count + (id==='next' ? 1 : -1)) % count
    else {
      onToggle?.(id)
      lastDraw = -Infinity
    }
  }
  function reset() {
    north = lastPose = skyMatrix = menu = viewerMatrix = null
    starts.clear()
    lastDraw = -Infinity
  }
  function finish() {
    if (ended) return
    ended = true
    session.removeEventListener('selectstart', down)
    session.removeEventListener('select', select)
    session.removeEventListener('selectend', up)
    starts.clear()
    images.clear()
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
  // Give Three's session-end listeners the first chance to restore its
  // framebuffer size and ordinary animation loop.
  session.addEventListener('end', useScene ? () => queueMicrotask(finish) : finish, { once: true })
  try {
    const vr = mode === 'immersive-vr' || session.environmentBlendMode === 'opaque'
    if (useScene) {
      renderer = createSceneRenderer(scene, THREE, vr)
      const xr = scene.renderer.xr
      await xr.setSession(session)
      space = xr.getReferenceSpace()
      if (!space) throw new Error('The headset did not provide a local reference space')
    } else {
      // Retain a plain WebXR view if the A-Frame runtime could not load.
      const options = { alpha: true, antialias: false, depth: false, xrCompatible: true }
      gl = canvas.getContext('webgl2', options) || canvas.getContext('webgl', options)
      if (!gl) throw new Error('WebGL unavailable for this headset')
      await gl.makeXRCompatible?.()
      space = await session.requestReferenceSpace('local')
      layer = new XRWebGLLayer(session, gl, options)
      session.updateRenderState({ baseLayer: layer })
      renderer = createRenderer(gl)
      if (vr) gl.clearColor(.05, .15, .23, 1)
      else gl.clearColor(0, 0, 0, 0)
    }
    if (ended) throw new Error('Session closed before setup completed')
    const { sky, hud } = renderer
    session.addEventListener('selectstart', down)
    session.addEventListener('select', select)
    session.addEventListener('selectend', up)
    space.addEventListener('reset', reset)
    canvas.addEventListener('webglcontextlost', lost)

    function frame(time, xrFrame) {
      if (ended) return
      try {
        const viewer = xrFrame.getViewerPose(space)
        if (!useScene) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer)
          gl.clear(gl.COLOR_BUFFER_BIT)
        }
        if (viewer) {
          const matrix = viewer.transform.matrix
          viewerMatrix = matrix
          sizes = viewExtents(viewer.views)
          lastPose = xrPose(matrix)
          const pose = { ...lastPose, heading: wrap(lastPose.heading - (north ?? 0)), hfov: 2 * Math.atan(sizes.sky) * DEG }
          if (useScene) onPose?.(pose, north, matrix, time, vr)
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
            skyHalf = sizes.sky
            lastDraw = time
          }
          const state = getState()
          const dots = []
          if (menu) {
            let headRay = true
            for (const source of session.inputSources || []) {
              if (source.targetRayMode !== 'tracked-pointer') continue
              headRay = false
              const dot = point(xrFrame,source)
              if (dot) dots.push(dot)
            }
            if (headRay) dots.push(point(xrFrame))
            if (controlPanel(hud.ctx,menu,state,picture(state.guide?.[menu.page]),useScene)) hud.upload()
          } else if (instrument(hud.ctx, pose, north, state, vr)) hud.upload()
          function project() {
            sky.project(north === null ? matrix : skyMatrix, skyHalf, 0, vr)
            hud.project(menu?.anchor || matrix, menu?.half || sizes.hud, 1/MENU_DEPTH, false, dots)
          }
          if (useScene) project()
          else for (const view of viewer.views) {
            renderer.setView(layer, view)
            project()
          }
        } else {
          renderer.hide?.()
          lastPose = null
        }
        if (!useScene) session.requestAnimationFrame(frame)
      } catch (error) { fail(error) }
    }
    if (useScene) renderer.onFrame(frame)
    else session.requestAnimationFrame(frame)
    running = true
    return { end }
  } catch (error) {
    await end()
    throw error
  }
}
