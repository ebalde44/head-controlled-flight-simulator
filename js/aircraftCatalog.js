import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  buildF22Blueprint,
  buildA10Blueprint,
  buildB1BBlueprint,
  buildB2Blueprint,
  buildCessnaTrainerBlueprint,
  buildB747Blueprint,
  buildB747FreighterBlueprint,
  buildA320Blueprint
} from './blueprintModels.js';

const _gltfLoader = new GLTFLoader();
const _glbCache = new Map();

// Real hand-modeled 3D GLB aircraft files served locally from /models/
// (F-22, A-10, B-1B, B-2, Cessna Trainer, Airbus A320neo, Boeing 747-400 & 747-400F use our custom blueprint 3D models!)
export const GLB_MODEL_CONFIG = {
  c130:     { url: 'models/c130.glb',     targetSize: 21.0, rotY: Math.PI },
  extra330: { url: 'models/extra330.glb', targetSize: 11.5, rotY: Math.PI },
  stuntjet: { url: 'models/stuntjet.glb', targetSize: 13.0, rotY: Math.PI }
};

export function loadRealGLBIntoGroup(id, targetGroup, onDone) {
  const cfg = GLB_MODEL_CONFIG[id];
  if (!cfg) return;

  const attachClone = (sceneTemplate) => {
    const model = sceneTemplate.clone(true);
    // Hide procedural body meshes while keeping flames, wingtips & landing gear!
    for (const child of targetGroup.children) {
      if (child.userData?.keepWithGLB) continue;
      child.visible = false;
    }
    model.userData.isGLB = true;
    targetGroup.add(model);
    onDone?.(model);
  };

  if (_glbCache.has(id)) {
    attachClone(_glbCache.get(id));
    return;
  }

  _gltfLoader.load(
    cfg.url,
    (gltf) => {
      const raw = gltf.scene;
      // Auto-orient, center & scale to exact aircraft dimensions
      const wrapper = new THREE.Group();
      raw.rotation.y = cfg.rotY ?? Math.PI;
      wrapper.add(raw);
      wrapper.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(wrapper);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      const scale = cfg.targetSize / maxDim;
      raw.scale.multiplyScalar(scale);
      raw.position.sub(center.multiplyScalar(scale));

      // Enhance PBR reflections & shading
      raw.traverse((obj) => {
        if (obj.isMesh && obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if ('envMapIntensity' in m) m.envMapIntensity = 1.25;
            m.needsUpdate = true;
          }
        }
      });

      _glbCache.set(id, wrapper);
      attachClone(wrapper);
    },
    undefined,
    (err) => {
      console.warn(`Optional GLB ${cfg.url} unavailable, using procedural mesh:`, err);
    }
  );
}

export const AIRCRAFT_CATALOG = [
  // ---- MILITARY MODE ----
  {
    id: 'f22',
    mode: 'military',
    militaryClass: 'fighter',
    name: 'F-22 Raptor',
    role: 'FIGHTER · MISSILES + GUN',
    desc: 'Stealth air superiority fighter armed with homing AGMs & 20mm Vulcan rotary cannon.',
    stats: { speed: 82, agility: 95, landing: 74 },
    physics: {
      minFlightSpeed: 46, flapMinSpeed: 33, rotateSpeed: 52, maxSpeed: 180, boostSpeed: 265,
      rollResp: 5.2, pitchSpeed: 1.5, turnMult: 1.25, gearHeight: 1.65, thrustAccel: 38
    }
  },
  {
    id: 'a10',
    mode: 'military',
    militaryClass: 'fighter',
    name: 'A-10 Warthog',
    role: 'FIGHTER · MISSILES + GUN',
    desc: 'Close air support attacker armed with homing AGMs & iconic 30mm GAU-8 BRRRRT cannon.',
    stats: { speed: 58, agility: 78, landing: 96 },
    physics: {
      minFlightSpeed: 36, flapMinSpeed: 26, rotateSpeed: 42, maxSpeed: 138, boostSpeed: 188,
      rollResp: 4.2, pitchSpeed: 1.25, turnMult: 1.15, gearHeight: 1.75, thrustAccel: 30
    }
  },
  {
    id: 'b1b',
    mode: 'military',
    militaryClass: 'bomber',
    name: 'B-1B Lancer',
    role: 'BOMBER · AIR-TO-SURFACE',
    desc: 'Supersonic variable-sweep heavy bomber with dual rotary bomb bays & automatic swing wings.',
    stats: { speed: 94, agility: 66, landing: 64 },
    physics: {
      minFlightSpeed: 50, flapMinSpeed: 36, rotateSpeed: 56, maxSpeed: 215, boostSpeed: 305,
      rollResp: 3.5, pitchSpeed: 1.10, turnMult: 0.92, gearHeight: 1.85, thrustAccel: 42
    }
  },
  {
    id: 'b2',
    mode: 'military',
    militaryClass: 'bomber',
    name: 'B-2 Spirit',
    role: 'BOMBER · AIR-TO-SURFACE',
    desc: 'Stealth flying-wing strategic bomber built for precision high-altitude bombing runs.',
    stats: { speed: 68, agility: 52, landing: 78 },
    physics: {
      minFlightSpeed: 42, flapMinSpeed: 31, rotateSpeed: 48, maxSpeed: 152, boostSpeed: 205,
      rollResp: 2.8, pitchSpeed: 0.95, turnMult: 0.85, gearHeight: 1.85, thrustAccel: 28
    }
  },
  {
    id: 'c130',
    mode: 'military',
    militaryClass: 'cargo',
    name: 'C-130 Hercules',
    role: 'CARGO · TROOP AIRDROP',
    desc: 'Four-engine tactical cargo lifter dropping parachute supply pallets to allied ground troops.',
    stats: { speed: 50, agility: 45, landing: 98 },
    physics: {
      minFlightSpeed: 34, flapMinSpeed: 24, rotateSpeed: 40, maxSpeed: 122, boostSpeed: 162,
      rollResp: 2.3, pitchSpeed: 0.82, turnMult: 0.78, gearHeight: 2.1, thrustAccel: 26
    }
  },

  // ---- COMMERCIAL MODE ----
  {
    id: 'b747',
    mode: 'commercial',
    name: 'Boeing 747-400',
    role: 'JUMBO AIRLINER · 403 PAX',
    desc: 'Queen of the Skies with unified double-deck hull, 6-pane flight deck & live jet-bridge/airstairs passenger disembarkation.',
    stats: { speed: 70, agility: 38, landing: 76 },
    physics: {
      minFlightSpeed: 44, flapMinSpeed: 32, rotateSpeed: 50, maxSpeed: 150, boostSpeed: 192,
      rollResp: 2.1, pitchSpeed: 0.75, turnMult: 0.72, gearHeight: 2.25, thrustAccel: 25
    }
  },
  {
    id: 'b747f',
    mode: 'commercial',
    name: 'Boeing 747-400F',
    role: 'CARGO FREIGHTER · NOSE LOADER',
    desc: 'Heavy widebody freighter with upward-hinging Nose Cargo Door, ULD roller deck & live Cargo High-Loader truck unloading.',
    stats: { speed: 68, agility: 36, landing: 74 },
    physics: {
      minFlightSpeed: 45, flapMinSpeed: 33, rotateSpeed: 51, maxSpeed: 148, boostSpeed: 188,
      rollResp: 2.0, pitchSpeed: 0.72, turnMult: 0.70, gearHeight: 2.25, thrustAccel: 24
    }
  },
  {
    id: 'a320',
    mode: 'commercial',
    sizeClass: 'large',
    name: 'Airbus A320neo',
    role: 'NARROWBODY JET',
    desc: 'Modern twin-engine airliner with Airbus cockpit mask, curved sharklets & geared turbofans.',
    stats: { speed: 66, agility: 52, landing: 88 },
    physics: {
      minFlightSpeed: 40, flapMinSpeed: 29, rotateSpeed: 46, maxSpeed: 142, boostSpeed: 180,
      rollResp: 2.7, pitchSpeed: 0.9, turnMult: 0.85, gearHeight: 2.0, thrustAccel: 28
    }
  },
  {
    id: 'cessna172',
    mode: 'commercial',
    sizeClass: 'small',
    name: 'Cessna 172 Skyhawk',
    role: 'REGIONAL GA · COMPACT TUG',
    desc: 'Light general aviation commuter aircraft serviced by the Compact Pushback Tug & Aviation Fuel Truck.',
    stats: { speed: 42, agility: 68, landing: 100 },
    physics: {
      minFlightSpeed: 24, flapMinSpeed: 18, rotateSpeed: 28, maxSpeed: 98, boostSpeed: 132,
      rollResp: 3.4, pitchSpeed: 0.92, turnMult: 0.95, gearHeight: 1.45, thrustAccel: 30,
      easyTrainer: true
    }
  },

  // ---- TRICK / AEROBATIC MODE ----
  {
    id: 'trainer',
    mode: 'trick',
    name: 'Cessna 172 Trainer',
    role: 'BEGINNER TRAINER · EASY PHYSICS',
    desc: 'Ultra-forgiving high-wing flight trainer with gentle auto-leveling, slow stall speed & easy landings.',
    stats: { speed: 42, agility: 68, landing: 100 },
    physics: {
      minFlightSpeed: 24, flapMinSpeed: 18, rotateSpeed: 28, maxSpeed: 98, boostSpeed: 132,
      rollResp: 3.4, pitchSpeed: 0.92, turnMult: 0.95, gearHeight: 1.55, thrustAccel: 30,
      easyTrainer: true
    }
  },
  {
    id: 'extra330',
    mode: 'trick',
    name: 'Extra 330SC',
    role: 'STUNT PROP',
    desc: 'Competition aerobatic racer with tapered mid-wings, bubble canopy & 3-blade carbon prop.',
    stats: { speed: 64, agility: 100, landing: 96 },
    physics: {
      minFlightSpeed: 32, flapMinSpeed: 23, rotateSpeed: 36, maxSpeed: 145, boostSpeed: 205,
      rollResp: 7.2, pitchSpeed: 2.05, turnMult: 1.45, gearHeight: 1.55, thrustAccel: 40
    }
  },
  {
    id: 'stuntjet',
    mode: 'trick',
    name: 'L-39 Stunt Jet',
    role: 'AEROBATIC JET',
    desc: 'Airshow tandem stunt jet with cheek air intakes, wingtip fuel tanks & razor-sharp roll rate.',
    stats: { speed: 84, agility: 98, landing: 84 },
    physics: {
      minFlightSpeed: 40, flapMinSpeed: 29, rotateSpeed: 44, maxSpeed: 185, boostSpeed: 260,
      rollResp: 6.8, pitchSpeed: 1.95, turnMult: 1.4, gearHeight: 1.6, thrustAccel: 42
    }
  }
];

export function getAircraftForMode(mode) {
  return AIRCRAFT_CATALOG.filter((a) => a.mode === mode);
}

export function getAircraftSpec(id) {
  return AIRCRAFT_CATALOG.find((a) => a.id === id) || AIRCRAFT_CATALOG[0];
}

// ------------------------------------------------------------
// PROCEDURAL REALISM TEXTURES (PANEL LINES & AIRLINER WINDOWS)
// ------------------------------------------------------------
const _texCache = new Map();

function getPanelTexture(baseHex, lineHex = 'rgba(15,23,42,0.22)', camoHex = null) {
  const key = `panel_${baseHex}_${lineHex}_${camoHex}`;
  if (_texCache.has(key)) return _texCache.get(key);

  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  if (camoHex) {
    ctx.fillStyle = camoHex;
    ctx.beginPath();
    ctx.ellipse(140, 150, 120, 70, 0.4, 0, Math.PI * 2);
    ctx.ellipse(380, 340, 140, 80, -0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle aerospace skin panel seams
  ctx.strokeStyle = lineHex;
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  _texCache.set(key, tex);
  return tex;
}

function getAirlinerTexture(stripeHex = '#1e3a8a', accentHex = '#f59e0b') {
  const key = `airliner_${stripeHex}_${accentHex}`;
  if (_texCache.has(key)) return _texCache.get(key);

  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Crisp white upper fuselage, light metallic gray belly
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle panel rings
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.14)';
  ctx.lineWidth = 1;
  for (let y = 0; y < 512; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Cheatline + individual oval passenger windows on both left/right sides of Lathe UV (u ≈ 0.25 and u ≈ 0.75)
  for (const sideX of [128, 384]) {
    ctx.fillStyle = stripeHex;
    ctx.fillRect(sideX - 24, 65, 16, 360);
    ctx.fillStyle = accentHex;
    ctx.fillRect(sideX - 8, 65, 5, 360);

    // Individual oval cabin windows
    ctx.fillStyle = '#0f172a';
    for (let wy = 88; wy <= 398; wy += 12) {
      ctx.beginPath();
      ctx.ellipse(sideX + 8, wy, 4.5, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _texCache.set(key, tex);
  return tex;
}

// ------------------------------------------------------------
// SMOOTH AERODYNAMIC LOFTING HELPERS (ZERO BLOCKY BOXES!)
// ------------------------------------------------------------

// Spline-smoothed high-poly fuselage from [radius, z] stations (nose = negative z)
function makeSmoothFuselage(controlStations, radialSegs, mat, scaleX = 1, scaleY = 1) {
  const rawPts = controlStations.map(([r, z]) => new THREE.Vector2(Math.max(0.001, r), z));
  const curve = new THREE.SplineCurve(rawPts);
  const sampled = curve.getPoints(controlStations.length * 4);
  for (const p of sampled) {
    if (p.x < 0.001) p.x = 0.001;
  }
  const geo = new THREE.LatheGeometry(sampled, radialSegs);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(scaleX, scaleY, 1);
  return mesh;
}

// True NACA cambered airfoil cross-section coordinates (normalized x in [0..1] -> [zNorm, yNorm])
function sampleAirfoilProfile(numHalf = 10, camber = 0.025) {
  const pts = [];
  // Upper surface: trailing edge (1) -> leading edge (0)
  for (let i = 0; i <= numHalf; i++) {
    const beta = (i / numHalf) * Math.PI;
    const x = 0.5 * (1 + Math.cos(beta)); // 1 -> 0, cosine-clustered near edges!
    const yt = 5 * (0.2969 * Math.sqrt(Math.max(0, x)) - 0.1260 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1015 * x * x * x * x);
    const yc = camber * 4 * x * (1 - x);
    pts.push([x, yc + yt]);
  }
  // Lower surface: leading edge (0) -> trailing edge (1)
  for (let i = 1; i <= numHalf; i++) {
    const beta = (i / numHalf) * Math.PI;
    const x = 0.5 * (1 - Math.cos(beta)); // 0 -> 1
    const yt = 5 * (0.2969 * Math.sqrt(Math.max(0, x)) - 0.1260 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1015 * x * x * x * x);
    const yc = camber * 4 * x * (1 - x);
    pts.push([x, yc - yt]);
  }
  return pts;
}

// Lofted 3D curved NACA airfoil wing from spanwise stations:
// stations = [{ x, y, zLE, chord, thickness }] (from root to tip, starboard x >= 0)
function makeAirfoilWing(stations, mat, mirrorLeft = true, camber = 0.025) {
  const profile = sampleAirfoilProfile(9, camber);
  const ringLen = profile.length;

  const buildHalf = (signX) => {
    const positions = [];
    const indices = [];

    for (const st of stations) {
      for (const [xn, yn] of profile) {
        positions.push(
          signX * st.x,
          st.y + yn * st.thickness,
          st.zLE + xn * st.chord
        );
      }
    }

    for (let s = 0; s < stations.length - 1; s++) {
      const r0 = s * ringLen;
      const r1 = (s + 1) * ringLen;
      for (let i = 0; i < ringLen - 1; i++) {
        const a = r0 + i;
        const b = r0 + i + 1;
        const c = r1 + i + 1;
        const d = r1 + i;
        if (signX > 0) {
          indices.push(a, d, b, b, d, c);
        } else {
          indices.push(a, b, d, b, c, d);
        }
      }
    }

    // Smooth closed wingtip cap
    const tipStart = (stations.length - 1) * ringLen;
    const tipCenterIdx = positions.length / 3;
    const last = stations[stations.length - 1];
    positions.push(signX * last.x, last.y, last.zLE + last.chord * 0.45);
    for (let i = 0; i < ringLen - 1; i++) {
      if (signX > 0) indices.push(tipCenterIdx, tipStart + i, tipStart + i + 1);
      else indices.push(tipCenterIdx, tipStart + i + 1, tipStart + i);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, mat);
  };

  const group = new THREE.Group();
  group.add(buildHalf(1));
  if (mirrorLeft) group.add(buildHalf(-1));
  return group;
}

// Lofted symmetrical NACA airfoil vertical tailfin from vertical stations:
// stations = [{ y, zLE, chord, thickness }]
function makeAirfoilFin(stations, mat) {
  const profile = sampleAirfoilProfile(8, 0.0);
  const ringLen = profile.length;
  const positions = [];
  const indices = [];

  for (const st of stations) {
    for (const [xn, yn] of profile) {
      positions.push(
        yn * st.thickness,
        st.y,
        st.zLE + xn * st.chord
      );
    }
  }

  for (let s = 0; s < stations.length - 1; s++) {
    const r0 = s * ringLen;
    const r1 = (s + 1) * ringLen;
    for (let i = 0; i < ringLen - 1; i++) {
      const a = r0 + i;
      const b = r0 + i + 1;
      const c = r1 + i + 1;
      const d = r1 + i;
      indices.push(a, b, d, b, c, d);
    }
  }

  const tipStart = (stations.length - 1) * ringLen;
  const tipCenterIdx = positions.length / 3;
  const last = stations[stations.length - 1];
  positions.push(0, last.y, last.zLE + last.chord * 0.45);
  for (let i = 0; i < ringLen - 1; i++) {
    indices.push(tipCenterIdx, tipStart + i + 1, tipStart + i);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

// Smooth sculpted turbofan nacelle with chrome intake lip & spinning-look fan cone
function makeTurbofanPod(radius, length, cowlingMat, lipMat, darkMat) {
  const pod = new THREE.Group();
  const cowl = makeSmoothFuselage([
    [radius * 0.88, -length * 0.5],
    [radius * 1.04, -length * 0.2],
    [radius * 1.0, length * 0.2],
    [radius * 0.82, length * 0.5]
  ], 24, cowlingMat);
  pod.add(cowl);

  const lip = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.88, radius * 0.1, 10, 24), lipMat);
  lip.position.z = -length * 0.48;
  pod.add(lip);

  const fan = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.82, radius * 0.82, 0.1, 18), darkMat);
  fan.rotation.x = Math.PI / 2;
  fan.position.z = -length * 0.36;
  pod.add(fan);

  const spinner = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.24, radius * 0.55, 14), lipMat);
  spinner.rotation.x = -Math.PI / 2;
  spinner.position.z = -length * 0.44;
  pod.add(spinner);

  const coreExh = makeSmoothFuselage([
    [radius * 0.56, length * 0.45],
    [radius * 0.46, length * 0.72],
    [radius * 0.22, length * 0.92]
  ], 16, darkMat);
  pod.add(coreExh);

  return pod;
}

// Smooth tapered propeller blades with aerodynamic spinner
function makePropeller(bladeCount, radius, bladeMat, spinnerMat) {
  const prop = new THREE.Group();
  const spinner = makeSmoothFuselage([
    [0.01, -0.58], [0.16, -0.35], [0.24, -0.08], [0.25, 0.12]
  ], 16, spinnerMat);
  prop.add(spinner);

  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.04, 0);
  bladeShape.quadraticCurveTo(-0.09, radius * 0.55, -0.05, radius);
  bladeShape.quadraticCurveTo(0, radius * 1.05, 0.05, radius);
  bladeShape.quadraticCurveTo(0.09, radius * 0.55, 0.04, 0);
  bladeShape.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.025, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1 });

  for (let i = 0; i < bladeCount; i++) {
    const holder = new THREE.Group();
    holder.rotation.z = (i / bladeCount) * Math.PI * 2;
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.position.y = 0.14;
    blade.rotation.y = 0.28;
    holder.add(blade);
    prop.add(holder);
  }
  return prop;
}

function addNavLights(root, leftPos, rightPos, tailPos) {
  const geo = new THREE.SphereGeometry(0.13, 8, 8);
  const red = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
  red.position.set(...leftPos);
  const green = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x22ff66 }));
  green.position.set(...rightPos);
  const white = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  white.position.set(...tailPos);
  root.add(red, green, white);
}

function addLandingGear(root, gearOffsets, strutLen = 1.35, dualMain = false) {
  const gearGroup = new THREE.Group();
  const strutMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, metalness: 0.85, roughness: 0.22 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.92 });
  const hubMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.78, roughness: 0.3 });

  const strutGeo = new THREE.CylinderGeometry(0.08, 0.068, strutLen, 10);
  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.22, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.24, 12);
  hubGeo.rotateZ(Math.PI / 2);

  gearOffsets.forEach(([gx, gy, gz], idx) => {
    const leg = new THREE.Group();
    const strut = new THREE.Mesh(strutGeo, strutMat);
    strut.position.y = strutLen * 0.2;
    leg.add(strut);

    const isDual = dualMain && idx > 0;
    const xs = isDual ? [-0.22, 0.22] : [0];
    for (const wx of xs) {
      const tire = new THREE.Mesh(wheelGeo, tireMat);
      tire.position.set(wx, -strutLen * 0.35, 0);
      const hub = new THREE.Mesh(hubGeo, hubMat);
      hub.position.set(wx, -strutLen * 0.35, 0);
      leg.add(tire, hub);
    }
    leg.position.set(gx, gy, gz);
    gearGroup.add(leg);
  });

  root.add(gearGroup);
  return gearGroup;
}

// ------------------------------------------------------------
// 10 HIGH-DETAIL SCULPTED AIRCRAFT MODELS
// ------------------------------------------------------------

export function buildMilitaryAircraftMesh(id) {
  // Use our custom blueprint-accurate 3D models (true 1:1 relative scale + working surfaces & bays)
  // for Fighters & Bombers: F-22 Raptor, A-10 Warthog, B-1B Lancer (replaces SR-71), and B-2 Spirit!
  const blueprintMap = {
    f22:     { fn: buildF22Blueprint,            tipX: 3.9,  tipZ: 2.3 },
    a10:     { fn: buildA10Blueprint,            tipX: 5.0,  tipZ: -0.2 },
    b1b:     { fn: buildB1BBlueprint,            tipX: 11.2, tipZ: 1.5 },
    b2:      { fn: buildB2Blueprint,             tipX: 15.0, tipZ: 6.2 },
    trainer:   { fn: buildCessnaTrainerBlueprint,  tipX: 6.1,  tipZ: -0.9 },
    cessna172: { fn: buildCessnaTrainerBlueprint,  tipX: 4.5,  tipZ: -0.6, scale: 0.92 },
    a320:      { fn: buildA320Blueprint,           tipX: 6.9,  tipZ: 1.8,  scale: 0.92 },
    b747:      { fn: buildB747Blueprint,           tipX: 11.8, tipZ: 5.7,  scale: 0.92 },
    b747f:     { fn: buildB747FreighterBlueprint,  tipX: 11.8, tipZ: 5.7,  scale: 0.92 }
  };
  if (blueprintMap[id]) {
    const bpSpec = blueprintMap[id];
    const acSpec = getAircraftSpec(id);
    const bp = bpSpec.fn();
    const root = new THREE.Group();
    const gameScale = bpSpec.scale ?? 1.45; // Preserves true proportions across fleet & fits airport gates!
    bp.group.scale.setScalar(gameScale);
    // Blueprint models rest with lowest tire at local y = 0; shift down by gearHeight so tires sit flush on tarmac!
    bp.group.position.y = -(acSpec.physics?.gearHeight ?? 1.75);
    root.add(bp.group);

    const flameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });
    for (const f of bp.afterburners || []) {
      f.material = flameMat;
    }

    const leftWingtip = new THREE.Object3D();
    const rightWingtip = new THREE.Object3D();
    leftWingtip.position.set(-bpSpec.tipX, 0.2, bpSpec.tipZ);
    rightWingtip.position.set(bpSpec.tipX, 0.2, bpSpec.tipZ);
    root.add(leftWingtip, rightWingtip);

    return {
      root,
      flames: bp.afterburners || [],
      flameMat,
      propellers: bp.props || [],
      landingGearGroup: bp.gear,
      leftWingtip,
      rightWingtip,
      controls: bp.controls || null,
      swingWings: bp.swingWings || null
    };
  }

  const root = new THREE.Group();
  const flames = [];
  const propellers = [];
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });

  const leftWingtip = new THREE.Object3D();
  const rightWingtip = new THREE.Object3D();
  let landingGearGroup;

  if (id === 'a10') {
    // =========================================================
    // A-10 THUNDERBOLT II ("WARTHOG")
    // =========================================================
    const grayMain = new THREE.MeshStandardMaterial({ map: getPanelTexture('#6b7280', 'rgba(15,23,42,0.2)', '#57606e'), roughness: 0.52, metalness: 0.34 });
    const grayDark = new THREE.MeshStandardMaterial({ map: getPanelTexture('#4b5563'), roughness: 0.55, metalness: 0.38 });
    const gunMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.38, metalness: 0.8 });
    const metalLip = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.22, metalness: 0.9 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.06, metalness: 0.92, transparent: true, opacity: 0.72 });
    const missileMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35 });
    const oliveMat = new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.6 });

    const fuselage = makeSmoothFuselage([
      [0.01, -7.4], [0.46, -6.7], [0.74, -5.2], [0.84, -2.6],
      [0.82, 1.4], [0.68, 4.1], [0.34, 5.8], [0.02, 6.4]
    ], 28, grayMain, 0.92, 1.06);
    root.add(fuselage);

    // GAU-8/A Avenger rotary cannon + barrel cluster
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 1.9, 12), gunMetal);
    cannon.rotation.x = Math.PI / 2;
    cannon.position.set(0.14, -0.35, -7.35);
    root.add(cannon);

    // Sculpted bubble canopy
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 16), canopyMat);
    canopy.scale.set(0.8, 0.76, 2.45);
    canopy.position.set(0, 0.74, -3.25);
    root.add(canopy);

    // True curved NACA airfoil straight wings with outer dihedral & decambered tips
    root.add(makeAirfoilWing([
      { x: 0.55, y: -0.22, zLE: -1.75, chord: 2.65, thickness: 0.36 },
      { x: 4.1,  y: -0.22, zLE: -1.72, chord: 2.5,  thickness: 0.31 },
      { x: 7.7,  y:  0.22, zLE: -1.55, chord: 2.05, thickness: 0.22 },
      { x: 8.15, y:  0.04, zLE: -1.45, chord: 1.85, thickness: 0.14 }
    ], grayMain, true, 0.035));

    // Forward landing gear wing fairings & under-wing Maverick missiles
    for (const sx of [-1, 1]) {
      const gearPod = makeSmoothFuselage([
        [0.01, -2.5], [0.3, -1.9], [0.34, -0.6], [0.22, 0.4], [0.01, 0.8]
      ], 16, grayDark);
      gearPod.position.set(sx * 2.55, -0.36, 0);
      root.add(gearPod);

      for (const px of [3.75, 5.15]) {
        const pylon = makeAirfoilFin([
          { y: -0.68, zLE: -1.1, chord: 1.25, thickness: 0.1 },
          { y: -0.2,  zLE: -1.25, chord: 1.5, thickness: 0.12 }
        ], gunMetal);
        pylon.position.x = sx * px;
        root.add(pylon);

        const msl = makeSmoothFuselage([
          [0.01, -1.65], [0.13, -1.3], [0.13, 0.2], [0.08, 0.35]
        ], 12, px > 4.2 ? missileMat : oliveMat);
        msl.position.set(sx * px, -0.76, -0.1);
        root.add(msl);
      }
    }

    // Twin high-mounted rear GE TF34 turbofans on airfoil pylons
    const flameGeo = new THREE.ConeGeometry(0.36, 2.6, 12);
    flameGeo.rotateX(Math.PI / 2);
    for (const sx of [-1, 1]) {
      const pylon = makeAirfoilWing([
        { x: 0.55, y: 0.45, zLE: 1.1, chord: 1.9, thickness: 0.18 },
        { x: 1.38, y: 0.92, zLE: 1.2, chord: 1.75, thickness: 0.16 }
      ], grayDark, false, 0);
      if (sx < 0) pylon.scale.x = -1;
      root.add(pylon);

      const pod = makeTurbofanPod(0.64, 3.1, grayDark, metalLip, gunMetal);
      pod.position.set(sx * 1.44, 1.08, 2.15);
      root.add(pod);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(sx * 1.44, 1.08, 5.1);
      root.add(flame);
      flames.push(flame);
    }

    // Curved NACA horizontal tailplane & twin oval H-tail fins
    root.add(makeAirfoilWing([
      { x: 0.2,  y: 0.2, zLE: 4.45, chord: 1.45, thickness: 0.18 },
      { x: 2.95, y: 0.2, zLE: 4.5,  chord: 1.35, thickness: 0.15 }
    ], grayMain, true, 0));

    for (const sx of [-2.9, 2.9]) {
      const fin = makeAirfoilFin([
        { y: -0.45, zLE: 4.5,  chord: 1.45, thickness: 0.15 },
        { y:  0.6,  zLE: 4.4,  chord: 1.5,  thickness: 0.14 },
        { y:  1.7,  zLE: 4.65, chord: 1.15, thickness: 0.11 },
        { y:  2.0,  zLE: 4.9,  chord: 0.7,  thickness: 0.08 }
      ], grayDark);
      fin.position.x = sx;
      root.add(fin);
    }

    leftWingtip.position.set(-8.1, 0.1, -0.5);
    rightWingtip.position.set(8.1, 0.1, -0.5);
    addNavLights(root, [-8.1, 0.1, -0.5], [8.1, 0.1, -0.5], [0, 0.25, 6.2]);
    landingGearGroup = addLandingGear(root, [[0.14, -1.0, -5.0], [-2.55, -1.0, -0.6], [2.55, -1.0, -0.6]], 1.45);

  } else if (id === 'b2') {
    // =========================================================
    // B-2 SPIRIT STEALTH BOMBER (TRUE LOFTED AIRFOIL FLYING WING!)
    // =========================================================
    const obsidian = new THREE.MeshStandardMaterial({ map: getPanelTexture('#1f2937', 'rgba(148,163,184,0.12)'), roughness: 0.44, metalness: 0.52 });
    const intakeDark = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55, metalness: 0.65 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.06, metalness: 0.94, transparent: true, opacity: 0.82 });

    // Authentic W-shaped sawtooth flying wing lofted with genuine thick-to-thin airfoil cross-sections!
    root.add(makeAirfoilWing([
      { x: 0.0,  y: 0.15, zLE: -5.3, chord: 6.7, thickness: 1.25 },
      { x: 1.6,  y: 0.12, zLE: -4.2, chord: 6.5, thickness: 1.05 },
      { x: 3.9,  y: 0.08, zLE: -2.6, chord: 6.4, thickness: 0.72 },
      { x: 6.8,  y: 0.04, zLE: -0.6, chord: 2.6, thickness: 0.48 },
      { x: 11.2, y: 0.0,  zLE:  2.4, chord: 1.7, thickness: 0.24 },
      { x: 11.7, y: 0.0,  zLE:  2.75, chord: 1.1, thickness: 0.12 }
    ], obsidian, true, 0.03));

    // Recessed curved stealth cockpit glazing
    const glass = new THREE.Mesh(new THREE.SphereGeometry(1.15, 22, 14), glassMat);
    glass.scale.set(1.05, 0.34, 1.35);
    glass.position.set(0, 0.74, -2.85);
    root.add(glass);

    // Sculpted dorsal S-duct engine nacelles
    const flameGeo = new THREE.ConeGeometry(0.42, 2.4, 12);
    flameGeo.rotateX(Math.PI / 2);
    for (const sx of [-2.35, 2.35]) {
      const nac = makeSmoothFuselage([
        [0.01, -2.5], [0.58, -1.8], [0.72, 0.2], [0.55, 1.8], [0.01, 2.5]
      ], 18, intakeDark, 1.15, 0.52);
      nac.position.set(sx, 0.56, 0);
      root.add(nac);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(sx, 0.4, 2.8);
      root.add(flame);
      flames.push(flame);
    }

    leftWingtip.position.set(-11.6, 0.05, 3.2);
    rightWingtip.position.set(11.6, 0.05, 3.2);
    addNavLights(root, [-11.6, 0.05, 3.2], [11.6, 0.05, 3.2], [0, 0.2, 1.4]);
    landingGearGroup = addLandingGear(root, [[0, -1.05, -3.1], [-3.6, -1.05, 0.9], [3.6, -1.05, 0.9]], 1.55, true);

  } else if (id === 'c130') {
    // =========================================================
    // C-130 HERCULES
    // =========================================================
    const cargoGray = new THREE.MeshStandardMaterial({ map: getPanelTexture('#64748b', 'rgba(15,23,42,0.16)'), roughness: 0.58, metalness: 0.28 });
    const darkGray = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.38 });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.42, metalness: 0.62 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.92 });

    const fuselage = makeSmoothFuselage([
      [0.01, -8.0], [0.56, -7.55], [1.08, -6.7], [1.36, -5.0],
      [1.38, 3.8], [1.18, 6.2], [0.64, 8.5], [0.16, 9.9]
    ], 32, cargoGray, 0.96, 1.0);
    root.add(fuselage);

    const radome = new THREE.Mesh(new THREE.SphereGeometry(0.62, 18, 14), blackMat);
    radome.scale.set(1, 0.95, 1.15);
    radome.position.set(0, -0.06, -7.45);
    root.add(radome);

    // Smooth wrap-around flight deck windshield
    const windshield = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.24, 0.42, 20, 1, true, Math.PI * 0.72, Math.PI * 0.56), glassMat);
    windshield.position.set(0, 0.58, -5.85);
    root.add(windshield);

    // Sculpted aerodynamic side gear sponsons
    for (const sx of [-1.38, 1.38]) {
      const sponson = makeSmoothFuselage([
        [0.01, -2.5], [0.44, -1.6], [0.48, 1.6], [0.01, 2.7]
      ], 18, darkGray, 0.85, 1.0);
      sponson.position.set(sx, -0.78, 0.35);
      root.add(sponson);
    }

    // High-mounted NACA airfoil tapered wings
    root.add(makeAirfoilWing([
      { x: 0.4, y: 1.22, zLE: -1.75, chord: 3.1, thickness: 0.44 },
      { x: 4.5, y: 1.2,  zLE: -1.6,  chord: 2.7, thickness: 0.34 },
      { x: 9.5, y: 1.12, zLE: -1.05, chord: 1.65, thickness: 0.2 }
    ], cargoGray, true, 0.03));

    // 4 sculpted Allison T56 turboprop nacelles + spinning 4-blade props
    const flameGeo = new THREE.ConeGeometry(0.24, 1.8, 10);
    flameGeo.rotateX(Math.PI / 2);
    for (const sx of [-6.1, -3.1, 3.1, 6.1]) {
      const nac = makeSmoothFuselage([
        [0.24, -2.85], [0.42, -2.1], [0.4, -0.4], [0.22, 0.5]
      ], 18, darkGray);
      nac.position.set(sx, 0.92, 0);
      root.add(nac);

      const prop = makePropeller(4, 1.45, blackMat, darkGray);
      prop.position.set(sx, 0.92, -2.85);
      root.add(prop);
      propellers.push(prop);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(sx, 0.92, 0.7);
      root.add(flame);
      flames.push(flame);
    }

    // Signature C-130 airfoil vertical tailfin with dorsal fillet + horizontal stabilizers
    const vTail = makeAirfoilFin([
      { y: 0.85, zLE: 4.3, chord: 5.2, thickness: 0.28 },
      { y: 1.8,  zLE: 6.7, chord: 2.9, thickness: 0.24 },
      { y: 5.5,  zLE: 7.8, chord: 1.55, thickness: 0.14 }
    ], cargoGray);
    root.add(vTail);

    root.add(makeAirfoilWing([
      { x: 0.2, y: 0.95, zLE: 7.6, chord: 1.9, thickness: 0.22 },
      { x: 3.9, y: 0.95, zLE: 8.0, chord: 1.05, thickness: 0.12 }
    ], cargoGray, true, 0));

    leftWingtip.position.set(-9.5, 1.12, -0.2);
    rightWingtip.position.set(9.5, 1.12, -0.2);
    addNavLights(root, [-9.5, 1.12, -0.2], [9.5, 1.12, -0.2], [0, 5.5, 9.3]);
    landingGearGroup = addLandingGear(root, [[0, -1.35, -5.6], [-1.75, -1.35, 0.5], [1.75, -1.35, 0.5]], 1.6, true);

  } else if (id === 'b747' || id === 'a320') {
    // =========================================================
    // BOEING 747-400 / AIRBUS A320neo (ULTRA-SMOOTH AIRLINERS!)
    // =========================================================
    const is747 = id === 'b747';
    const fuselageMat = new THREE.MeshStandardMaterial({
      map: getAirlinerTexture(is747 ? '#1e3a8a' : '#0284c7', '#f59e0b'),
      roughness: 0.22,
      metalness: 0.36
    });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.22, metalness: 0.34 });
    const wingMat = new THREE.MeshStandardMaterial({ map: getPanelTexture('#cbd5e1', 'rgba(71,85,105,0.16)'), roughness: 0.3, metalness: 0.5 });
    const liveryBlue = new THREE.MeshStandardMaterial({ color: is747 ? 0x1e3a8a : 0x0284c7, roughness: 0.24, metalness: 0.42 });
    const silverLip = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.15, metalness: 0.94 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.72 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.06, metalness: 0.94 });

    const rF = is747 ? 1.48 : 1.08;
    const halfL = is747 ? 9.8 : 7.6;

    // 32-segment spline-smoothed fuselage with procedural windows & airline cheatline!
    const fuselage = makeSmoothFuselage([
      [0.01, -halfL - 2.2], [rF * 0.48, -halfL - 1.55], [rF * 0.88, -halfL - 0.55],
      [rF, -halfL + 1.2], [rF, halfL - 1.5], [rF * 0.72, halfL + 1.0],
      [rF * 0.26, halfL + 2.8], [0.02, halfL + 3.5]
    ], 32, fuselageMat, 0.96, 1.03);
    root.add(fuselage);

    // Smoothly faired 747 upper-deck hump
    if (is747) {
      const hump = makeSmoothFuselage([
        [0.01, -9.25], [0.74, -8.55], [1.1, -7.2], [1.14, -3.5], [0.76, -1.2], [0.01, 0.6]
      ], 26, whiteMat, 0.86, 0.82);
      hump.position.set(0, 1.02, 0);
      root.add(hump);
    }

    // Curved wrap-around flight deck windshield
    const deckR = is747 ? 0.98 : rF * 0.94;
    const cockpit = new THREE.Mesh(
      new THREE.CylinderGeometry(deckR * 0.95, deckR * 1.02, 0.34, 24, 1, true, Math.PI * 0.72, Math.PI * 0.56),
      glassMat
    );
    cockpit.position.set(0, is747 ? 1.52 : 0.44, is747 ? -8.15 : -halfL - 0.32);
    root.add(cockpit);

    // Swept dihedral NACA airfoil wings
    const span = is747 ? 11.6 : 8.8;
    root.add(makeAirfoilWing([
      { x: 0.75, y: -0.45, zLE: -2.6, chord: is747 ? 4.8 : 3.6, thickness: is747 ? 0.52 : 0.4 },
      { x: span * 0.45, y: -0.1, zLE: -0.5, chord: is747 ? 3.1 : 2.3, thickness: is747 ? 0.32 : 0.26 },
      { x: span, y: 0.45, zLE: 2.25, chord: 1.15, thickness: 0.14 }
    ], wingMat, true, 0.03));

    // Curved wingtip winglets / sharklets
    for (const sx of [-1, 1]) {
      const wl = makeAirfoilFin([
        { y: 0.0, zLE: 2.25, chord: 1.15, thickness: 0.12 },
        { y: is747 ? 1.25 : 1.15, zLE: 2.85, chord: 0.55, thickness: 0.07 }
      ], liveryBlue);
      wl.position.set(sx * span, 0.42, 0);
      wl.rotation.z = -sx * 0.28;
      root.add(wl);
    }

    // Detailed under-wing turbofans on streamlined airfoil pylons
    const engXs = is747 ? [-6.8, -3.5, 3.5, 6.8] : [-3.5, 3.5];
    const flameGeo = new THREE.ConeGeometry(0.3, 2.0, 10);
    flameGeo.rotateX(Math.PI / 2);

    for (const ex of engXs) {
      const ez = Math.abs(ex) * 0.36 - 1.5;
      const ey = -0.92 + Math.abs(ex) * 0.075;
      const pylon = makeAirfoilFin([
        { y: ey + 0.2, zLE: ez - 0.5, chord: 2.1, thickness: 0.2 },
        { y: ey + 0.85, zLE: ez - 0.1, chord: 2.0, thickness: 0.22 }
      ], wingMat);
      pylon.position.x = ex;
      root.add(pylon);

      const pod = makeTurbofanPod(is747 ? 0.6 : 0.66, 2.4, whiteMat, silverLip, darkMat);
      pod.position.set(ex, ey, ez);
      root.add(pod);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(ex, ey, ez + 2.15);
      root.add(flame);
      flames.push(flame);
    }

    // Swept airfoil vertical tailfin & horizontal stabilizers
    const vTail = makeAirfoilFin([
      { y: rF * 0.7, zLE: halfL - 1.8, chord: 4.3, thickness: 0.28 },
      { y: rF * 0.7 + (is747 ? 5.2 : 3.9), zLE: halfL + 1.5, chord: 1.55, thickness: 0.12 }
    ], liveryBlue);
    root.add(vTail);

    root.add(makeAirfoilWing([
      { x: 0.3, y: 0.38, zLE: halfL + 0.4, chord: 2.1, thickness: 0.22 },
      { x: is747 ? 4.4 : 3.3, y: 0.62, zLE: halfL + 1.9, chord: 0.85, thickness: 0.1 }
    ], wingMat, true, 0));

    leftWingtip.position.set(-span, 0.45, 2.6);
    rightWingtip.position.set(span, 0.45, 2.6);
    addNavLights(root, [-span, 0.45, 2.6], [span, 0.45, 2.6], [0, 0.45, halfL + 3.4]);
    landingGearGroup = addLandingGear(root, [[0, -1.5, -halfL * 0.72], [-2.8, -1.5, 0.7], [2.8, -1.5, 0.7]], 1.75, true);

  } else if (id === 'concorde') {
    // =========================================================
    // CONCORDE SST (CURVED OGIVAL DELTA + SCULPTED DROOP SNOOT)
    // =========================================================
    const fuselageMat = new THREE.MeshStandardMaterial({ map: getAirlinerTexture('#dc2626', '#1e3a8a'), roughness: 0.18, metalness: 0.38 });
    const whiteMat = new THREE.MeshStandardMaterial({ map: getPanelTexture('#f8fafc', 'rgba(100,116,139,0.14)'), roughness: 0.2, metalness: 0.36 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.26, metalness: 0.4 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.76 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.06, metalness: 0.94 });

    const fuselage = makeSmoothFuselage([
      [0.01, -13.8], [0.22, -11.6], [0.56, -8.8], [0.7, -5.4],
      [0.72, 5.5], [0.46, 8.2], [0.06, 10.8]
    ], 32, fuselageMat, 0.92, 1.04);
    root.add(fuselage);

    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.64, 0.26, 20, 1, true, Math.PI * 0.74, Math.PI * 0.52),
      glassMat
    );
    visor.position.set(0, 0.32, -8.35);
    root.add(visor);

    // Smooth S-curved Ogival Delta Wing lofted with true supersonic airfoil thickness!
    root.add(makeAirfoilWing([
      { x: 0.48, y: -0.18, zLE: -5.6, chord: 12.6, thickness: 0.34 },
      { x: 1.5,  y: -0.18, zLE: -1.8, chord: 8.8,  thickness: 0.28 },
      { x: 2.9,  y: -0.18, zLE:  1.8, chord: 5.2,  thickness: 0.22 },
      { x: 4.8,  y: -0.16, zLE:  4.2, chord: 2.9,  thickness: 0.16 },
      { x: 6.2,  y: -0.12, zLE:  5.8, chord: 1.4,  thickness: 0.1 }
    ], whiteMat, true, 0.012));

    // Tall swept airfoil vertical tailfin
    const vTail = makeAirfoilFin([
      { y: 0.48, zLE: 4.5, chord: 4.6, thickness: 0.2 },
      { y: 4.2,  zLE: 8.1, chord: 1.35, thickness: 0.09 }
    ], redMat);
    root.add(vTail);

    // Paired Olympus 593 under-wing engine boxes
    const flameGeo = new THREE.ConeGeometry(0.32, 4.4, 12);
    flameGeo.rotateX(Math.PI / 2);
    for (const pairX of [-2.15, 2.15]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.58, 3.8), darkMat);
      box.position.set(pairX, -0.5, 5.4);
      root.add(box);
      for (const offset of [-0.36, 0.36]) {
        const flame = new THREE.Mesh(flameGeo, flameMat);
        flame.position.set(pairX + offset, -0.5, 9.4);
        root.add(flame);
        flames.push(flame);
      }
    }

    leftWingtip.position.set(-6.2, -0.12, 7.1);
    rightWingtip.position.set(6.2, -0.12, 7.1);
    addNavLights(root, [-6.2, -0.12, 7.1], [6.2, -0.12, 7.1], [0, 0.15, 10.6]);
    landingGearGroup = addLandingGear(root, [[0, -1.25, -6.5], [-2.2, -1.25, 2.6], [2.2, -1.25, 2.6]], 1.6, true);

  } else if (id === 'extra330') {
    // =========================================================
    // EXTRA 330SC AEROBATIC STUNT PLANE
    // =========================================================
    const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.2, metalness: 0.45 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.22, metalness: 0.35 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.22, metalness: 0.62 });
    const carbonMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3, metalness: 0.78 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.05, metalness: 0.94, transparent: true, opacity: 0.76 });

    const fuselage = makeSmoothFuselage([
      [0.24, -4.65], [0.56, -4.1], [0.6, -1.1], [0.52, 1.4], [0.22, 3.8], [0.05, 4.35]
    ], 26, redMat, 0.9, 1.05);
    root.add(fuselage);

    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.48, 22, 16), canopyMat);
    canopy.scale.set(0.84, 0.78, 2.5);
    canopy.position.set(0, 0.52, -0.2);
    root.add(canopy);

    // True symmetrical NACA stunt wings
    root.add(makeAirfoilWing([
      { x: 0.4, y: 0.02, zLE: -2.4, chord: 2.1, thickness: 0.24 },
      { x: 4.95, y: 0.02, zLE: -1.9, chord: 1.15, thickness: 0.13 }
    ], whiteMat, true, 0));

    const vTail = makeAirfoilFin([
      { y: 0.18, zLE: 2.6, chord: 1.75, thickness: 0.14 },
      { y: 2.0,  zLE: 3.4, chord: 0.8,  thickness: 0.08 }
    ], goldMat);
    root.add(vTail);

    root.add(makeAirfoilWing([
      { x: 0.15, y: 0.1, zLE: 3.0, chord: 1.1, thickness: 0.12 },
      { x: 2.0,  y: 0.1, zLE: 3.2, chord: 0.7, thickness: 0.08 }
    ], redMat, true, 0));

    const prop = makePropeller(3, 1.38, carbonMat, goldMat);
    prop.position.set(0, 0, -4.7);
    root.add(prop);
    propellers.push(prop);

    leftWingtip.position.set(-4.95, 0.02, -1.2);
    rightWingtip.position.set(4.95, 0.02, -1.2);
    addNavLights(root, [-4.95, 0.02, -1.2], [4.95, 0.02, -1.2], [0, 0.25, 4.3]);
    landingGearGroup = addLandingGear(root, [[0, -0.82, 3.6], [-1.35, -0.82, -1.6], [1.35, -0.82, -1.6]], 1.2);

  } else if (id === 'stuntjet') {
    // =========================================================
    // L-39 ALBATROS AEROBATIC STUNT JET
    // =========================================================
    const navyMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.22, metalness: 0.62 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.22, metalness: 0.48 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.2, metalness: 0.68 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.38, metalness: 0.78 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.05, metalness: 0.94, transparent: true, opacity: 0.78 });

    const fuselage = makeSmoothFuselage([
      [0.01, -6.3], [0.34, -5.2], [0.6, -2.9], [0.66, 0.5],
      [0.54, 3.5], [0.38, 4.85]
    ], 28, navyMat, 0.94, 1.0);
    root.add(fuselage);

    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.5, 22, 16), canopyMat);
    canopy.scale.set(0.82, 0.72, 3.15);
    canopy.position.set(0, 0.56, -2.0);
    root.add(canopy);

    for (const sx of [-0.72, 0.72]) {
      const intake = makeSmoothFuselage([
        [0.24, -1.7], [0.34, -0.8], [0.3, 0.5], [0.05, 1.3]
      ], 16, redMat);
      intake.position.set(sx, 0.14, 0);
      root.add(intake);
    }

    root.add(makeAirfoilWing([
      { x: 0.5, y: -0.15, zLE: -1.0, chord: 2.35, thickness: 0.24 },
      { x: 4.75, y: -0.05, zLE: -0.4, chord: 1.15, thickness: 0.13 }
    ], redMat, true, 0.02));

    for (const sx of [-4.8, 4.8]) {
      const tipTank = makeSmoothFuselage([
        [0.01, -1.3], [0.22, -0.75], [0.24, 0.55], [0.01, 1.2]
      ], 16, goldMat);
      tipTank.position.set(sx, -0.05, 0.15);
      root.add(tipTank);
    }

    const vTail = makeAirfoilFin([
      { y: 0.35, zLE: 2.5, chord: 2.3, thickness: 0.15 },
      { y: 2.5,  zLE: 3.9, chord: 0.95, thickness: 0.09 }
    ], goldMat);
    root.add(vTail);

    root.add(makeAirfoilWing([
      { x: 0.2, y: 0.08, zLE: 3.35, chord: 1.25, thickness: 0.13 },
      { x: 2.15, y: 0.08, zLE: 4.05, chord: 0.65, thickness: 0.08 }
    ], redMat, true, 0));

    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.6, 16), darkMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(0, 0, 4.9);
    root.add(nozzle);

    const flameGeo = new THREE.ConeGeometry(0.34, 3.6, 12);
    flameGeo.rotateX(Math.PI / 2);
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(0, 0, 6.9);
    root.add(flame);
    flames.push(flame);

    leftWingtip.position.set(-4.85, -0.05, 0.5);
    rightWingtip.position.set(4.85, -0.05, 0.5);
    addNavLights(root, [-4.85, -0.05, 0.1], [4.85, -0.05, 0.1], [0, 2.5, 4.8]);
    landingGearGroup = addLandingGear(root, [[0, -0.88, -4.1], [-1.5, -0.88, 0.6], [1.5, -0.88, 0.6]], 1.25);

  } else {
    // =========================================================
    // F-22 RAPTOR (SLEEK STEALTH AIR SUPERIORITY FIGHTER)
    // =========================================================
    const raptorLight = new THREE.MeshStandardMaterial({
      map: getPanelTexture('#64748b', 'rgba(15,23,42,0.2)', '#475569'),
      roughness: 0.3,
      metalness: 0.68
    });
    const raptorDark = new THREE.MeshStandardMaterial({
      map: getPanelTexture('#334155', 'rgba(15,23,42,0.22)'),
      roughness: 0.34,
      metalness: 0.72
    });
    const darkNozzle = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.35, metalness: 0.88 });
    const goldCanopy = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.05, metalness: 0.96, transparent: true, opacity: 0.76 });

    // Smooth blended stealth chine fuselage
    const fuselage = makeSmoothFuselage([
      [0.01, -8.0], [0.44, -6.3], [0.82, -4.0], [1.08, -1.2],
      [1.16, 2.2], [1.02, 4.2], [0.78, 4.9]
    ], 28, raptorLight, 1.28, 0.56);
    root.add(fuselage);

    // Sculpted blended DSI side air intakes
    for (const sx of [-1, 1]) {
      const intake = makeSmoothFuselage([
        [0.42, -2.9], [0.56, -1.5], [0.52, 1.6], [0.32, 3.6]
      ], 16, raptorDark, 0.85, 0.72);
      intake.position.set(sx * 1.05, -0.02, 0);
      root.add(intake);
    }

    // Frameless gold-iridescent stealth bubble canopy
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 16), goldCanopy);
    canopy.scale.set(0.84, 0.64, 2.8);
    canopy.position.set(0, 0.55, -2.5);
    root.add(canopy);

    // Cropped diamond stealth NACA airfoil main wings
    root.add(makeAirfoilWing([
      { x: 0.85, y: 0.02, zLE: -2.0, chord: 5.0, thickness: 0.28 },
      { x: 3.4,  y: 0.02, zLE: -0.2, chord: 3.2, thickness: 0.2 },
      { x: 6.15, y: 0.0,  zLE:  1.5, chord: 1.25, thickness: 0.1 }
    ], raptorLight, true, 0.015));

    // Twin 28° outward-canted airfoil vertical stabilizers
    for (const sx of [-1, 1]) {
      const vTail = makeAirfoilFin([
        { y: 0.0, zLE: 2.1, chord: 2.4, thickness: 0.15 },
        { y: 2.2, zLE: 3.4, chord: 1.15, thickness: 0.08 }
      ], raptorDark);
      vTail.position.set(sx * 1.12, 0.3, 0);
      vTail.rotation.z = -sx * 0.42;
      root.add(vTail);
    }

    // Trapezoidal all-moving airfoil stabilators
    root.add(makeAirfoilWing([
      { x: 0.85, y: 0.02, zLE: 2.95, chord: 1.65, thickness: 0.14 },
      { x: 3.25, y: 0.0,  zLE: 4.1,  chord: 0.8,  thickness: 0.08 }
    ], raptorDark, true, 0));

    // Twin 2D thrust-vectoring nozzles + glowing afterburners
    const flameGeo = new THREE.ConeGeometry(0.36, 3.9, 14);
    flameGeo.rotateX(Math.PI / 2);
    for (const side of [-0.54, 0.54]) {
      const nozzle = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.38, 0.92), darkNozzle);
      nozzle.position.set(side, -0.02, 4.78);
      root.add(nozzle);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(side, -0.02, 6.95);
      root.add(flame);
      flames.push(flame);
    }

    leftWingtip.position.set(-6.15, 0.0, 2.1);
    rightWingtip.position.set(6.15, 0.0, 2.1);
    addNavLights(root, [-6.15, 0.0, 2.1], [6.15, 0.0, 2.1], [0, 0.15, 4.9]);
    landingGearGroup = addLandingGear(root, [[0, -0.92, -4.4], [-1.7, -0.92, 1.2], [1.7, -0.92, 1.2]], 1.35);
  }

  root.add(leftWingtip);
  root.add(rightWingtip);

  // Tag dynamic flight attachments so they remain visible when a high-detail GLB model swaps in
  leftWingtip.userData.keepWithGLB = true;
  rightWingtip.userData.keepWithGLB = true;
  if (landingGearGroup) landingGearGroup.userData.keepWithGLB = true;
  for (const f of flames) f.userData.keepWithGLB = true;

  // Asynchronously upgrade to real hand-modeled 3D GLB mesh if available locally!
  loadRealGLBIntoGroup(id, root);

  return {
    root,
    flames,
    flameMat,
    propellers,
    landingGearGroup,
    leftWingtip,
    rightWingtip
  };
}
