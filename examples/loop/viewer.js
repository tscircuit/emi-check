import * as T from "three"
import { FontLoader } from "three/examples/jsm/loaders/FontLoader.js"
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
import boldFace from "three/examples/fonts/helvetiker_bold.typeface.json"
import regularFace from "three/examples/fonts/helvetiker_regular.typeface.json"

const { geometry, comparison, portSamples, map, sweep, mesh } = LAB_DATA
const fonts = new FontLoader()
const BOLD = fonts.parse(boldFace),
  REG = fonts.parse(regularFace)
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

const renderer = new T.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(2, devicePixelRatio))
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFSoftShadowMap
renderer.autoClear = false
const canvas = renderer.domElement
canvas.tabIndex = 0
canvas.setAttribute("role", "application")
document.body.append(canvas)

const env = new T.PMREMGenerator(renderer).fromScene(
  new RoomEnvironment(),
  0.04,
).texture
const scene = new T.Scene()
scene.environment = env
scene.environmentIntensity = 0.45
scene.background = new T.Color(0x0a1119)
scene.fog = new T.Fog(0x0a1119, 280, 760)
const camera = new T.PerspectiveCamera(30, 1, 2, 2000)
camera.up.set(0, 0, 1)

scene.add(new T.HemisphereLight(0xcfe3ff, 0x2a2018, 0.4))
const key = new T.DirectionalLight(0xfff0dc, 2.7)
key.position.set(-70, -90, 210)
key.target.position.set(-10, 10, 0)
key.castShadow = true
key.shadow.mapSize.set(2048, 2048)
Object.assign(key.shadow.camera, {
  left: -140,
  right: 140,
  top: 140,
  bottom: -140,
  near: 10,
  far: 600,
})
key.shadow.bias = -0.0004
key.shadow.normalBias = 0.03
key.shadow.radius = 5
scene.add(key, key.target)
const rim = new T.DirectionalLight(0x8fc4ff, 1.3)
rim.position.set(60, 160, 70)
scene.add(rim)
const lamp = new T.SpotLight(0xffe2b8, 1300, 0, 0.45, 0.7, 1.6)
lamp.position.set(30, -40, 120)
lamp.target.position.set(0, 0, 0)
scene.add(lamp, lamp.target)

const C = {
  mint: 0x54efc7,
  gold: 0xffc15e,
  white: 0xeef5fb,
  blue: 0x8fb3d4,
  dim: 0x5f7a91,
  red: 0xff6b5a,
  ink: 0x07131c,
}
const std = (color, roughness = 0.5, metalness = 0, extra = {}) =>
  new T.MeshStandardMaterial({ color, roughness, metalness, ...extra })
const phys = (color, extra) => new T.MeshPhysicalMaterial({ color, ...extra })
const glow = (color, opacity = 1) =>
  new T.MeshBasicMaterial({
    color,
    toneMapped: false,
    transparent: opacity < 1,
    opacity,
  })
const M = {
  mask: phys(0x0b5544, {
    roughness: 0.42,
    clearcoat: 0.8,
    clearcoatRoughness: 0.22,
  }),
  maskCu: phys(0x2a8a63, {
    roughness: 0.34,
    clearcoat: 0.8,
    clearcoatRoughness: 0.2,
  }),
  fr4: std(0xbfae7c, 0.75),
  enig: std(0xf0c46a, 0.2, 1),
  tin: std(0xd9dde2, 0.26, 1),
  silk: std(0xf3f2ea, 0.6),
  body: std(0x141619, 0.5),
  anod: std(0x2a3039, 0.42, 0.6),
  blue: std(0x24425e, 0.36, 0.6),
  alu: std(0xc3cad2, 0.3, 1),
  steel: std(0xe3e8ee, 0.16, 1),
  brass: std(0xd7a85a, 0.26, 1),
  plastic: std(0x1c2026, 0.6),
  key: std(0x2e353f, 0.5),
  bumper: std(0x2b6b74, 0.75),
  cable: std(0x1e2c3e, 0.5),
  cable2: std(0x3a2f45, 0.5),
  glass: phys(0x040a0e, { roughness: 0.04, clearcoat: 1 }),
  plane: phys(0x9fdcff, {
    roughness: 0.1,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  }),
}

function add(parent, geo, material, x = 0, y = 0, z = 0, shadow = true) {
  const m = new T.Mesh(geo, material)
  m.position.set(x, y, z)
  m.castShadow = m.receiveShadow = shadow
  parent.add(m)
  return m
}
const rb = (w, h, d, r = 0.1, seg = 3) =>
  new RoundedBoxGeometry(
    w,
    h,
    d,
    seg,
    Math.min(r, Math.min(w, h, d) / 2 - 1e-4),
  )
const box = (p, x, y, z, w, h, d, mat, r = 0.1) =>
  add(p, rb(w, h, d, r), mat, x, y, z)
function cyl(p, x, y, z, r, len, mat, axis = "z", seg = 32, r2 = r) {
  const m = add(p, new T.CylinderGeometry(r2, r, len, seg), mat, x, y, z)
  if (axis === "z") m.rotation.x = Math.PI / 2
  if (axis === "x") m.rotation.z = -Math.PI / 2
  return m
}
function rod(p, a, b, r, mat, r2 = r, seg = 16) {
  const d = b.clone().sub(a)
  const m = add(p, new T.CylinderGeometry(r2, r, d.length(), seg), mat)
  m.position.copy(a).addScaledVector(d, 0.5)
  m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize())
  return m
}
function text(p, str, size, mat, o = {}) {
  const { x = 0, y = 0, z = 0, align = "left", font = REG, max = Infinity } = o
  const depth = o.depth ?? size * 0.16
  const bevel = o.bevel ?? depth > 0.05
  const g = new TextGeometry(String(str), {
    font,
    size,
    depth,
    curveSegments: 6,
    bevelEnabled: bevel,
    bevelThickness: size * 0.02,
    bevelSize: size * 0.012,
    bevelSegments: 2,
  })
  g.computeBoundingBox()
  const b = g.boundingBox
  const w = b.max.x - b.min.x
  g.translate(
    align === "left"
      ? -b.min.x
      : align === "right"
        ? -b.max.x
        : -(b.min.x + b.max.x) / 2,
    0,
    0,
  )
  const m = add(p, g, mat, x, y, z, false)
  if (w > max) m.scale.set(max / w, max / w, 1)
  m.userData.width = Math.min(w, max)
  return m
}
function prism(tri, len) {
  const g = new T.ExtrudeGeometry(
    new T.Shape(tri.map(([u, v]) => new T.Vector2(u, v))),
    {
      depth: len,
      bevelEnabled: false,
    },
  )
  return g.applyMatrix4(
    new T.Matrix4().set(0, 0, 1, -len / 2, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1),
  )
}
function canvasTexture(paint, repeat) {
  const c = document.createElement("canvas")
  c.width = c.height = 512
  const g = c.getContext("2d")
  paint(g)
  const t = new T.CanvasTexture(c)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.repeat.set(...repeat)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 8
  return t
}
function grain(g, base, amount) {
  g.fillStyle = base
  g.fillRect(0, 0, 512, 512)
  const img = g.getImageData(0, 0, 512, 512)
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * amount
    for (let k = 0; k < 3; k++) img.data[i + k] += n
  }
  g.putImageData(img, 0, 0)
}
const stops = [0x0f2563, 0x1e6fbf, 0x2fc4c9, 0x54efc7, 0xffd166, 0xff7a3d].map(
  (c) => new T.Color(c),
)
function cmap(t, out = new T.Color()) {
  t = clamp(t, 0, 1) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(t))
  return out.copy(stops[i]).lerp(stops[i + 1], t - i)
}

// Bench
const BENCH = -14
const wood = canvasTexture(
  (g) => {
    grain(g, "#4a382b", 10)
    for (let y = 0; y < 512; y += 2) {
      g.fillStyle = `rgba(${20 + Math.random() * 30},${12 + Math.random() * 15},6,${0.08 + Math.random() * 0.12})`
      g.fillRect(0, y, 512, 1 + Math.random() * 2)
    }
  },
  [3, 2],
)
box(
  scene,
  0,
  30,
  BENCH - 17,
  1100,
  700,
  30,
  std(0xffffff, 0.7, 0, { map: wood }),
  2,
)
const esd = canvasTexture(
  (g) => {
    grain(g, "#3f5468", 16)
    g.strokeStyle = "rgba(220,235,255,0.06)"
    g.lineWidth = 2
    for (let i = 0; i <= 512; i += 128) {
      g.beginPath()
      g.moveTo(i, 0)
      g.lineTo(i, 512)
      g.moveTo(0, i)
      g.lineTo(512, i)
      g.stroke()
    }
  },
  [5, 3.5],
)
box(
  scene,
  -10,
  20,
  BENCH - 1,
  360,
  250,
  2,
  std(0xffffff, 0.92, 0, { map: esd }),
  1,
)
cyl(scene, 162, 138, BENCH + 0.6, 3, 1.2, M.steel)

// Board, from the circuit export
const board = geometry.find((e) => e.type === "pcb_board")
const { width: bw, height: bh, thickness: bt } = board
const pads = geometry.filter((e) => e.type === "pcb_smtpad")
const pcb = new T.Group()
scene.add(pcb)
box(pcb, 0, 0, -bt / 2, bw, bh, bt - 0.08, M.fr4, 0.15)
box(pcb, 0, 0, -0.03, bw, bh, 0.06, M.mask, 0.03)
box(pcb, 0, 0, -bt + 0.03, bw, bh, 0.06, M.mask, 0.03)
for (const t of geometry.filter((e) => e.type === "pcb_trace"))
  for (let i = 1; i < t.route.length; i++) {
    const a = t.route[i - 1],
      b = t.route[i]
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    box(
      pcb,
      (a.x + b.x) / 2,
      (a.y + b.y) / 2,
      0.02,
      len + a.width,
      a.width,
      0.05,
      M.maskCu,
      a.width / 2,
    ).rotation.z = Math.atan2(b.y - a.y, b.x - a.x)
  }
for (const p of pads)
  if (p.shape === "circle") cyl(pcb, p.x, p.y, 0.035, p.radius, 0.07, M.enig)
  else box(pcb, p.x, p.y, 0.035, p.width, p.height, 0.07, M.enig, 0.05)
const parts = Object.values(
  pads.reduce((o, p) => ((o[p.pcb_component_id] ||= []).push(p), o), {}),
).sort((a, b) => a[0].x - b[0].x)
const center = (ps) => ps.reduce((s, p) => s + p.x, 0) / ps.length
const left = center(parts[0]),
  right = center(parts[parts.length - 1])
const feed = [...parts[0]].sort((a, b) => a.y - b.y)
const silk = (str, x, y, size, font = BOLD) =>
  text(pcb, str, size, M.silk, {
    x,
    y,
    z: 0.0,
    align: "center",
    font,
    depth: 0.03,
  })
silk("R1", left, 3.1, 0.9)
silk("R2", right, 3.1, 0.9)
silk("SIG", left - 3.4, feed[0].y - 0.27, 0.55, REG)
silk("RTN", left - 3.4, feed[1].y - 0.27, 0.55, REG)
silk("LOOP  /  01", 0, 6.2, 1.1)
silk(`${Math.round(right - left)} mm`, 0, -6.2, 0.9, REG)
for (const x of [left, right])
  for (const s of [-1, 1])
    box(pcb, x + s * 1.14, 0, 0.02, 0.12, 1.6, 0.04, M.silk, 0.02)
for (const s of [-1, 1]) {
  box(pcb, s * 7.4, -5.9, 0.02, 9.6, 0.1, 0.04, M.silk, 0.02)
  box(pcb, (s * (right - left)) / 2, -5.9, 0.02, 0.1, 1, 0.04, M.silk, 0.02)
}

// Board holder
box(scene, 0, 0, BENCH + 2, 82, 52, 4, M.anod, 0.8)
for (const s of [-1, 1]) {
  for (const x of [-22, 22])
    box(scene, x, s * 10.6, -7.25, 4, 3, 5.5, M.alu, 0.3)
  box(scene, 0, s * 10.4, -3.05, 52, 3.2, 2.9, M.blue, 0.3)
  box(scene, 0, s * 10.525, -0.79, 52, 2.95, 1.62, M.blue, 0.1)
  box(scene, 0, s * 10.3, 0.61, 52, 3.4, 1.18, M.blue, 0.25)
  for (const x of [-17, 17]) {
    cyl(scene, x, s * 12.9, -1, 1.5, 1.8, M.alu, "y", 28)
    cyl(scene, x, s * 13.9, -1, 0.5, 0.4, M.steel, "y", 6)
  }
}

// R2, the 50 ohm 1206 load
const load = new T.Group()
pcb.add(load)
load.position.x = right
box(load, 0, 0, 0.35, 1.6, 2.4, 0.55, M.body, 0.06)
for (const s of [-1, 1]) {
  box(load, 0, s * 1.375, 0.35, 1.62, 0.46, 0.58, M.tin, 0.1)
  add(
    load,
    prism(
      s > 0
        ? [
            [1.6, 0.07],
            [2.0, 0.07],
            [1.6, 0.42],
          ]
        : [
            [-1.6, 0.07],
            [-1.6, 0.42],
            [-2.0, 0.07],
          ],
      1.5,
    ),
    M.tin,
  )
}
text(load, "500", 0.62, M.silk, {
  x: 0.22,
  z: 0.62,
  align: "center",
  font: BOLD,
  depth: 0.01,
}).rotation.z = Math.PI / 2

// Probe positioner
const PX = -56
box(scene, PX, 0, BENCH + 5, 22, 26, 10, M.anod, 0.9)
cyl(scene, PX, -13.6, BENCH + 6, 2.3, 1.8, M.alu, "y")
box(scene, PX, 0, -1.5, 18, 18, 5, M.alu, 0.5)
box(scene, PX, 0, 8, 10, 12, 16, M.anod, 0.5)
for (const [x, y, z, axis] of [
  [PX - 11, 0, -1.5, "x"],
  [PX, -11, -1.5, "y"],
  [PX, 0, 17.5, "z"],
]) {
  const d = axis === "x" ? V(-1, 0, 0) : axis === "y" ? V(0, -1, 0) : V(0, 0, 1)
  const at = (k) => V(x, y, z).addScaledVector(d, k)
  rod(scene, at(0), at(4), 1.3, M.steel)
  rod(scene, at(4), at(9), 2.2, M.steel, 2.2, 40)
  for (let i = 0; i < 4; i++)
    rod(scene, at(4.6 + i * 1.1), at(5.1 + i * 1.1), 2.35, M.alu, 2.35, 40)
  rod(scene, at(9), at(11), 1.2, M.steel)
}
const probe = new T.Group()
scene.add(probe)
box(probe, PX + 6.5, 0, 9, 3, 10, 9, M.alu, 0.4)
box(probe, -35, 0, 11, 26, 4, 3, M.alu, 0.4)
box(probe, -20.5, 0, 10, 4.2, 6.6, 5, M.anod, 0.5)
box(probe, -18.6, 0, 9.8, 0.6, 6.8, 4.2, M.brass, 0.1)
cyl(probe, -20.5, 0, 13.1, 1.4, 1.2, M.brass, "z", 6)
cyl(probe, -20.5, 0, 14.8, 0.95, 2.2, M.brass)
rod(probe, V(-19.8, 0, 7.7), V(-15.6, 0, 3.3), 1.1, M.body, 0.8)
for (const p of feed) {
  const s = Math.sign(p.y)
  rod(
    probe,
    V(-15.8, s * 1.1, 3.5),
    V(p.x, p.y, 0.07),
    0.14,
    M.steel,
    0.025,
    10,
  )
}

// Handheld VNA with a Smith chart from the solved sweep
const vna = new T.Group()
vna.position.set(-70, 52, BENCH)
vna.rotation.z = 0.5
scene.add(vna)
const tilt = new T.Group()
tilt.rotation.x = -0.3
vna.add(tilt)
box(tilt, 0, 7, 26, 80, 14, 52, M.plastic, 3)
for (const x of [-38, 38])
  for (const z of [3, 49]) box(tilt, x, 7, z, 7, 15.6, 7, M.bumper, 2.4)
box(tilt, 0, 0.1, 26, 72, 0.6, 46, M.anod, 0.3)
box(tilt, -11, -0.35, 26, 50, 0.4, 36, M.glass, 0.4)
for (let c = 0; c < 3; c++)
  for (let r = 0; r < 4; r++)
    box(tilt, 21 + c * 6.4, -0.7, 41 - r * 5.6, 5, 1.6, 4, M.key, 0.8)
cyl(tilt, 27.4, -1.4, 12, 4.4, 2.6, M.alu, "y", 48)
cyl(tilt, 27.4, -2.9, 12, 3.2, 0.8, M.steel, "y", 48)
add(tilt, new T.SphereGeometry(0.55, 16, 12), glow(C.mint), -33, -0.5, 46.8)
const ports = [-22, -4].map((x) => {
  cyl(tilt, x, 7, 52.6, 2.1, 1.4, M.brass, "z", 6)
  cyl(tilt, x, 7, 55, 1.45, 4, M.brass)
  const end = new T.Object3D()
  end.position.set(x, 7, 57)
  tilt.add(end)
  return end
})
function vText(str, x, z, size, color = C.blue, align = "center") {
  const m = text(tilt, str, size, std(color, 0.5), {
    x,
    y: -0.3,
    z,
    align,
    font: BOLD,
    depth: 0.12,
  })
  m.rotation.x = Math.PI / 2
}
vText("PORT 1", -22, 46.6, 1.5)
vText("PORT 2", -4, 46.6, 1.5)
vText("VECTOR NETWORK ANALYZER", -35, 4.2, 1.35, C.dim, "left")
const screen = new T.Group()
screen.position.set(-11, -0.6, 26)
screen.rotation.x = Math.PI / 2
tilt.add(screen)
add(screen, new T.PlaneGeometry(48, 34), glow(0x051a20), 0, 0, 0, false)
const SR = 12.4,
  SX = -10.5,
  SY = -1.6
const smith = (g) => V(SX + SR * g[0], SY + SR * g[1], 0.05)
const gammaN = (r, x) => {
  const d = (r + 1) ** 2 + x * x
  return [(r * r - 1 + x * x) / d, (2 * x) / d]
}
const gammaZ = ({ re, im }) => gammaN(re / 50, im / 50)
function line(p, pts, color, opacity = 1) {
  const l = new T.Line(
    new T.BufferGeometry().setFromPoints(pts),
    new T.LineBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      toneMapped: false,
    }),
  )
  p.add(l)
  return l
}
const arc = (f) => Array.from({ length: 121 }, (_, i) => smith(f(i / 120)))
for (const r of [0, 0.2, 0.5, 1, 2, 5])
  line(
    screen,
    arc((t) => gammaN(r, Math.tan((t - 0.5) * Math.PI * 0.995))),
    r ? 0x1d6a68 : 0x3aa597,
    r ? 0.9 : 1,
  )
for (const x of [0.2, 0.5, 1, 2, 5])
  for (const s of [-1, 1])
    line(
      screen,
      arc((t) => gammaN(Math.tan(t * Math.PI * 0.497), s * x)),
      0x1d6a68,
      0.9,
    )
line(screen, [smith([-1, 0]), smith([1, 0])], 0x1d6a68)
line(
  screen,
  sweep.map(([, re, im]) => smith([re, im]).setZ(0.08)),
  C.mint,
)
const sText = (p, str, size, color, x, y, align = "left", font = REG) =>
  text(p, str, size, glow(color), {
    x,
    y,
    z: 0.06,
    align,
    font,
    depth: 0.02,
    bevel: false,
  })
sText(screen, "S11   SMITH", 1.3, C.mint, -22.5, 14.2, "left", BOLD)
sText(
  screen,
  `openEMS ${comparison.meshesMm[1]} mm  /  to ${(sweep.at(-1)[0] / 1e9).toFixed(1)} GHz`,
  1.05,
  0x4f8f8c,
  22.5,
  14.2,
  "right",
)
const screenLive = new T.Group()
screen.add(screenLive)
const screenGlow = new T.PointLight(C.mint, 60, 70, 2)
screenGlow.position.set(-60, 30, 12)
scene.add(screenGlow)

// Cables
const cables = [
  new T.Mesh(new T.BufferGeometry(), M.cable),
  new T.Mesh(new T.BufferGeometry(), M.cable2),
]
for (const c of cables) {
  c.castShadow = c.receiveShadow = true
  scene.add(c)
}
function portFrame(end) {
  vna.updateMatrixWorld(true)
  return [
    end.getWorldPosition(V()),
    V(0, 0, 1).applyQuaternion(end.getWorldQuaternion(new T.Quaternion())),
  ]
}
function cable(mesh, pts) {
  mesh.geometry?.dispose()
  mesh.geometry = new T.TubeGeometry(
    new T.CatmullRomCurve3(pts, false, "catmullrom", 0.5),
    160,
    1.15,
    14,
  )
}
const behind = V(-Math.sin(vna.rotation.z), Math.cos(vna.rotation.z), 0)
function cableToProbe() {
  const [p, d] = portFrame(ports[0])
  const h = V(-20.5, 0, 16 + probe.position.z)
  const lift = p.clone().addScaledVector(d, 7)
  cable(cables[0], [
    p,
    lift,
    lift
      .clone()
      .addScaledVector(behind, 9)
      .setZ(lift.z - 2),
    V(-74, 80, -6),
    V(-20, 76, BENCH + 1.3),
    V(-48, 20, BENCH + 1.3),
    V(-30, 9, -3),
    h.clone().add(V(-4, 0, 9)),
    h.clone().add(V(0, 0, 3)),
    h,
  ])
}
const SCAN_Y = 36
{
  const [p, d] = portFrame(ports[1])
  const lift = p.clone().addScaledVector(d, 7)
  cable(cables[1], [
    p,
    lift,
    lift
      .clone()
      .addScaledVector(behind, 9)
      .setZ(lift.z - 2),
    V(-62, 82, -6),
    V(-30, 72, BENCH + 1.3),
    V(-34, 52, BENCH + 1.3),
    V(-34, 45, 8),
    V(-34, SCAN_Y + 3.4, 18),
  ])
}

// Cantilever XY scanner carrying a shielded magnetic loop
for (const x of [-34, 52]) box(scene, x, SCAN_Y, 6, 5, 5, 40, M.anod, 0.6)
box(scene, 9, SCAN_Y, 27.5, 92, 5, 5, M.alu, 0.6)
box(scene, 9, SCAN_Y - 2.6, 27.5, 88, 0.4, 1.6, M.steel, 0.1)
cyl(scene, -34, SCAN_Y + 2.9, 18, 1.4, 1.2, M.brass, "y", 6)
const bridge = new T.Group()
scene.add(bridge)
box(bridge, 0, SCAN_Y, 31, 10, 9, 4, M.alu, 0.6)
box(bridge, 0, SCAN_Y - 24, 32, 5, 52, 4.5, M.blue, 0.6)
box(bridge, 0, SCAN_Y + 6, 34, 8, 8, 8, M.plastic, 1)
const carriage = new T.Group()
bridge.add(carriage)
box(carriage, 0, 0, 26, 8, 8, 7, M.alu, 0.6)
rod(carriage, V(0, 0, 22.6), V(0, 0, 7), 0.9, M.steel)
rod(carriage, V(0, 0, 7.5), V(0, 0, 2.2), 0.42, M.brass)
add(
  carriage,
  new T.TorusGeometry(1.15, 0.26, 14, 48, Math.PI * 2 - 0.5),
  M.plastic,
  0,
  0,
  2,
).rotation.z = -Math.PI / 2 + 0.25
add(carriage, new T.TorusGeometry(1.15, 0.12, 10, 48), M.brass, 0, 0, 2)
const PARK = [46, 0]

// Measurement plane at the sampled height, field columns and raster samples
const H = comparison.heightMm
const plane = box(scene, 0, 0, H, bw, bh, 0.05, M.plane, 0.02)
plane.castShadow = false
const N = map[0].length
const column = new T.InstancedMesh(
  rb(0.84, 0.84, 1, 0.14, 2),
  std(0xffffff, 0.32, 0.05),
  N,
)
const dots = new T.InstancedMesh(
  new T.CylinderGeometry(0.44, 0.44, 0.12, 20).rotateX(Math.PI / 2),
  std(0xffffff, 0.3),
  N,
)
for (const m of [column, dots]) {
  m.castShadow = true
  m.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(m)
}
const heights = new Float32Array(N)
const path = map[0]
  .map((p, i) => i)
  .filter((i) => !(map[0][i][0] <= left + 2 && Math.abs(map[0][i][1]) <= 3))
  .sort((a, b) => {
    const [ax, ay] = map[0][a],
      [bx, by] = map[0][b]
    return ay - by || (ay % 2 ? bx - ax : ax - bx)
  })
const peaks = map.map((m) => Math.max(...m.map((p) => p[2])))
const level = (i, k) => map[k][i][2] / peaks[k]

// openEMS mesh lines over each half of the board
const meshGroup = new T.Group()
scene.add(meshGroup)
mesh.forEach((m, k) => {
  const [x0, x1] = k ? [0, bw / 2] : [-bw / 2, 0]
  const pts = []
  for (const x of m.x)
    if (x >= x0 && x <= x1) pts.push(V(x, -bh / 2, 0.08), V(x, bh / 2, 0.08))
  for (const y of m.y) pts.push(V(x0, y, 0.08), V(x1, y, 0.08))
  const color = k ? C.mint : C.blue
  meshGroup.add(
    new T.LineSegments(
      new T.BufferGeometry().setFromPoints(pts),
      new T.LineBasicMaterial({ color, transparent: true, toneMapped: false }),
    ),
  )
  text(meshGroup, `${comparison.meshesMm[k]} mm  MESH`, 1.2, glow(color), {
    x: (x0 + x1) / 2,
    y: -11.1,
    z: 1.22,
    align: "center",
    font: BOLD,
    depth: 0.04,
    bevel: false,
  })
})
box(meshGroup, 0, 0, 0.1, 0.16, bh, 0.1, glow(C.white), 0.05)
const planeLabel = text(scene, `z = ${H} mm above copper`, 1.1, glow(C.blue), {
  y: -11.1,
  z: 1.22,
  align: "center",
  font: BOLD,
  depth: 0.04,
  bevel: false,
})

// Walkthrough
const steps = [
  {
    title: "The loop coupon",
    a: `Two ${geometry.find((e) => e.type === "pcb_trace").route[0].width} mm top traces carry the signal and its return.`,
    b: `${bw} x ${bh} mm FR4, ${bt} mm thick, no ground plane`,
    view: [V(0, 1, -2), -0.42, 0.62, 118],
  },
  {
    title: "Fit the load",
    a: "Solder a 50 ohm 1206 resistor at R2.",
    b: "Leave both R1 pads empty for the probe.",
    view: [V(right - 1, 0, 0), 0.62, 0.7, 44],
  },
  {
    title: "Connect the analyzer",
    a: "Calibrate a 50 ohm VNA at the probe tips.",
    b: "Land on R1: signal on pin 1, return on pin 2.",
    view: [V(-38, 22, 6), -0.46, 0.52, 245],
  },
  {
    title: "Check the mesh",
    a: `Compare the ${comparison.meshesMm.join(" mm and ")} mm openEMS meshes.`,
    view: [V(0, -0.5, 0), 0.0, 1.18, 84],
  },
  {
    title: "Map the magnetic field",
    a: `Simulated normal H, ${H} mm above top copper.`,
    b: "Each frequency is normalized to its own peak.",
    view: [V(0, 0, 2), -0.32, 0.64, 92],
  },
  {
    title: "Scan the board",
    a: `Keep the loop parallel to the board at ${H} mm.`,
    b: "1 mm raster at fixed power per tone. Feed area skipped.",
    view: [V(6, 4, 4), 0.32, 0.78, 125],
  },
  {
    title: "Compare impedance",
    view: [V(-58, 36, 16), 0.5, 0.62, 165],
  },
]
let step = 0,
  index = 1,
  measurement = null,
  problem = null
const pose = (i) => ({
  target: steps[i].view[0].clone(),
  az: steps[i].view[1],
  el: steps[i].view[2],
  dist: steps[i].view[3],
})
const linked = clamp(
  Math.floor(Number(location.hash.slice(1))) - 1 || 0,
  0,
  steps.length - 1,
)
const goal = pose(linked)
const cur =
  reduced || location.hash || location.protocol !== "file:"
    ? pose(linked)
    : { target: V(-30, 20, 0), az: -1.5, el: 0.95, dist: 520 }
const anim = {
  load: linked ? 0 : 14,
  probe: linked > 1 ? 0 : 7,
  field: 0,
  mesh: 0,
  plane: 0,
  scan: -18,
  shown: 0,
  bx: PARK[0],
  by: PARK[1],
}

const ohms = (re, im) =>
  `${re.toFixed(2)} ${im < 0 ? "-" : "+"} j${Math.abs(im).toFixed(2)} ohm`
const pct = (x) => (x * 100).toFixed(3) + " %"
const sample = () => comparison.samples[index]
const model = () => portSamples.find((p) => p.frequencyHz === sample().portHz)
const mhz = (hz) => `${hz / 1e6} MHz`

function updateScreen() {
  screenLive.traverse(
    (o) => o !== screenLive && (o.geometry?.dispose(), o.material?.dispose()),
  )
  screenLive.clear()
  comparison.samples.forEach((s, k) => {
    const z = portSamples.find((p) => p.frequencyHz === s.portHz).impedanceOhm
    const at = smith(gammaZ(z)).setZ(0.12)
    add(
      screenLive,
      new T.CircleGeometry(k === index ? 0.75 : 0.5, 24),
      glow(k === index ? C.gold : 0xb7e9ff),
      at.x,
      at.y,
      at.z,
      false,
    )
    if (k === index)
      add(
        screenLive,
        new T.RingGeometry(1.2, 1.45, 32),
        glow(C.gold),
        at.x,
        at.y,
        at.z,
        false,
      )
    const m = measurement?.get(s.fieldHz)
    if (m) {
      const g = smith(gammaZ({ re: m[0], im: m[1] })).setZ(0.14)
      for (const r of [Math.PI / 4, -Math.PI / 4])
        add(
          screenLive,
          new T.PlaneGeometry(1.8, 0.3),
          glow(k === index ? C.red : 0xffb3a8),
          g.x,
          g.y,
          g.z,
          false,
        ).rotation.z = r
    }
  })
  const z = model().impedanceOhm
  const X = 4.6
  sText(screenLive, "MARKER", 1.05, 0x4f8f8c, X, 9.4)
  sText(screenLive, mhz(sample().fieldHz), 2.6, C.gold, X, 5.6, "left", BOLD)
  sText(screenLive, "MODEL  Z", 1.05, 0x4f8f8c, X, 2.2)
  sText(screenLive, ohms(z.re, z.im), 1.55, C.mint, X, -0.4, "left", BOLD)
  sText(
    screenLive,
    `|S11|  ${model().s11Magnitude.toFixed(3)}`,
    1.3,
    C.mint,
    X,
    -3.2,
  )
  const m = measurement?.get(sample().fieldHz)
  sText(screenLive, "VNA  Z", 1.05, 0x8f6b66, X, -6.6)
  sText(
    screenLive,
    m ? ohms(m[0], m[1]) : "no data loaded",
    1.55,
    m ? C.red : 0x55707a,
    X,
    -9.2,
    "left",
    BOLD,
  )
  if (m)
    sText(
      screenLive,
      `diff  ${Math.hypot(m[0] - z.re, m[1] - z.im).toFixed(2)} ohm`,
      1.3,
      C.gold,
      X,
      -12,
    )
}

function recolor() {
  const c = new T.Color()
  for (let i = 0; i < N; i++) {
    cmap(level(i, index), c)
    column.setColorAt(i, c)
    dots.setColorAt(i, c)
  }
  column.instanceColor.needsUpdate = dots.instanceColor.needsUpdate = true
}

// 3D heads-up display, rendered with its own orthographic camera
const hud = new T.Scene()
hud.environment = env
hud.environmentIntensity = 0.7
const hudCam = new T.OrthographicCamera(-50, 50, 50, -50, 0.1, 600)
hudCam.position.z = 300
hud.add(new T.AmbientLight(0xffffff, 0.55))
const hudKey = new T.DirectionalLight(0xffffff, 2.4)
hudKey.position.set(-40, 70, 90)
hud.add(hudKey)
const ui = new T.Group()
hud.add(ui)
const shade = new T.PlaneGeometry(1, 1, 1, 8)
const shadeAlpha = []
for (let i = 0; i < shade.attributes.position.count; i++) {
  const t = shade.attributes.position.getY(i) + 0.5
  shadeAlpha.push(0.03, 0.06, 0.09, 0.93 * t ** 0.64)
}
shade.setAttribute("color", new T.Float32BufferAttribute(shadeAlpha, 4))
const vignette = new T.Mesh(
  shade,
  new T.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
  }),
)
vignette.position.z = -50
let HW = 100,
  HH = 50
hud.add(vignette)
let buttons = [],
  fading = [],
  born = 0,
  progress = null
function hm(color, opacity = 1, kind = "text") {
  const m =
    kind === "panel"
      ? phys(color, {
          roughness: 0.3,
          metalness: 0.15,
          clearcoat: 1,
          transparent: true,
          opacity,
        })
      : std(color, kind === "key" ? 0.35 : 0.4, kind === "key" ? 0.25 : 0.15, {
          transparent: true,
          opacity,
        })
  m.userData.opacity = opacity
  return m
}
function button(p, x, y, w, label, action, kind) {
  const g = new T.Group()
  g.position.set(x, y, 1.4)
  p.add(g)
  const fill = {
    primary: C.mint,
    active: C.gold,
    normal: 0x24405a,
    off: 0x13212f,
  }[kind]
  const base = add(g, rb(w, 6.6, 1.8, 1.2), hm(fill, 1, "key"), 0, 0, 0, false)
  text(
    g,
    label,
    2.2,
    hm(
      kind === "primary" || kind === "active"
        ? C.ink
        : kind === "off"
          ? 0x48627a
          : C.white,
    ),
    {
      y: -0.83,
      z: 0.9,
      align: "center",
      font: BOLD,
      max: w - 2.6,
    },
  )
  if (kind !== "off") buttons.push({ g, base, action, lift: 0 })
}
function card(height, build) {
  const W = HW
  const s = Math.min(1, (W - 8) / 150)
  const g = new T.Group()
  ui.add(g)
  g.scale.setScalar(s)
  if (HH <= 50) g.position.set(W / 2 - 4 - 23 * s, 14, 0)
  else g.position.set(0, HH - 16 - height / 2, 0)
  add(g, rb(46, height, 1.4, 1.4), hm(0x0c1824, 0.84, "panel"), 0, 0, 0, false)
  box(g, 0, height / 2 - 0.2, 0.5, 42, 0.25, 0.4, hm(C.mint), 0.1)
  const c = new T.Group()
  c.position.set(-20.5, height / 2 - 4.4, 1)
  g.add(c)
  fading.push(c)
  build(c)
}
function cardHead(c, a, b) {
  text(c, a, 1.45, hm(C.mint), { font: BOLD, max: 41 })
  text(c, b, 1.15, hm(C.dim), { y: -2.6, max: 41 })
}
function colorbar(c, y) {
  const g = new T.BoxGeometry(41, 1.6, 0.8, 48, 1, 1)
  const pos = g.attributes.position
  const colors = []
  for (let i = 0; i < pos.count; i++)
    colors.push(...cmap(pos.getX(i) / 41 + 0.5).toArray())
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3))
  add(
    c,
    g,
    std(0xffffff, 0.35, 0.1, { vertexColors: true, transparent: true }),
    20.5,
    y,
    0.4,
    false,
  )
  for (const [t, s] of [
    [0, "0"],
    [0.5, "0.5"],
    [1, "1"],
  ])
    text(c, s, 1.1, hm(C.blue), { x: t * 41, y: y - 2.9, align: "center" })
}

let lastDrawn = false
function buildHud(fresh) {
  ui.traverse((o) => o !== ui && (o.geometry?.dispose(), o.material?.dispose()))
  ui.clear()
  buttons = []
  fading = []
  progress = null
  const W = HW
  const s = Math.min(1, (W - 8) / 150)
  const st = steps[step]
  const row = sample()
  // Header
  const head = new T.Group()
  head.scale.setScalar(Math.min(1, (W - 8) / 120))
  head.position.set(-W / 2 + 4, HH - 5.5, 0)
  ui.add(head)
  text(head, "EMI  LOOP LAB", 2.6, hm(C.mint), { y: -1, font: BOLD })
  text(head, "openEMS field study of a TSX coupon", 1.6, hm(C.dim), { y: -4.2 })
  for (let i = 0; i < 7; i++)
    box(
      head,
      i * 6.4 + 2.8,
      -7,
      0.3,
      5.8,
      0.55,
      0.6,
      hm(i <= step ? C.mint : 0x223a50),
      0.2,
    )
  const num = new T.Group()
  num.scale.copy(head.scale)
  num.position.set(W / 2 - 6, HH - 7, 0)
  ui.add(num)
  text(num, `0${step + 1}`, 5.4, hm(C.white), {
    x: -7.2,
    y: -4.6,
    align: "right",
    font: BOLD,
  })
  text(num, "/ 07", 2.1, hm(C.blue), { y: -4.6, align: "right", font: BOLD })
  text(num, "Drag to orbit   /   Scroll to zoom", 1.5, hm(C.dim), {
    y: -8.4,
    align: "right",
  })
  // Bottom panel
  const bp = new T.Group()
  bp.scale.setScalar(s)
  bp.position.set(0, -HH + 3.5 + 15.5 * s, 0)
  ui.add(bp)
  add(bp, rb(150, 31, 2, 1.8), hm(0x0b1722, 0.88, "panel"), 0, 0, 0, false)
  box(bp, 0, 15.3, 0.6, 144, 0.3, 0.5, hm(C.mint), 0.1)
  const content = new T.Group()
  bp.add(content)
  fading.push(content)
  text(content, `STEP 0${step + 1}`, 1.25, hm(C.mint), {
    x: -70,
    y: 11.2,
    z: 1,
    font: BOLD,
  })
  text(content, st.title, 3.9, hm(C.white), {
    x: -70,
    y: 5.6,
    z: 1,
    font: BOLD,
    max: 140,
  })
  let a = st.a,
    b = st.b
  if (step === 3)
    b = `Z ${pct(row.impedanceError)}    E ${pct(row.eError)}    H ${pct(row.hError)}    at ${mhz(row.fieldHz)}`
  if (step === 6) {
    const z = model().impedanceOhm
    a = `Model  ${ohms(z.re, z.im)}   at ${mhz(row.fieldHz)}`
    const m = measurement?.get(row.fieldHz)
    b = m
      ? `VNA  ${ohms(m[0], m[1])}    Difference  ${Math.hypot(m[0] - z.re, m[1] - z.im).toFixed(2)} ohm`
      : problem || "No measurements yet. Load a CSV: frequency_hz,re_ohm,im_ohm"
  }
  text(content, a, 2.65, hm(0xd5e3ef), { x: -70, y: 1, z: 1, max: 140 })
  text(content, b, 2.35, hm(step === 3 || step === 6 ? C.gold : C.blue), {
    x: -70,
    y: -3.4,
    z: 1,
    max: 140,
  })
  button(
    bp,
    -61,
    -9.6,
    22,
    "<  Previous",
    () => move(step - 1),
    step ? "normal" : "off",
  )
  button(
    bp,
    61,
    -9.6,
    22,
    step === 6 ? "Restart" : "Next  >",
    () => move((step + 1) % 7),
    "primary",
  )
  if (step >= 3)
    comparison.samples.forEach((smp, k) =>
      button(
        bp,
        -31 + k * 17,
        -9.6,
        15.5,
        mhz(smp.fieldHz),
        () => setFrequency(k),
        k === index ? "active" : "normal",
      ),
    )
  else
    text(
      content,
      "openEMS simulation   /   Illustrative instruments",
      1.65,
      hm(C.dim),
      {
        y: -10.3,
        z: 1,
        align: "center",
      },
    )
  if (step === 6) button(bp, 27, -9.6, 18, "Load CSV", importCSV, "normal")
  // Data cards
  if (step === 3)
    card(25, (c) => {
      cardHead(
        c,
        "MESH AGREEMENT",
        `${comparison.meshesMm.join(" vs ")} mm  /  ${mhz(row.fieldHz)}`,
      )
      ;[
        ["Z", row.impedanceError, comparison.tolerance.impedance],
        ["E", row.eError, comparison.tolerance.field],
        ["H", row.hError, comparison.tolerance.field],
      ].forEach(([n, e, tol], i) => {
        const y = -7 - i * 4.4
        text(c, n, 1.5, hm(C.white), { y, font: BOLD })
        box(c, 15.5, y + 0.6, 0.2, 24, 0.9, 0.4, hm(0x1b2f42), 0.3)
        const f = clamp(e / tol, 0.015, 1)
        box(
          c,
          3.5 + 12 * f,
          y + 0.6,
          0.45,
          24 * f,
          1.0,
          0.7,
          hm(e < tol ? C.mint : C.red),
          0.3,
        )
        text(c, pct(e), 1.15, hm(C.white), { x: 41, y: y + 1, align: "right" })
        text(c, `limit ${tol * 100} %`, 0.9, hm(C.dim), {
          x: 41,
          y: y - 1,
          align: "right",
        })
      })
      text(
        c,
        comparison.withinTolerance ? "WITHIN TOLERANCE" : "OUT OF TOLERANCE",
        1.3,
        hm(comparison.withinTolerance ? C.mint : C.red),
        { y: -19.2, font: BOLD },
      )
    })
  if (step === 4 || step === 5)
    card(step === 4 ? 15 : 20, (c) => {
      cardHead(
        c,
        step === 4 ? "NORMAL |H|  /  PEAK" : "RASTER SAMPLES",
        `${H} mm above copper  /  ${mhz(row.fieldHz)}`,
      )
      colorbar(c, -6.4)
      if (step === 5) {
        box(c, 20.5, -13.2, 0.2, 41, 0.7, 0.4, hm(0x1b2f42), 0.3)
        progress = box(c, 0, -13.2, 0.45, 1, 0.8, 0.7, hm(C.gold), 0.1)
        text(
          c,
          `${path.length} of ${N} points, simulated values`,
          1.0,
          hm(C.dim),
          { y: -15.8 },
        )
      }
    })
  if (fresh)
    born =
      performance.now() -
      (location.protocol !== "file:" && !lastDrawn ? 500 : 0)
  for (const g of fading) g.userData.y = g.position.y
  canvas.setAttribute(
    "aria-label",
    [st.title, a, b, "Use arrow keys for steps and F for frequency."]
      .filter(Boolean)
      .join(". "),
  )
}

function refresh(fresh = false) {
  buildHud(fresh)
  updateScreen()
  recolor()
  if (fresh) for (let i = 0; i < N; i++) heights[i] = level(i, index)
}
function setFrequency(k) {
  index = k
  anim.scan = -18
  anim.shown = 0
  refresh()
}
function move(i) {
  const next = clamp(i, 0, steps.length - 1)
  if (next === 5 && step !== 5) anim.scan = -18
  step = next
  Object.assign(goal, pose(step))
  refresh(true)
}

function importCSV() {
  const file = document.createElement("input")
  file.type = "file"
  file.accept = ".csv"
  file.onchange = async () => {
    const rows = (await file.files[0].text()).trim().split(/\r?\n/)
    const values = new Map()
    measurement = null
    problem = "Use the header frequency_hz,re_ohm,im_ohm"
    if (rows.shift()?.trim() === "frequency_hz,re_ohm,im_ohm") {
      for (const line of rows) {
        const parts = line.split(",")
        const [f, r, i] = parts.map(Number)
        if (
          parts.length !== 3 ||
          parts.some((s) => !s.trim() || !Number.isFinite(Number(s))) ||
          values.has(f) ||
          f <= 0
        )
          return refresh()
        values.set(f, [r, i])
      }
      problem = "Include 100, 500 and 1000 MHz in Hz"
      if (comparison.samples.every((s) => values.has(s.fieldHz))) {
        measurement = values
        problem = null
      }
    }
    refresh()
  }
  file.click()
}

// Input
const ray = new T.Raycaster()
const pointer = new T.Vector2(),
  tiltUi = new T.Vector2()
function hit(e) {
  const b = canvas.getBoundingClientRect()
  pointer.set(
    (2 * (e.clientX - b.left)) / b.width - 1,
    1 - (2 * (e.clientY - b.top)) / b.height,
  )
  ray.setFromCamera(pointer, hudCam)
  return buttons.find((k) => ray.intersectObject(k.base).length)
}
let drag = null,
  hover = null
canvas.onpointerdown = (e) => {
  canvas.focus()
  const k = hit(e)
  if (k) {
    k.lift = -1
    return k.action()
  }
  canvas.setPointerCapture(e.pointerId)
  drag = [e.clientX, e.clientY, goal.az, goal.el]
}
canvas.onpointermove = (e) => {
  hover = drag ? null : hit(e)
  canvas.style.cursor = drag ? "grabbing" : hover ? "pointer" : "grab"
  tiltUi.copy(pointer)
  if (!drag) return
  goal.az = drag[2] - (e.clientX - drag[0]) * 0.006
  goal.el = clamp(drag[3] + (e.clientY - drag[1]) * 0.005, 0.08, 1.45)
}
canvas.onlostpointercapture = () => (drag = null)
canvas.onwheel = (e) => {
  e.preventDefault()
  goal.dist = clamp(goal.dist * Math.exp(e.deltaY * 0.0012), 18, 520)
}
canvas.ondblclick = () => Object.assign(goal, pose(step))
window.onkeydown = (e) => {
  if (e.key === "ArrowRight") move(step + 1)
  if (e.key === "ArrowLeft") move(step - 1)
  if (e.key === "Home") move(0)
  if (e.key === "f" || e.key === "F")
    setFrequency((index + 1) % comparison.samples.length)
}

function resize() {
  const w = document.body.clientWidth
  const h =
    location.protocol === "file:"
      ? innerHeight
      : Math.round(Math.max(450, w * 0.82))
  canvas.style.height = h + "px"
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.setViewOffset(w, h, 0, h * 0.13, w, h)
  camera.updateProjectionMatrix()
  HW = Math.max((100 * w) / h, 154)
  HH = (HW * h) / w / 2
  Object.assign(hudCam, { left: -HW / 2, right: HW / 2, top: HH, bottom: -HH })
  vignette.scale.set(HW, 24, 1)
  vignette.position.y = HH - 11
  hudCam.updateProjectionMatrix()
  buildHud(false)
}
window.onresize = resize

// Frame loop
const mtx = new T.Matrix4(),
  q = new T.Quaternion(),
  pos = V(),
  scl = V()
let last = performance.now()
let cableAt = NaN
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  const k = (rate) => (reduced ? 1 : 1 - Math.exp(-dt * rate))
  // Camera
  const kc = k(drag ? 12 : 2.6)
  cur.target.lerp(goal.target, kc)
  for (const p of ["az", "el", "dist"]) cur[p] += (goal[p] - cur[p]) * kc
  const fit = Math.max(1, 1.5 / camera.aspect)
  const d = cur.dist * fit
  camera.position.set(
    cur.target.x + d * Math.sin(cur.az) * Math.cos(cur.el),
    cur.target.y - d * Math.cos(cur.az) * Math.cos(cur.el),
    cur.target.z + d * Math.sin(cur.el),
  )
  camera.lookAt(cur.target)
  scene.fog.near = d + 140
  scene.fog.far = d + 560
  // Load and probe
  anim.load += ((step >= 1 ? 0 : 14) - anim.load) * k(4.5)
  load.position.z = anim.load
  load.rotation.z = anim.load * 0.05
  load.visible = anim.load < 13.5
  anim.probe += ((step >= 2 ? 0 : 7) - anim.probe) * k(3.2)
  probe.position.z = anim.probe
  if (Math.abs(anim.probe - cableAt) > 0.01) {
    cableAt = anim.probe
    cableToProbe()
  }
  // Mesh, plane and field columns
  anim.mesh += ((step === 3 ? 1 : 0) - anim.mesh) * k(5)
  meshGroup.visible = anim.mesh > 0.01
  meshGroup.traverse(
    (o) =>
      o.material &&
      ((o.material.transparent = true),
      (o.material.opacity = anim.mesh * (o.isLineSegments ? 0.75 : 1))),
  )
  anim.plane += ((step === 4 || step === 5 ? 1 : 0) - anim.plane) * k(5)
  M.plane.opacity = anim.plane * 0.14
  plane.visible = planeLabel.visible = anim.plane > 0.01
  planeLabel.material.transparent = true
  planeLabel.material.opacity = anim.plane
  const fieldGoal = step === 4 ? 1 : 0
  anim.field += (fieldGoal - anim.field) * k(3.4)
  column.visible = anim.field > 0.005
  if (column.visible) {
    const kh = k(5)
    for (let i = 0; i < N; i++) {
      const [x, y] = map[0][i]
      heights[i] += (level(i, index) - heights[i]) * kh
      const z = (0.12 + 5.6 * heights[i]) * anim.field
      column.setMatrixAt(
        i,
        mtx.compose(
          pos.set(x, y, H + z / 2),
          q,
          scl.set(1, 1, Math.max(z, 1e-3)),
        ),
      )
    }
    column.instanceMatrix.needsUpdate = true
  }
  // Raster scan
  let bx = PARK[0],
    by = PARK[1]
  dots.visible = step === 5
  if (step === 5) {
    anim.scan = reduced ? path.length - 1 : anim.scan + dt * 26
    if (anim.scan > path.length + 50) {
      anim.scan = -18
      anim.shown = 0
    }
    const t = clamp(anim.scan, 0, path.length - 1)
    const i = Math.floor(t),
      j = Math.min(path.length - 1, i + 1)
    const [ax, ay] = map[0][path[i]],
      [cx, cy] = map[0][path[j]]
    bx = ax + (cx - ax) * (t - i)
    by = ay + (cy - ay) * (t - i)
    if (anim.scan < 0) {
      const u = (1 + anim.scan / 18) ** 2
      bx = PARK[0] + (bx - PARK[0]) * u
      by = PARK[1] + (by - PARK[1]) * u
    }
    const shown =
      anim.scan < 0 ? 0 : Math.min(path.length, Math.floor(anim.scan) + 1)
    for (let n = 0; n < N; n++) dots.setMatrixAt(n, mtx.makeScale(0, 0, 0))
    for (let n = 0; n < shown; n++) {
      const [x, y] = map[0][path[n]]
      const pop = Math.min(1, (anim.scan - n) / 3 + 0.35)
      dots.setMatrixAt(
        path[n],
        mtx.compose(pos.set(x, y, H), q, scl.set(pop, pop, 1)),
      )
    }
    dots.instanceMatrix.needsUpdate = true
    if (progress) {
      const f = Math.max(0.001, shown / path.length)
      progress.scale.x = 41 * f
      progress.position.x = 20.5 * f
    }
    anim.bx = bx
    anim.by = by
  } else {
    anim.bx += (bx - anim.bx) * k(2.5)
    anim.by += (by - anim.by) * k(2.5)
  }
  bridge.position.x = anim.bx
  carriage.position.y = anim.by
  // HUD
  const e = reduced ? 1 : Math.min(1, (now - born) / 480)
  const ease = 1 - (1 - e) ** 3
  for (const g of fading) {
    g.position.y = g.userData.y - (1 - ease) * 2.2
    g.traverse(
      (o) =>
        o.material &&
        (o.material.opacity = ease * (o.material.userData.opacity ?? 1)),
    )
  }
  for (const b of buttons) {
    b.lift += ((b === hover ? 1 : 0) - b.lift) * k(14)
    b.g.position.z = 1.4 + b.lift * 0.9
    b.g.scale.setScalar(1 + b.lift * 0.03)
  }
  ui.rotation.y += (tiltUi.x * 0.05 - ui.rotation.y) * k(4)
  ui.rotation.x += (-tiltUi.y * 0.035 - ui.rotation.x) * k(4)
  renderer.clear()
  renderer.render(scene, camera)
  renderer.clearDepth()
  renderer.render(hud, hudCam)
  lastDrawn = true
  requestAnimationFrame(frame)
}
resize()
move(linked)
if (location.hash) {
  anim.mesh = +(linked === 3)
  anim.field = +(linked === 4)
  anim.plane = +(linked === 4 || linked === 5)
  if (linked === 5) anim.scan = 240
}
requestAnimationFrame(frame)
