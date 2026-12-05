import { useGLTF } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import * as THREE from 'three'

const IDLE_SECONDS = 10
const MENU_KEYS = ['Tab']
const EMPTY_INPUT = {}

const CAM = {
  azimuth: Math.PI * 0.25,
  elevation: 0.62,
  minElevation: -0.25, // lowest the chase camera can go (looking up at the drone)
  maxElevation: 1.4,   // highest (almost straight down)
  distance: 24,
  minDistance: 6,      // lowered so the mouse wheel can get close, POV-like
  maxDistance: 60,
  wheelStep: 0.03,     // chase distance change per wheel unit
  povSwitchScroll: 150, // extra scroll (wheel units) at min distance to switch to POV
  zoomOut: 10,
  followEase: 6,
  lookHeight: 1,
  rotateSpeed: 1.5,
  groundY: 0,          // world Y of your floor. Change this to match your scene
  groundMargin: 1,     // keep the camera at least this far above the floor
}

// Drone point-of-view settings
const POV = {
  nudge: 0.15,     // push the camera slightly out of the lens (world units)
  maxPitch: 1.1,   // how far you can look up/down (radians)
  minFov: 60,
  maxFov: 110,
}

const DEFAULTS = {
  mode: 'chase', // 'chase' | 'pov'
  distance: CAM.distance,
  povFov: 80,
  speedZoom: true,
  lookSens: 50,
}

function dampAngle(current, target, lambda, dt) {
  const diff =
    THREE.MathUtils.euclideanModulo(target - current + Math.PI, Math.PI * 2) -
    Math.PI
  return current + diff * (1 - Math.exp(-lambda * dt))
}

/* ------------------------------------------------------------------ */
/*  Control Center UI                                                  */
/* ------------------------------------------------------------------ */

const CSS = `
.gd-root{font-family:'Segoe UI',system-ui,-apple-system,sans-serif;color:#d8f6ff;user-select:none}
.gd-overlay{position:absolute;inset:0;display:grid;place-items:center;pointer-events:auto;
  background:radial-gradient(ellipse at center,rgba(4,12,20,.55),rgba(2,6,10,.9));
  backdrop-filter:blur(6px);animation:gd-fade .18s ease}
.gd-panel{width:min(880px,92vw);height:min(540px,88vh);display:flex;flex-direction:column;
  border-radius:18px;overflow:hidden;
  background:linear-gradient(160deg,rgba(12,26,40,.97),rgba(5,11,18,.98));
  border:1px solid rgba(0,220,255,.35);
  box-shadow:0 0 0 1px rgba(255,255,255,.04) inset,0 30px 80px rgba(0,0,0,.65),0 0 70px rgba(0,220,255,.12);
  animation:gd-pop .24s cubic-bezier(.2,.9,.3,1.15)}
.gd-head{display:flex;align-items:center;justify-content:space-between;padding:18px 24px;
  border-bottom:1px solid rgba(0,220,255,.15)}
.gd-title{font-size:20px;font-weight:700;letter-spacing:4px;color:#fff}
.gd-title small{display:block;font-size:10px;letter-spacing:3px;font-weight:500;color:#00dcff;margin-bottom:2px}
.gd-body{flex:1;display:flex;min-height:0}
.gd-nav{width:190px;padding:18px 14px;border-right:1px solid rgba(0,220,255,.12);display:flex;flex-direction:column;gap:6px}
.gd-tab{all:unset;cursor:pointer;padding:12px 14px;border-radius:10px;font-size:13px;letter-spacing:2px;font-weight:600;
  color:rgba(216,246,255,.6);border-left:3px solid transparent;transition:all .15s}
.gd-tab:hover{background:rgba(0,220,255,.07);color:#fff}
.gd-tab.on{background:linear-gradient(90deg,rgba(0,220,255,.18),rgba(0,220,255,.02));color:#fff;border-left-color:#00dcff}
.gd-content{flex:1;padding:22px 28px;overflow-y:auto}
.gd-h{font-size:11px;letter-spacing:3px;color:#00dcff;margin:0 0 12px;font-weight:700}
.gd-cards{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:26px}
.gd-card{all:unset;cursor:pointer;box-sizing:border-box;padding:16px;border-radius:14px;
  border:1px solid rgba(0,220,255,.2);background:rgba(255,255,255,.025);transition:all .18s;display:block}
.gd-card:hover{border-color:rgba(0,220,255,.55);transform:translateY(-2px)}
.gd-card.on{border-color:#00dcff;background:linear-gradient(160deg,rgba(0,220,255,.16),rgba(0,220,255,.03));
  box-shadow:0 0 28px rgba(0,220,255,.2)}
.gd-card b{display:block;font-size:14px;letter-spacing:2px;margin:10px 0 4px}
.gd-card span{font-size:12px;opacity:.65;line-height:1.4;display:block}
.gd-row{display:flex;align-items:center;gap:16px;padding:12px 0;border-bottom:1px solid rgba(255,255,255,.05)}
.gd-row.off{opacity:.35;pointer-events:none}
.gd-label{width:170px;font-size:13px;letter-spacing:.5px}
.gd-label small{display:block;font-size:11px;opacity:.5;margin-top:2px}
.gd-val{width:48px;text-align:right;font-size:13px;color:#00dcff;font-variant-numeric:tabular-nums}
.gd-range{-webkit-appearance:none;appearance:none;flex:1;height:6px;border-radius:6px;outline:none;cursor:pointer}
.gd-range::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;border-radius:50%;
  background:#fff;border:3px solid #00dcff;box-shadow:0 0 12px rgba(0,220,255,.7)}
.gd-range::-moz-range-thumb{width:12px;height:12px;border-radius:50%;background:#fff;border:3px solid #00dcff}
.gd-toggle{all:unset;cursor:pointer;width:46px;height:24px;border-radius:24px;position:relative;
  background:rgba(255,255,255,.12);transition:background .18s;margin-left:auto}
.gd-toggle.on{background:#00b8d9}
.gd-toggle i{position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .18s}
.gd-toggle.on i{transform:translateX(22px)}
.gd-keys{display:flex;gap:6px;width:190px;flex-wrap:wrap}
.gd-key{min-width:26px;padding:4px 8px;text-align:center;font-size:12px;font-weight:700;border-radius:6px;
  background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);border-bottom-width:3px;color:#fff}
.gd-foot{display:flex;align-items:center;justify-content:space-between;padding:14px 24px;
  border-top:1px solid rgba(0,220,255,.15);background:rgba(0,0,0,.2)}
.gd-hint{font-size:11px;opacity:.55;letter-spacing:1px}
.gd-btn{all:unset;cursor:pointer;padding:10px 22px;border-radius:10px;font-size:12px;font-weight:700;letter-spacing:2px;
  border:1px solid rgba(0,220,255,.5);transition:all .15s}
.gd-btn:hover{background:rgba(0,220,255,.12)}
.gd-btn.primary{background:#00dcff;color:#04121a;border-color:#00dcff}
.gd-btn.primary:hover{background:#5ceaff}
.gd-x{all:unset;cursor:pointer;width:34px;height:34px;display:grid;place-items:center;border-radius:8px;font-size:16px;opacity:.7}
.gd-x:hover{opacity:1;background:rgba(255,255,255,.08)}
.gd-badge{position:absolute;left:18px;bottom:16px;padding:7px 12px;border-radius:10px;font-size:11px;letter-spacing:1px;
  background:rgba(8,16,24,.65);border:1px solid rgba(0,220,255,.3);pointer-events:none}
.gd-badge b{color:#00dcff}
.gd-hud{position:absolute;inset:0;pointer-events:none;
  background:radial-gradient(ellipse at center,transparent 55%,rgba(0,10,20,.55))}
.gd-hud .c{position:absolute;width:34px;height:34px;border:2px solid rgba(0,220,255,.7)}
.gd-hud .tl{top:28px;left:28px;border-right:0;border-bottom:0}
.gd-hud .tr{top:28px;right:28px;border-left:0;border-bottom:0}
.gd-hud .bl{bottom:28px;left:28px;border-right:0;border-top:0}
.gd-hud .br{bottom:28px;right:28px;border-left:0;border-top:0}
.gd-hud .rec{position:absolute;top:34px;left:50%;transform:translateX(-50%);font-size:11px;letter-spacing:3px;color:#00dcff}
.gd-hud .dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#ff4d4d;margin-right:8px;animation:gd-blink 1.2s infinite}
.gd-hud .cross{position:absolute;top:50%;left:50%;width:22px;height:22px;transform:translate(-50%,-50%);
  border:1.5px solid rgba(0,220,255,.7);border-radius:50%}
@keyframes gd-fade{from{opacity:0}to{opacity:1}}
@keyframes gd-pop{from{opacity:0;transform:scale(.95) translateY(10px)}to{opacity:1;transform:none}}
@keyframes gd-blink{50%{opacity:.2}}
`

function Slider({ label, hint, value, min, max, step = 1, suffix = '', disabled, onChange }) {
  const pct = ((value - min) / (max - min)) * 100
  return (
    <div className={`gd-row ${disabled ? 'off' : ''}`}>
      <div className="gd-label">
        {label}
        {hint && <small>{hint}</small>}
      </div>
      <input
        className="gd-range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={(e) => e.currentTarget.blur()}
        style={{
          background: `linear-gradient(90deg,#00dcff ${pct}%,rgba(255,255,255,.14) ${pct}%)`,
        }}
      />
      <div className="gd-val">
        {Math.round(value)}
        {suffix}
      </div>
    </div>
  )
}

function Toggle({ label, hint, value, onChange }) {
  return (
    <div className="gd-row">
      <div className="gd-label">
        {label}
        {hint && <small>{hint}</small>}
      </div>
      <button
        className={`gd-toggle ${value ? 'on' : ''}`}
        onClick={() => onChange(!value)}
        aria-pressed={value}
      >
        <i />
      </button>
    </div>
  )
}

const IconChase = () => (
  <svg width="64" height="40" viewBox="0 0 64 40" fill="none" stroke="#00dcff" strokeWidth="2">
    <circle cx="44" cy="22" r="9" />
    <circle cx="44" cy="22" r="3" />
    <rect x="6" y="6" width="14" height="10" rx="2" />
    <path d="M20 12 L36 18" strokeDasharray="3 3" />
  </svg>
)

const IconPov = () => (
  <svg width="64" height="40" viewBox="0 0 64 40" fill="none" stroke="#00dcff" strokeWidth="2">
    <path d="M4 20 C16 6 48 6 60 20 C48 34 16 34 4 20Z" />
    <circle cx="32" cy="20" r="7" />
    <circle cx="32" cy="20" r="2.5" fill="#00dcff" />
  </svg>
)

const KEYBINDS = [
  ['Movement', [
    [['W', 'A', 'S', 'D'], 'Move (or arrow keys)'],
    [['Shift'], 'Speed boost'],
    [['R'], 'Reset drone'],
  ]],
  ['Camera', [
    [['Drag'], 'Look around (left mouse, both views)'],
    [['Wheel'], 'Zoom chase distance; keep scrolling in for Drone POV, out to return'],
    [['Q', 'E'], 'Turn the camera'],
    [['V'], 'Switch Chase / Drone POV'],
  ]],
  ['Menu', [
    [['Tab'], 'Open / close Control Center'],
    [['Esc'], 'Close Control Center'],
  ]],
]

function ControlCenter({ open, settings, update, onClose, onReset }) {
  const [tab, setTab] = useState('camera')
  const isPov = settings.mode === 'pov'

  return (
    <div className="gd-root">
      <style>{CSS}</style>

      {isPov && !open && (
        <div className="gd-hud">
          <div className="c tl" /><div className="c tr" />
          <div className="c bl" /><div className="c br" />
          <div className="cross" />
          <div className="rec"><span className="dot" />DRONE CAM</div>
        </div>
      )}

      {!open && (
        <div className="gd-badge">
          <b>TAB</b> Control Center &nbsp;·&nbsp; <b>V</b>{' '}
          {isPov ? 'Chase view' : 'Drone POV'} &nbsp;·&nbsp; <b>WHEEL</b> Zoom
        </div>
      )}

      {open && (
        <div
          className="gd-overlay"
          onPointerDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <div className="gd-panel" role="dialog" aria-label="Control Center">
            <div className="gd-head">
              <div className="gd-title">
                <small>SETTINGS</small>
                CONTROL CENTER
              </div>
              <button className="gd-x" onClick={onClose} aria-label="Close">✕</button>
            </div>

            <div className="gd-body">
              <nav className="gd-nav">
                <button className={`gd-tab ${tab === 'camera' ? 'on' : ''}`} onClick={() => setTab('camera')}>
                  CAMERA
                </button>
                <button className={`gd-tab ${tab === 'controls' ? 'on' : ''}`} onClick={() => setTab('controls')}>
                  CONTROLS
                </button>
              </nav>

              <section className="gd-content">
                {tab === 'camera' && (
                  <>
                    <h3 className="gd-h">VIEW MODE</h3>
                    <div className="gd-cards">
                      <button
                        className={`gd-card ${!isPov ? 'on' : ''}`}
                        onClick={() => update({ mode: 'chase' })}
                      >
                        <IconChase />
                        <b>CHASE VIEW</b>
                        <span>Third-person camera behind the drone. Drag to look around. Scroll in all the way to enter the drone.</span>
                      </button>
                      <button
                        className={`gd-card ${isPov ? 'on' : ''}`}
                        onClick={() => update({ mode: 'pov' })}
                      >
                        <IconPov />
                        <b>DRONE POV</b>
                        <span>See through the drone's lens, exactly where it is looking.</span>
                      </button>
                    </div>

                    <h3 className="gd-h">CAMERA OPTIONS</h3>
                    <Slider
                      label="Chase distance"
                      hint="Chase view · mouse wheel"
                      value={settings.distance}
                      min={CAM.minDistance}
                      max={CAM.maxDistance}
                      disabled={isPov}
                      onChange={(v) => update({ distance: v })}
                    />
                    <Slider
                      label="POV field of view"
                      hint="Drone POV only"
                      value={settings.povFov}
                      min={POV.minFov}
                      max={POV.maxFov}
                      suffix="°"
                      disabled={!isPov}
                      onChange={(v) => update({ povFov: v })}
                    />
                    <Slider
                      label="Look sensitivity"
                      hint="Mouse drag, both views"
                      value={settings.lookSens}
                      min={10}
                      max={100}
                      onChange={(v) => update({ lookSens: v })}
                    />
                    <Toggle
                      label="Speed zoom"
                      hint="Chase camera pulls back at speed"
                      value={settings.speedZoom}
                      onChange={(v) => update({ speedZoom: v })}
                    />
                  </>
                )}

                {tab === 'controls' &&
                  KEYBINDS.map(([group, rows]) => (
                    <div key={group} style={{ marginBottom: 22 }}>
                      <h3 className="gd-h">{group.toUpperCase()}</h3>
                      {rows.map(([keys, action]) => (
                        <div className="gd-row" key={action}>
                          <div className="gd-keys">
                            {keys.map((k) => (
                              <span className="gd-key" key={k}>{k}</span>
                            ))}
                          </div>
                          <div style={{ fontSize: 13 }}>{action}</div>
                        </div>
                      ))}
                    </div>
                  ))}
              </section>
            </div>

            <div className="gd-foot">
              <span className="gd-hint">TAB / ESC · CLOSE &nbsp;·&nbsp; V · SWITCH VIEW</span>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="gd-btn" onClick={onReset}>RESET DEFAULTS</button>
                <button className="gd-btn primary" onClick={onClose}>RESUME</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Drone                                                              */
/* ------------------------------------------------------------------ */

function GuideDrone({
  url = '/models/cyklo/cyklon_v5.glb',
  logNodes = false,
  scale = 3,
  speed = 28,
  idleCenter = [0, 4, 12],
  modelYaw = 0, // set to Math.PI if the drone flies backwards
  reactorMaterial = 'Reactor', // material name in the GLB to make glow
  reactorColor = '#00dcff',    // glow colour
  reactorIntensity = 2.5,      // glow strength
  reactorPulse = 0.25,         // 0 = steady glow, higher = stronger pulsing
}) {
  const { scene } = useGLTF(url)
  const { camera, gl } = useThree()

  const droneRef = useRef(null)
  const bobRef = useRef(null)
  const keys = useRef({})

  // ---- UI / settings state (mirrored into refs for useFrame) ----
  const [menuOpen, setMenuOpen] = useState(false)
  const [settings, setSettings] = useState(DEFAULTS)
  const menuOpenRef = useRef(false)
  const settingsRef = useRef(DEFAULTS)
  menuOpenRef.current = menuOpen
  settingsRef.current = settings

  const update = useCallback(
    (patch) => setSettings((s) => ({ ...s, ...patch })),
    []
  )

  // ---- Camera state ----
  const currentDistance = useRef(CAM.distance)
  const camAzimuth = useRef(CAM.azimuth)
  const smoothAzimuth = useRef(CAM.azimuth)
  const povPitch = useRef(0)
  const smoothPitch = useRef(0)
  const chaseElev = useRef(CAM.elevation)
  const smoothElev = useRef(CAM.elevation)
  const blend = useRef(0) // 0 = chase, 1 = POV
  const baseFov = useRef(null)
  const zoom = useRef(0)
  const target = useRef(new THREE.Vector3(...idleCenter))

  const chasePos = useRef(new THREE.Vector3())
  const chaseLook = useRef(new THREE.Vector3())
  const povPos = useRef(new THREE.Vector3())
  const povLook = useRef(new THREE.Vector3())
  const lookV = useRef(new THREE.Vector3())

  // ---- Drone state ----
  const faceAngle = useRef(Math.PI)
  const lastInputTime = useRef(0)
  const needsClockSync = useRef(true)
  const initialized = useRef(false)

  const velocity = useRef(new THREE.Vector3())
  const forwardV = useRef(new THREE.Vector3())
  const rightV = useRef(new THREE.Vector3())
  const movementV = useRef(new THREE.Vector3())

  const drone = useMemo(() => scene.clone(true), [scene])
  const reactorMats = useRef([])
  const wheelAccum = useRef(0)
  const uiRoot = useRef(null)
  const lastWheelAt = useRef(0)

  // Where the lens is, measured from the model so POV lines up automatically.
  const lens = useMemo(() => {
    const box = new THREE.Box3().setFromObject(drone)
    const size = new THREE.Vector3()
    const center = new THREE.Vector3()
    box.getSize(size)
    box.getCenter(center)
    return {
      forward: (size.z / 2) * scale + POV.nudge,
      y: center.y * scale,
    }
  }, [drone, scale])

  useEffect(() => {
    if (!logNodes) return
    drone.traverse((child) => {
      if (!child.isMesh) return
      console.log('Mesh:', child.name)
      console.log('Material:', child.material)
    })
  }, [drone, logNodes])

  // Make the Reactor material glow.
  // scene.clone() shares materials with the cached GLTF, so clone them first.
  useEffect(() => {
    const wanted = reactorMaterial.toLowerCase()
    const found = []

    drone.traverse((child) => {
      if (!child.isMesh) return
      const isArray = Array.isArray(child.material)
      const list = isArray ? child.material : [child.material]

      const next = list.map((mat) => {
        if (!mat || (mat.name || '').toLowerCase() !== wanted) return mat

        const m = mat.clone()
        if ('emissive' in m) {
          // With an emissive map the map supplies the colour, so keep it white.
          m.emissive.set(m.emissiveMap ? '#ffffff' : reactorColor)
          m.emissiveIntensity = reactorIntensity
        } else {
          // Basic materials have no emissive channel, so tint the colour instead.
          m.color.set(reactorColor)
        }
        m.toneMapped = false // keep the glow from being dulled by tone mapping
        m.needsUpdate = true
        found.push(m)
        return m
      })

      child.material = isArray ? next : next[0]
    })

    reactorMats.current = found

    if (logNodes && found.length === 0) {
      console.warn(`No material named "${reactorMaterial}" found on the drone.`)
    }
  }, [drone, reactorMaterial, reactorColor, reactorIntensity, logNodes])

  // The HUD and Control Center live in their own plain DOM layer, not in drei's <Html>.
  // <Html fullscreen> sizes itself from a canvas measurement that can go stale
  // (scrollbar, devtools, layout shifts), which pushed the UI off-screen until a resize.
  // A fixed full-viewport layer has no measurement to go stale.
  useEffect(() => {
    const el = document.createElement('div')
    el.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:50;overflow:hidden;'
    document.body.appendChild(el)
    const root = createRoot(el)
    uiRoot.current = root

    return () => {
      uiRoot.current = null
      // Unmount after React's current pass finishes, to avoid a dev warning.
      setTimeout(() => {
        root.unmount()
        el.remove()
      }, 0)
    }
  }, [])

  useEffect(() => {
    uiRoot.current?.render(
      <ControlCenter
        open={menuOpen}
        settings={settings}
        update={update}
        onClose={() => setMenuOpen(false)}
        onReset={() => setSettings(DEFAULTS)}
      />
    )
  }, [menuOpen, settings, update])

  const markActive = useCallback(() => {
    needsClockSync.current = true
  }, [])

  const resetDrone = useCallback(() => {
    const group = droneRef.current
    if (!group) return
    group.position.set(...idleCenter)
    target.current.set(...idleCenter)
    camAzimuth.current = CAM.azimuth
    smoothAzimuth.current = CAM.azimuth
    povPitch.current = 0
    smoothPitch.current = 0
    chaseElev.current = CAM.elevation
    smoothElev.current = CAM.elevation
    faceAngle.current = Math.PI
    velocity.current.set(0, 0, 0)
  }, [idleCenter])

  useEffect(() => {
    const canvas = gl.domElement

    const onKeyDown = (event) => {
      const menuKey = MENU_KEYS.includes(event.code)

      if (
        menuKey ||
        (!menuOpenRef.current &&
          ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code))
      ) {
        event.preventDefault()
      }

      if (menuKey) {
        if (!event.repeat) setMenuOpen((open) => !open)
        markActive()
        return
      }

      if (event.code === 'Escape') {
        setMenuOpen(false)
        return
      }

      if (event.code === 'KeyV') {
        if (!event.repeat) {
          setSettings((s) => ({ ...s, mode: s.mode === 'pov' ? 'chase' : 'pov' }))
        }
        markActive()
        return
      }

      keys.current[event.code] = true
      markActive()
      if (event.code === 'KeyR' && !event.repeat) resetDrone()
    }

    const onKeyUp = (event) => {
      keys.current[event.code] = false
      markActive()
    }
    const onBlur = () => {
      keys.current = {}
    }

    // Left-drag to look around (both views, menu closed)
    const onPointerMove = (event) => {
      markActive()
      const s = settingsRef.current
      if (menuOpenRef.current || event.buttons !== 1) return
      const sens = 0.002 + (s.lookSens / 100) * 0.006

      camAzimuth.current -= event.movementX * sens

      if (s.mode === 'pov') {
        povPitch.current = THREE.MathUtils.clamp(
          povPitch.current - event.movementY * sens,
          -POV.maxPitch,
          POV.maxPitch
        )
      } else {
        // Drag down = camera rises and looks down, same feel as POV.
        chaseElev.current = THREE.MathUtils.clamp(
          chaseElev.current + event.movementY * sens,
          CAM.minElevation,
          CAM.maxElevation
        )
      }
    }

    // Mouse wheel: one continuous zoom.
    // Scroll in -> chase distance shrinks -> at the minimum, keep scrolling in
    // and the camera glides into Drone POV. Scroll out in POV to glide back.
    const onWheel = (event) => {
      if (menuOpenRef.current) return
      if (logNodes) console.log('wheel', event.deltaY, event.target)
      event.preventDefault()
      markActive()

      // Normalise line-mode wheels (Firefox) and clamp huge trackpad spikes.
      const raw = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY
      const d = THREE.MathUtils.clamp(raw, -120, 120)

      // Forget half-finished "push through" scrolls after a short pause.
      const t = performance.now()
      if (t - lastWheelAt.current > 400) wheelAccum.current = 0
      lastWheelAt.current = t

      const s = settingsRef.current

      if (s.mode === 'chase') {
        const atMin = s.distance <= CAM.minDistance + 0.01
        if (atMin && d < 0) {
          // Already as close as chase gets: build up scroll, then switch.
          wheelAccum.current += -d
          if (wheelAccum.current >= CAM.povSwitchScroll) {
            wheelAccum.current = 0
            setSettings((p) => ({ ...p, mode: 'pov' }))
          }
        } else {
          wheelAccum.current = 0
          setSettings((p) => ({
            ...p,
            distance: THREE.MathUtils.clamp(
              p.distance + d * CAM.wheelStep,
              CAM.minDistance,
              CAM.maxDistance
            ),
          }))
        }
      } else {
        // POV: scrolling out returns to chase view at its closest distance.
        if (d > 0) {
          wheelAccum.current += d
          if (wheelAccum.current >= CAM.povSwitchScroll) {
            wheelAccum.current = 0
            setSettings((p) => ({ ...p, mode: 'chase', distance: CAM.minDistance }))
          }
        } else {
          wheelAccum.current = 0
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('pointerdown', markActive)
    window.addEventListener('pointermove', onPointerMove)
    // On window + capture phase, so overlays or other scroll handlers can't block it.
    // Non-passive so preventDefault stops the page from scrolling.
    window.addEventListener('wheel', onWheel, { passive: false, capture: true })

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('pointerdown', markActive)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('wheel', onWheel, { capture: true })
    }
  }, [gl, resetDrone, markActive, logNodes])

  useFrame((state, delta) => {
    const group = droneRef.current
    if (!group) return

    const dt = Math.min(delta, 0.05)
    const now = state.clock.elapsedTime
    const s = settingsRef.current
    const wantPov = s.mode === 'pov'

    // Ignore movement while the Control Center is open.
    const input = menuOpenRef.current ? EMPTY_INPUT : keys.current

    if (needsClockSync.current) {
      lastInputTime.current = now
      needsClockSync.current = false
    }

    if (!initialized.current) {
      target.current.copy(group.position)
      baseFov.current = camera.fov
      lastInputTime.current = now
      initialized.current = true
    }

    // ---- Camera rotation (Q / E), same in both views ----
    const rot = Number(!!input.KeyQ) - Number(!!input.KeyE)
    camAzimuth.current += rot * CAM.rotateSpeed * dt

    smoothAzimuth.current = dampAngle(smoothAzimuth.current, camAzimuth.current, 14, dt)
    smoothPitch.current = THREE.MathUtils.damp(smoothPitch.current, povPitch.current, 14, dt)
    smoothElev.current = THREE.MathUtils.damp(smoothElev.current, chaseElev.current, 14, dt)
    const az = smoothAzimuth.current

    // ---- Input ----
    const forwardInput =
      Number(!!input.KeyW || !!input.ArrowUp) -
      Number(!!input.KeyS || !!input.ArrowDown)
    const strafeInput =
      Number(!!input.KeyD || !!input.ArrowRight) -
      Number(!!input.KeyA || !!input.ArrowLeft)

    const forward = forwardV.current.set(-Math.sin(az), 0, -Math.cos(az))
    const right = rightV.current.set(Math.cos(az), 0, -Math.sin(az))

    const movement = movementV.current
      .set(0, 0, 0)
      .addScaledVector(forward, forwardInput)
      .addScaledVector(right, strafeInput)

    if (movement.lengthSq() > 1) movement.normalize()

    const boosting = !!input.ShiftLeft || !!input.ShiftRight
    const flySpeed = speed * (boosting ? 2 : 1)

    // ---- Move (horizontal only) ----
    velocity.current.set(movement.x * flySpeed, 0, movement.z * flySpeed)
    group.position.addScaledVector(velocity.current, dt)

    // ---- Facing ----
    const isMoving = movement.lengthSq() > 0.001
    const isIdle = now - lastInputTime.current > IDLE_SECONDS

    let targetAngle = faceAngle.current
    if (wantPov) {
      // In POV the drone always faces where you are looking.
      targetAngle = camAzimuth.current + Math.PI
    } else if (isMoving) {
      targetAngle = Math.atan2(movement.x, movement.z)
    } else if (isIdle) {
      targetAngle = Math.atan2(
        camera.position.x - group.position.x,
        camera.position.z - group.position.z
      )
    }
    faceAngle.current = dampAngle(
      faceAngle.current,
      targetAngle,
      wantPov ? 14 : isMoving ? 8 : 4,
      dt
    )
    group.rotation.set(0, faceAngle.current + modelYaw, 0)

    // ---- View blend (chase <-> POV) ----
    blend.current = THREE.MathUtils.damp(blend.current, wantPov ? 1 : 0, 4.5, dt)
    const b = blend.current
    const e = b * b * (3 - 2 * b) // smoothstep

    // Hide the body in POV (and show hover bob only when visible)
    if (bobRef.current) {
      bobRef.current.visible = b < 0.85
      bobRef.current.position.y = Math.sin(now * 2) * 0.03
    }

    // Reactor glow pulse
    const pulse = 1 + Math.sin(now * 3) * reactorPulse
    for (const m of reactorMats.current) {
      if ('emissive' in m) m.emissiveIntensity = reactorIntensity * pulse
    }

    // ---- Chase camera ----
    target.current.lerp(group.position, 1 - Math.exp(-CAM.followEase * dt))

    currentDistance.current = THREE.MathUtils.damp(
      currentDistance.current,
      s.distance,
      6,
      dt
    )
    const speedRatio = Math.min(velocity.current.length() / (speed * 2), 1)
    zoom.current = THREE.MathUtils.damp(zoom.current, speedRatio, 3, dt)
    const distance =
      currentDistance.current + (s.speedZoom ? CAM.zoomOut * zoom.current : 0)

    // Lowest angle that keeps the camera above the floor at this distance.
    // The further out you zoom, the less you can tilt below the drone.
    const focusY = target.current.y + CAM.lookHeight
    const groundElev = Math.asin(
      THREE.MathUtils.clamp(
        (CAM.groundY + CAM.groundMargin - focusY) / distance,
        -1,
        1
      )
    )
    const lowestElev = Math.min(
      Math.max(CAM.minElevation, groundElev),
      CAM.maxElevation
    )
    // Push the stored angle up too, so dragging has no dead zone at the limit.
    if (chaseElev.current < lowestElev) chaseElev.current = lowestElev

    const elev = Math.max(smoothElev.current, lowestElev)
    const cp = Math.cos(elev)
    const sp = Math.sin(elev)

    chasePos.current.set(
      target.current.x + Math.sin(az) * cp * distance,
      target.current.y + CAM.lookHeight + sp * distance,
      target.current.z + Math.cos(az) * cp * distance
    )
    chaseLook.current.set(
      target.current.x,
      target.current.y + CAM.lookHeight,
      target.current.z
    )

    // ---- Drone POV camera ----
    const dx = -Math.sin(az)
    const dz = -Math.cos(az)
    const cosP = Math.cos(smoothPitch.current)
    const sinP = Math.sin(smoothPitch.current)

    povPos.current.set(
      group.position.x + dx * lens.forward,
      group.position.y + lens.y,
      group.position.z + dz * lens.forward
    )
    povLook.current.set(
      povPos.current.x + dx * cosP * 10,
      povPos.current.y + sinP * 10,
      povPos.current.z + dz * cosP * 10
    )

    // ---- Apply (blended) ----
    camera.position.lerpVectors(chasePos.current, povPos.current, e)
    lookV.current.lerpVectors(chaseLook.current, povLook.current, e)
    camera.lookAt(lookV.current)

    if (baseFov.current != null) {
      const fov = THREE.MathUtils.lerp(baseFov.current, s.povFov, e)
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov
        camera.updateProjectionMatrix()
      }
    }
  })

  return (
    <>
      <group ref={droneRef} position={idleCenter} scale={scale}>
        <group ref={bobRef}>
          <primitive object={drone} />
        </group>
      </group>

    </>
  )
}

useGLTF.preload('/models/cyklo/cyklon_v5.glb')

export default GuideDrone
