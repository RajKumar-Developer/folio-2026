import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useTexture } from '@react-three/drei'
import * as THREE from 'three'

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;

  void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);

    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;

    gl_Position = projectionMatrix * mv;
  }
`

const fragmentShader = /* glsl */ `
  uniform sampler2D uTexture;
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uGridColor;

  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;

  void main() {
    vec4 tex = texture2D(uTexture, vUv);

    // Convert black-and-white map into a land mask.
    float land = 1.0 - tex.r;

    // Smooth the texture edges slightly.
    land = smoothstep(0.25, 0.75, land);

    // Animated horizontal scanlines (lower frequency to avoid
    // sub-pixel aliasing / moire while the globe rotates).
    float scan = sin(vUv.y * 200.0 - uTime * 5.0);
    scan = 0.5 + 0.5 * scan;

    // Fine holographic scanline pattern.
    float scanline = 0.75 + scan * 0.25;

    // Latitude and longitude grid.
    float longitude = abs(fract(vUv.x * 24.0) - 0.5);
    float latitude = abs(fract(vUv.y * 16.0) - 0.5);

    float grid = 1.0 - smoothstep(0.015, 0.045, min(longitude, latitude));

    // Animated signal pattern.
    float pulse = 0.85 + 0.15 * sin(uTime * 2.0 + vUv.y * 30.0);

    // Fresnel glow around the globe's edge (all in view space).
    vec3 viewDirection = normalize(-vViewPos);
    float fresnel = pow(
      1.0 - abs(dot(normalize(vNormal), viewDirection)),
      2.5
    );

    // Combine land, grid and scanlines.
    float brightness = land * scanline * pulse + grid * 0.35;

    vec3 color = uColor * brightness;

    // Add subtle blue grid.
    color += uGridColor * grid * 0.5;

    // Add atmospheric rim.
    color += uColor * fresnel * 1.8;

    // Make oceans mostly transparent.
    float alpha = land * 0.95 + grid * 0.25 + fresnel * 0.35;
    alpha = clamp(alpha, 0.05, 1.0);

    gl_FragColor = vec4(color, alpha);
  }
`

function HologramEarthMaterial({ texture }) {
  // Memoized so re-renders never swap in a fresh uniforms object
  // (which would reset uTime and cause a visible blink).
  const uniforms = useMemo(
    () => ({
      uTexture: { value: texture },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#00dcff') },
      uGridColor: { value: new THREE.Color('#0088ff') },
    }),
    [texture]
  )

  useFrame((_, delta) => {
    uniforms.uTime.value += delta
  })

  return (
    <shaderMaterial
      uniforms={uniforms}
      vertexShader={vertexShader}
      fragmentShader={fragmentShader}
      transparent
      blending={THREE.AdditiveBlending}
      depthWrite={false}
      side={THREE.DoubleSide}
      toneMapped={false}
    />
  )
}

function Atmosphere({ radius }) {
  return (
    <mesh scale={1.08}>
      <sphereGeometry args={[radius, 64, 64]} />

      <meshBasicMaterial
        color="#00dcff"
        transparent
        opacity={0.12}
        side={THREE.BackSide}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  )
}

function Marker({ lat, lng, radius }) {
  const phi = ((90 - lat) * Math.PI) / 180
  const theta = ((lng + 180) * Math.PI) / 180

  const position = [
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  ]

  return (
    <group position={position}>
      <mesh>
        <sphereGeometry args={[0.12, 16, 16]} />
        <meshBasicMaterial color="#ff0000" toneMapped={false} />
      </mesh>

      <mesh scale={2.5}>
        <sphereGeometry args={[0.12, 16, 16]} />
        <meshBasicMaterial
          color="#00dcff"
          transparent
          opacity={0.25}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  )
}

export default function Globe({
  radius = 3,
  position = [0, 5, -20],
  spin = 0.08,
}) {
  const globeRef = useRef()

  useFrame((_, delta) => {
    if (globeRef.current) {
      globeRef.current.rotation.y += delta * spin
    }
  })

  // Texture is a monochrome land mask. Configure it once on load
  // instead of mutating it on every render.
  const earthTexture = useTexture('/texture/earth/earth_v1.jpg', (t) => {
    t.colorSpace = THREE.NoColorSpace
    t.needsUpdate = true
  })

  return (
    <group position={position}>
      <group ref={globeRef}>
        <mesh>
          <sphereGeometry args={[radius, 96, 96]} />
          <HologramEarthMaterial texture={earthTexture} />
        </mesh>

        {/* Chennai marker */}
        <Marker lat={13.08} lng={80.27} radius={radius + 0.08} />
      </group>

      <Atmosphere radius={radius} />
    </group>
  )
}