import * as THREE from 'three';

/**
 * Custom Blueprint-Accurate 3D Military Aircraft Models
 * Smooth Sculpted + True 1:1 Relative Scale (0.40 units/meter)
 * Includes:
 *  - Cockpit interiors (ejection seats, glowing MFDs, HUD combiner, stick/yoke)
 *  - Working hinged Ailerons, Flaps, and A-10 Split Decelerons
 *  - Working Bomb Bay Doors (F-22, B-1B, B-2) with internal ordnance & C-130 Rear Cargo Ramp/Door + hold
 *
 * Coordinate convention (matching OCULUS WING):
 *   -Z = Forward (Nose), +Z = Aft (Tail), +Y = Up, +X = Right (Starboard)
 */

const _texCache = new Map();

function getPanelTexture(baseHex, accentHex, style = 'plain') {
  const key = `${baseHex}_${accentHex}_${style}`;
  if (_texCache.has(key)) return _texCache.get(key);

  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  if (style === 'mod-eagle') {
    ctx.fillStyle = accentHex;
    ctx.globalAlpha = 0.52;
    ctx.beginPath();
    ctx.moveTo(0, 80); ctx.lineTo(220, 40); ctx.lineTo(310, 210); ctx.lineTo(140, 320); ctx.lineTo(0, 240);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(320, 290); ctx.lineTo(512, 230); ctx.lineTo(512, 460); ctx.lineTo(280, 490);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1.0;
  } else if (style === 'ram') {
    ctx.fillStyle = accentHex;
    ctx.globalAlpha = 0.22;
    for (let i = 0; i < 18; i++) {
      ctx.fillRect((i * 73) % 480, (i * 119) % 480, 72, 48);
    }
    ctx.globalAlpha = 1.0;
  }

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.20)';
  ctx.lineWidth = 1.1;
  for (let x = 0; x <= 512; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
  }
  for (let y = 0; y <= 512; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let y = 32; y <= 512; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  _texCache.set(key, tex);
  return tex;
}

function _catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1) +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

function subdivideStations(stations, subSteps = 3) {
  if (stations.length < 3 || subSteps <= 1) return stations;
  const out = [];
  const n = stations.length;
  for (let i = 0; i < n - 1; i++) {
    const s0 = stations[Math.max(0, i - 1)];
    const s1 = stations[i];
    const s2 = stations[i + 1];
    const s3 = stations[Math.min(n - 1, i + 2)];
    for (let k = 0; k < subSteps; k++) {
      const t = k / subSteps;
      out.push({
        z: _catmull(s0.z, s1.z, s2.z, s3.z, t),
        y: _catmull(s0.y || 0, s1.y || 0, s2.y || 0, s3.y || 0, t),
        rx: Math.max(0.002, _catmull(s0.rx, s1.rx, s2.rx, s3.rx, t)),
        ry: Math.max(0.002, _catmull(s0.ry, s1.ry, s2.ry, s3.ry, t)),
        chine: THREE.MathUtils.lerp(s1.chine || 0, s2.chine || 0, t),
        flatBottom: THREE.MathUtils.lerp(s1.flatBottom || 0, s2.flatBottom || 0, t),
        flatTop: THREE.MathUtils.lerp(s1.flatTop || 0, s2.flatTop || 0, t)
      });
    }
  }
  out.push(stations[n - 1]);
  return out;
}

function createLoftedFuselage(rawStations, radialSegs = 36, material, subSteps = 3, skipQuad = null) {
  const stations = subdivideStations(rawStations, subSteps);
  const rings = stations.length;
  const cols = radialSegs + 1;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < rings; i++) {
    const s = stations[i];
    const v = i / (rings - 1);
    const rx = Math.max(0.002, s.rx);
    const ry = Math.max(0.002, s.ry);
    const chine = s.chine || 0;
    const flatBottom = s.flatBottom || 0;
    const flatTop = s.flatTop || 0;

    for (let j = 0; j < cols; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      let cx = Math.cos(theta);
      let cy = Math.sin(theta);

      if (chine > 0) {
        const sidePow = 1 - chine * 0.42;
        cx = Math.sign(cx) * Math.pow(Math.abs(cx), sidePow);
        if (cy < 0) cy *= (1 - chine * 0.34);
      }
      if (flatBottom > 0 && cy < -0.22) {
        cy = THREE.MathUtils.lerp(cy, -0.56, flatBottom * ((-cy - 0.22) / 0.78));
      }
      if (flatTop > 0 && cy > 0.35) {
        cy = THREE.MathUtils.lerp(cy, 0.72, flatTop * ((cy - 0.35) / 0.65));
      }

      positions.push(cx * rx, (s.y || 0) + cy * ry, s.z);
      uvs.push(u * 2, v * 4);
    }
  }

  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      if (skipQuad) {
        const mx = (positions[a * 3] + positions[b * 3] + positions[c * 3] + positions[d * 3]) * 0.25;
        const my = (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1] + positions[d * 3 + 1]) * 0.25;
        const mz = (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2] + positions[d * 3 + 2]) * 0.25;
        if (skipQuad(mx, my, mz)) continue;
      }
      indices.push(a, d, b, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

function createAirfoilWing(sections, material) {
  const profile = [
    [0.00,  0.000], [0.02,  0.190], [0.06,  0.340], [0.14,  0.465],
    [0.26,  0.525], [0.42,  0.485], [0.60,  0.375], [0.78,  0.220],
    [0.92,  0.085], [1.00,  0.000], [0.90, -0.055], [0.72, -0.145],
    [0.50, -0.225], [0.28, -0.275], [0.12, -0.250], [0.04, -0.175],
    [0.01, -0.095], [0.00,  0.000]
  ];

  const last = sections[sections.length - 1];
  const tipCapSec = {
    x: last.x + Math.max(0.03, last.thick * 0.22),
    y: last.y,
    zLead: last.zLead + (last.zTrail - last.zLead) * 0.08,
    zTrail: last.zTrail - (last.zTrail - last.zLead) * 0.05,
    thick: last.thick * 0.12
  };
  const allSecs = [...sections, tipCapSec];

  const pCount = profile.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < allSecs.length; i++) {
    const s = allSecs[i];
    const chord = Math.max(0.03, s.zTrail - s.zLead);
    const v = i / Math.max(1, allSecs.length - 1);
    for (let j = 0; j < pCount; j++) {
      const [pu, py] = profile[j];
      positions.push(s.x, s.y + py * s.thick, s.zLead + pu * chord);
      uvs.push(pu, v);
    }
  }

  for (let i = 0; i < allSecs.length - 1; i++) {
    for (let j = 0; j < pCount - 1; j++) {
      const a = i * pCount + j;
      const b = (i + 1) * pCount + j;
      const c = (i + 1) * pCount + (j + 1);
      const d = i * pCount + (j + 1);
      indices.push(a, d, b, b, d, c);
    }
  }

  const tipCenterIdx = positions.length / 3;
  positions.push(tipCapSec.x, tipCapSec.y, (tipCapSec.zLead + tipCapSec.zTrail) * 0.5);
  uvs.push(0.5, 1);
  const tipBase = (allSecs.length - 1) * pCount;
  for (let j = 0; j < pCount - 1; j++) {
    indices.push(tipCenterIdx, tipBase + j, tipBase + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

function createAirfoilFin(sections, material) {
  const profile = [
    [0.00,  0.000], [0.04,  0.220], [0.14,  0.395], [0.32,  0.500],
    [0.55,  0.425], [0.78,  0.245], [0.94,  0.080], [1.00,  0.000],
    [0.94, -0.080], [0.78, -0.245], [0.55, -0.425], [0.32, -0.500],
    [0.14, -0.395], [0.04, -0.220], [0.00,  0.000]
  ];
  const last = sections[sections.length - 1];
  const tipCap = {
    y: last.y + Math.max(0.02, last.thick * 0.25),
    zLead: last.zLead + (last.zTrail - last.zLead) * 0.06,
    zTrail: last.zTrail - (last.zTrail - last.zLead) * 0.04,
    thick: last.thick * 0.14
  };
  const allSecs = [...sections, tipCap];

  const pCount = profile.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < allSecs.length; i++) {
    const s = allSecs[i];
    const chord = Math.max(0.03, s.zTrail - s.zLead);
    const v = i / Math.max(1, allSecs.length - 1);
    for (let j = 0; j < pCount; j++) {
      const [pu, px] = profile[j];
      positions.push(px * s.thick, s.y, s.zLead + pu * chord);
      uvs.push(pu, v);
    }
  }

  for (let i = 0; i < allSecs.length - 1; i++) {
    for (let j = 0; j < pCount - 1; j++) {
      const a = i * pCount + j;
      const b = (i + 1) * pCount + j;
      const c = (i + 1) * pCount + (j + 1);
      const d = i * pCount + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const tipIdx = positions.length / 3;
  positions.push(0, tipCap.y, (tipCap.zLead + tipCap.zTrail) * 0.5);
  uvs.push(0.5, 1);
  const tipBase = (allSecs.length - 1) * pCount;
  for (let j = 0; j < pCount - 1; j++) {
    indices.push(tipIdx, tipBase + j + 1, tipBase + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

/**
 * Creates a detailed cockpit interior (seats, headrest, glowing MFD screens, HUD glass, stick)
 * visible right through the semi-transparent canopy/windshield!
 */
function createCockpitInterior({ x = 0, y = 0, z = 0, scale = 1, dual = false, hasHUD = true }) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(scale);

  const tubMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.78 });
  const headrestMat = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.65 });
  const mfdCyan = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const mfdGreen = new THREE.MeshBasicMaterial({ color: 0x34d399 });
  const hudMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.45, side: THREE.DoubleSide });
  const stickMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });

  const width = dual ? 0.82 : 0.40;
  // Dark cockpit tub floor & side consoles
  const tub = new THREE.Mesh(new THREE.BoxGeometry(width, 0.08, 1.15), tubMat);
  tub.position.set(0, -0.04, 0.05);
  g.add(tub);

  // Instrument glare shield + glowing MFD displays
  const dash = new THREE.Mesh(new THREE.BoxGeometry(width * 0.94, 0.16, 0.24), tubMat);
  dash.position.set(0, 0.08, -0.42);
  g.add(dash);

  const mfdCount = dual ? 4 : 3;
  for (let i = 0; i < mfdCount; i++) {
    const mx = ((i / (mfdCount - 1)) - 0.5) * (width * 0.72);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.085), i % 2 === 0 ? mfdGreen : mfdCyan);
    scr.position.set(mx, 0.09, -0.295);
    scr.rotation.x = -0.22;
    g.add(scr);
  }

  // Ejection seat(s) + control stick(s)
  const seatXs = dual ? [-0.21, 0.21] : [0];
  for (const sx of seatXs) {
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.28), seatMat);
    seatBase.position.set(sx, 0.03, 0.12);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.34, 0.07), seatMat);
    seatBack.position.set(sx, 0.20, 0.25);
    seatBack.rotation.x = -0.18;
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.09), headrestMat);
    headrest.position.set(sx, 0.39, 0.27);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.18, 8), stickMat);
    stick.position.set(sx, 0.11, -0.10);
    stick.rotation.x = 0.18;
    g.add(seatBase, seatBack, headrest, stick);

    if (hasHUD) {
      const hud = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.11), hudMat);
      hud.position.set(sx, 0.22, -0.36);
      hud.rotation.x = -0.52;
      g.add(hud);
    }
  }
  return g;
}

/**
 * Creates a pair of hinged trailing-edge control surfaces (flaps or ailerons)
 * that pivot cleanly around their exact wing hinge line!
 */
function createControlSurfacePair({
  xIn, xOut, yIn, yOut, zHingeIn, zHingeOut, chordIn, chordOut, thick, material
}) {
  const buildOne = (side) => {
    const pIn = new THREE.Vector3(side * xIn, yIn, zHingeIn);
    const pOut = new THREE.Vector3(side * xOut, yOut, zHingeOut);
    const mid = pIn.clone().add(pOut).multiplyScalar(0.5);
    const span = pIn.distanceTo(pOut);
    const sweepY = Math.atan2(pOut.z - pIn.z, Math.abs(pOut.x - pIn.x)) * (side > 0 ? -1 : 1);
    const dihedralZ = Math.atan2(pOut.y - pIn.y, Math.abs(pOut.x - pIn.x)) * side;

    const pivot = new THREE.Group();
    pivot.position.copy(mid);
    pivot.rotation.order = 'YXZ';
    pivot.rotation.y = sweepY;
    pivot.rotation.z = dihedralZ;

    const avgChord = (chordIn + chordOut) * 0.5;
    const surf = new THREE.Mesh(new THREE.BoxGeometry(span, thick, avgChord), material);
    // Offset aft of hinge line so rotating pivot.rotation.x deflects trailing edge up/down cleanly!
    surf.position.set(0, 0, avgChord * 0.5);
    pivot.add(surf);
    return pivot;
  };

  return { left: buildOne(-1), right: buildOne(1) };
}

/**
 * Creates a recessed ventral internal weapons / bomb bay with twin outward-swinging doors
 * and visible internal ordnance (missiles or rotary JDAM bombs)!
 */
function createInternalWeaponsBay({ y, zCenter, width, length, depth, doorMat, ordnanceType = 'bombs' }) {
  const group = new THREE.Group();
  group.position.set(0, y, zCenter);

  const cavityMat = new THREE.MeshStandardMaterial({ color: 0x0b1120, roughness: 0.9, side: THREE.DoubleSide });
  const ordnanceMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.5 });
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const missileMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.3 });

  // Dark recessed bay aperture flush on the outer belly skin (never occluded by fuselage!)
  const bayRim = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.94, length * 0.94), cavityMat);
  bayRim.rotation.x = Math.PI / 2;
  bayRim.position.y = -0.015;
  group.add(bayRim);

  // Subtle interior bay light strip so ordnance gleams when doors swing open
  const bayLight = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 0.4, length * 0.72),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
  );
  bayLight.rotation.x = Math.PI / 2;
  bayLight.position.y = -0.018;
  bayLight.visible = false;
  group.add(bayLight);

  // Visible internal ordnance on extending trapeze/rotary rack (drops cleanly into view as doors open!)
  const bayInterior = new THREE.Group();
  if (ordnanceType === 'missiles') {
    for (const mx of [-width * 0.26, 0, width * 0.26]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, length * 0.78, 12), missileMat);
      m.rotation.x = Math.PI / 2;
      m.position.set(mx, 0, 0);
      bayInterior.add(m);
    }
  } else {
    const cols = [-width * 0.24, width * 0.24];
    const rows = [-length * 0.24, length * 0.24];
    for (const bx of cols) {
      for (const bz of rows) {
        const bomb = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.115, length * 0.38, 14), ordnanceMat);
        bomb.rotation.x = Math.PI / 2;
        bomb.position.set(bx, 0, bz);
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.118, 0.10, 14), stripeMat);
        band.rotation.x = Math.PI / 2;
        band.position.set(bx, 0, bz - length * 0.11);
        bayInterior.add(bomb, band);
      }
    }
  }
  bayInterior.visible = false;
  group.add(bayInterior);

  // Twin hinged ventral bay doors
  const doorW = width * 0.5;
  const leftPivot = new THREE.Group();
  leftPivot.position.set(-doorW, -0.02, 0);
  const leftDoor = new THREE.Mesh(new THREE.BoxGeometry(doorW, 0.04, length), doorMat);
  leftDoor.position.set(doorW * 0.5, -0.01, 0);
  leftPivot.add(leftDoor);

  const rightPivot = new THREE.Group();
  rightPivot.position.set(doorW, -0.02, 0);
  const rightDoor = new THREE.Mesh(new THREE.BoxGeometry(doorW, 0.04, length), doorMat);
  rightDoor.position.set(-doorW * 0.5, -0.01, 0);
  rightPivot.add(rightDoor);

  group.add(leftPivot, rightPivot);

  const setOpen = (t) => {
    const v = THREE.MathUtils.clamp(t, 0, 1);
    const angle = v * 1.55; // Swing open ~89° outward!
    leftPivot.rotation.z = -angle;
    rightPivot.rotation.z = angle;
    bayInterior.visible = v > 0.08;
    bayLight.visible = v > 0.08;
    // Lower trapeze / rotary launcher slightly clear of belly aperture so ordnance is clearly visible!
    bayInterior.position.y = THREE.MathUtils.lerp(0.08, -0.14, v);
  };

  return { group, setOpen };
}

function createLandingGearSet(spec) {
  const gear = new THREE.Group();
  const strutMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.80 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.90 });
  const hubMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.38, metalness: 0.68 });

  const addWheel = (parent, x, y, z, r, w) => {
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 22), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.position.set(x, y, z);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.5, w + 0.02, 16), hubMat);
    hub.rotation.z = Math.PI / 2;
    hub.position.set(x, y, z);
    parent.add(tire, hub);
  };

  const ng = spec.nose;
  const nStrut = new THREE.Mesh(new THREE.CylinderGeometry(ng.strutR || 0.06, ng.strutR || 0.06, ng.height, 14), strutMat);
  nStrut.position.set(0, ng.yTop - ng.height * 0.5, ng.z);
  gear.add(nStrut);
  const nWheelY = ng.yTop - ng.height;
  if (ng.dual) {
    addWheel(gear, -ng.wheelW * 0.85, nWheelY, ng.z, ng.wheelR, ng.wheelW);
    addWheel(gear,  ng.wheelW * 0.85, nWheelY, ng.z, ng.wheelR, ng.wheelW);
  } else {
    addWheel(gear, 0, nWheelY, ng.z, ng.wheelR, ng.wheelW);
  }

  const mg = spec.main;
  for (const side of [-1, 1]) {
    const mx = side * mg.x;
    const mStrut = new THREE.Mesh(new THREE.CylinderGeometry(mg.strutR || 0.08, mg.strutR || 0.08, mg.height, 14), strutMat);
    mStrut.position.set(mx, mg.yTop - mg.height * 0.5, mg.z);
    gear.add(mStrut);
    const mWheelY = mg.yTop - mg.height;
    if (mg.bogie4) {
      for (const dz of [-mg.wheelR * 1.15, mg.wheelR * 1.15]) {
        for (const dx of [-mg.wheelW * 0.85, mg.wheelW * 0.85]) {
          addWheel(gear, mx + dx, mWheelY, mg.z + dz, mg.wheelR, mg.wheelW);
        }
      }
    } else if (mg.tandem) {
      for (const dz of [-mg.wheelR * 1.25, mg.wheelR * 1.25]) {
        addWheel(gear, mx, mWheelY, mg.z + dz, mg.wheelR, mg.wheelW);
      }
    } else if (mg.dual) {
      addWheel(gear, mx - mg.wheelW * 0.8, mWheelY, mg.z, mg.wheelR, mg.wheelW);
      addWheel(gear, mx + mg.wheelW * 0.8, mWheelY, mg.z, mg.wheelR, mg.wheelW);
    } else {
      addWheel(gear, mx, mWheelY, mg.z, mg.wheelR, mg.wheelW);
    }
  }
  return gear;
}

function alignToGround(root) {
  const box = new THREE.Box3().setFromObject(root);
  if (isFinite(box.min.y)) {
    root.position.y -= box.min.y;
  }
}

/* ============================================================================
 * 1. LOCKHEED MARTIN F-22 RAPTOR (True 1:1 Scale: Len 7.57u, Span 5.42u)
 * ============================================================================ */
export function buildF22Blueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const bodyTex = getPanelTexture('#7b8591', '#5a6470', 'mod-eagle');
  const stealthMat = new THREE.MeshStandardMaterial({ map: bodyTex, roughness: 0.40, metalness: 0.40 });
  const darkStealthMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.44, metalness: 0.44 });
  const radomeMat = new THREE.MeshStandardMaterial({ color: 0x646e7a, roughness: 0.46, metalness: 0.30 });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0xd4a024, roughness: 0.06, metalness: 0.85, transparent: true, opacity: 0.46
  });
  const intakeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });
  const nozzleMat = new THREE.MeshStandardMaterial({ color: 0x3b3530, roughness: 0.38, metalness: 0.76 });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

  const fuselage = createLoftedFuselage([
    { z: -3.78, y: -0.03, rx: 0.015, ry: 0.015, chine: 0.9 },
    { z: -3.28, y: -0.01, rx: 0.24,  ry: 0.16,  chine: 0.95 },
    { z: -2.55, y:  0.02, rx: 0.44,  ry: 0.27,  chine: 0.95 },
    { z: -1.75, y:  0.04, rx: 0.62,  ry: 0.34,  chine: 0.90, flatBottom: 0.85 },
    { z: -0.92, y:  0.04, rx: 0.96,  ry: 0.39,  chine: 0.85, flatBottom: 0.90 },
    { z:  0.25, y:  0.03, rx: 1.02,  ry: 0.39,  chine: 0.80, flatBottom: 0.90 },
    { z:  1.60, y:  0.02, rx: 0.95,  ry: 0.35,  chine: 0.80, flatBottom: 0.85 },
    { z:  2.55, y:  0.00, rx: 0.78,  ry: 0.27,  chine: 0.85, flatBottom: 0.80 },
    { z:  3.15, y: -0.01, rx: 0.60,  ry: 0.16,  chine: 0.90 }
  ], 40, stealthMat, 3);
  body.add(fuselage);

  const radome = createLoftedFuselage([
    { z: -3.80, y: -0.03, rx: 0.01, ry: 0.01, chine: 0.9 },
    { z: -3.40, y: -0.01, rx: 0.19, ry: 0.13, chine: 0.95 },
    { z: -3.05, y:  0.00, rx: 0.31, ry: 0.20, chine: 0.95 }
  ], 32, radomeMat, 2);
  body.add(radome);

  // Detailed Fighter Cockpit Interior + Semi-Transparent Gold Bubble Canopy
  body.add(createCockpitInterior({ x: 0, y: 0.14, z: -1.78, scale: 0.76, dual: false, hasHUD: true }));
  const canopy = createLoftedFuselage([
    { z: -2.72, y: 0.17, rx: 0.04, ry: 0.03 },
    { z: -2.32, y: 0.32, rx: 0.25, ry: 0.20 },
    { z: -1.75, y: 0.38, rx: 0.30, ry: 0.24 },
    { z: -1.12, y: 0.33, rx: 0.25, ry: 0.17 },
    { z: -0.65, y: 0.24, rx: 0.14, ry: 0.08 }
  ], 32, canopyMat, 3);
  body.add(canopy);

  // Caret Stealth Side Intakes
  for (const side of [-1, 1]) {
    const duct = createLoftedFuselage([
      { z: -1.42, y: -0.04, rx: 0.24, ry: 0.20, chine: 0.85 },
      { z: -0.95, y: -0.03, rx: 0.30, ry: 0.23, chine: 0.85 },
      { z:  0.10, y: -0.02, rx: 0.28, ry: 0.21, chine: 0.85 },
      { z:  0.90, y: -0.01, rx: 0.14, ry: 0.12, chine: 0.85 }
    ], 20, darkStealthMat, 2);
    duct.position.x = side * 0.78;
    duct.rotation.z = side * 0.22;
    body.add(duct);

    const cavity = new THREE.Mesh(new THREE.CircleGeometry(0.18, 16), intakeMat);
    cavity.rotation.y = Math.PI;
    cavity.scale.set(1.2, 0.85, 1);
    cavity.position.set(side * 0.80, -0.04, -1.43);
    body.add(cavity);
  }

  // Clipped-Delta Diamond Main Wings
  const wingR = createAirfoilWing([
    { x: 0.78, y:  0.01, zLead: -1.12, zTrail: 1.50, thick: 0.19 },
    { x: 1.80, y: -0.01, zLead:  0.08, zTrail: 1.60, thick: 0.13 },
    { x: 2.71, y: -0.04, zLead:  1.05, zTrail: 1.68, thick: 0.07 }
  ], stealthMat);
  const wingL = wingR.clone();
  wingL.scale.x = -1;
  body.add(wingR, wingL);

  // Hinged Inboard Flaperons & Outboard Ailerons!
  const flaps = createControlSurfacePair({
    xIn: 0.92, xOut: 1.76, yIn: 0.01, yOut: -0.01,
    zHingeIn: 1.50, zHingeOut: 1.58, chordIn: 0.24, chordOut: 0.22, thick: 0.045, material: darkStealthMat
  });
  const ailerons = createControlSurfacePair({
    xIn: 1.80, xOut: 2.64, yIn: -0.01, yOut: -0.04,
    zHingeIn: 1.58, zHingeOut: 1.66, chordIn: 0.20, chordOut: 0.16, thick: 0.038, material: darkStealthMat
  });
  body.add(flaps.left, flaps.right, ailerons.left, ailerons.right);

  // Swept Stabilators & Twin Canted Vertical Fins
  const stabR = createAirfoilWing([
    { x: 0.65, y:  0.00, zLead: 1.98, zTrail: 3.12, thick: 0.095 },
    { x: 1.65, y: -0.02, zLead: 2.58, zTrail: 3.45, thick: 0.05 }
  ], darkStealthMat);
  const stabL = stabR.clone();
  stabL.scale.x = -1;
  body.add(stabR, stabL);

  for (const side of [-1, 1]) {
    const fin = createAirfoilFin([
      { y: 0.00, zLead: 1.42, zTrail: 2.82, thick: 0.095 },
      { y: 1.35, zLead: 2.18, zTrail: 2.95, thick: 0.045 }
    ], darkStealthMat);
    fin.position.set(side * 0.64, 0.16, 0);
    fin.rotation.z = side * -0.46;
    body.add(fin);
  }

  const boom = createLoftedFuselage([
    { z: 2.65, y: 0.01, rx: 0.13, ry: 0.09 },
    { z: 3.45, y: 0.01, rx: 0.08, ry: 0.05 },
    { z: 3.72, y: 0.01, rx: 0.02, ry: 0.02 }
  ], 16, darkStealthMat, 2);
  body.add(boom);

  const afterburners = [];
  for (const side of [-1, 1]) {
    const noz = createLoftedFuselage([
      { z: 2.68, y: 0, rx: 0.25, ry: 0.14, flatTop: 0.85, flatBottom: 0.85 },
      { z: 3.35, y: 0, rx: 0.22, ry: 0.10, flatTop: 0.90, flatBottom: 0.90 }
    ], 20, nozzleMat, 2);
    noz.position.x = side * 0.39;
    body.add(noz);

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.05, 16), glowMat);
    flame.rotation.x = Math.PI / 2;
    flame.position.set(side * 0.39, 0, 3.88);
    body.add(flame);
    afterburners.push(flame);
  }

  // Ventral Internal Weapons Bay (Missiles inside!)
  const weaponsBay = createInternalWeaponsBay({
    y: -0.22, zCenter: 0.35, width: 1.10, length: 1.85, depth: 0.28, doorMat: darkStealthMat, ordnanceType: 'missiles'
  });
  body.add(weaponsBay.group);

  const gear = createLandingGearSet({
    nose: { z: -2.25, yTop: -0.24, height: 0.56, wheelR: 0.125, wheelW: 0.08, strutR: 0.05, dual: false },
    main: { x: 0.78, z: 0.58, yTop: -0.22, height: 0.58, wheelR: 0.18, wheelW: 0.11, strutR: 0.06, dual: false }
  });
  body.add(gear);

  alignToGround(body);

  const controls = {
    setAilerons(val) {
      const a = THREE.MathUtils.clamp(val, -1, 1) * 0.45;
      ailerons.left.rotation.x = a;
      ailerons.right.rotation.x = -a;
    },
    setFlaps(val) {
      const f = THREE.MathUtils.clamp(val, 0, 1) * 0.62;
      flaps.left.rotation.x = -f;
      flaps.right.rotation.x = -f;
    },
    setDoors(val) {
      weaponsBay.setOpen(val);
    }
  };

  return { group: root, gear, afterburners, props: [], swingWings: null, controls };
}

/* ============================================================================
 * 2. FAIRCHILD REPUBLIC A-10 THUNDERBOLT II (True 1:1 Scale: Len 6.50u, Span 7.01u)
 * ============================================================================ */
export function buildA10Blueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const bodyTex = getPanelTexture('#707a85', '#555f6b', 'plain');
  const gunshipMat = new THREE.MeshStandardMaterial({ map: bodyTex, roughness: 0.50, metalness: 0.26 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.52, metalness: 0.45 });
  const gunMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.36, metalness: 0.78 });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8, roughness: 0.08, metalness: 0.80, transparent: true, opacity: 0.42
  });
  const intakeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });

  const fuselage = createLoftedFuselage([
    { z: -3.28, y: -0.06, rx: 0.03, ry: 0.03 },
    { z: -2.95, y: -0.03, rx: 0.24, ry: 0.20, flatBottom: 0.7 },
    { z: -2.20, y:  0.01, rx: 0.34, ry: 0.30, flatBottom: 0.8 },
    { z: -1.15, y:  0.03, rx: 0.38, ry: 0.35, flatBottom: 0.8 },
    { z:  0.45, y:  0.03, rx: 0.39, ry: 0.36, flatBottom: 0.75 },
    { z:  1.65, y:  0.05, rx: 0.33, ry: 0.31 },
    { z:  2.80, y:  0.08, rx: 0.23, ry: 0.21 },
    { z:  3.22, y:  0.09, rx: 0.08, ry: 0.09 }
  ], 36, gunshipMat, 3);
  body.add(fuselage);

  const gunBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.72, 14), gunMetal);
  gunBarrel.rotation.x = Math.PI / 2;
  gunBarrel.position.set(-0.05, -0.15, -3.38);
  body.add(gunBarrel);

  // Armored Cockpit Interior + Clear Bubble Canopy
  body.add(createCockpitInterior({ x: 0, y: 0.16, z: -1.50, scale: 0.74, dual: false, hasHUD: true }));
  const canopy = createLoftedFuselage([
    { z: -2.42, y: 0.24, rx: 0.06, ry: 0.05 },
    { z: -2.02, y: 0.40, rx: 0.24, ry: 0.20 },
    { z: -1.42, y: 0.42, rx: 0.26, ry: 0.21 },
    { z: -0.88, y: 0.31, rx: 0.20, ry: 0.13 },
    { z: -0.52, y: 0.22, rx: 0.10, ry: 0.05 }
  ], 30, canopyMat, 3);
  body.add(canopy);

  const wingR = createAirfoilWing([
    { x: 0.32, y: -0.12, zLead: -0.94, zTrail: 0.26, thick: 0.23 },
    { x: 1.32, y: -0.12, zLead: -0.94, zTrail: 0.26, thick: 0.20 },
    { x: 3.28, y:  0.06, zLead: -0.78, zTrail: 0.22, thick: 0.12 },
    { x: 3.50, y: -0.09, zLead: -0.62, zTrail: 0.20, thick: 0.06 }
  ], gunshipMat);
  const wingL = wingR.clone();
  wingL.scale.x = -1;
  body.add(wingR, wingL);

  // Working Inboard Flaps + Outboard Split Deceleron Ailerons / Airbrakes!
  const flaps = createControlSurfacePair({
    xIn: 0.44, xOut: 1.98, yIn: -0.12, yOut: -0.06,
    zHingeIn: 0.25, zHingeOut: 0.24, chordIn: 0.24, chordOut: 0.22, thick: 0.045, material: darkMat
  });
  const decelTop = createControlSurfacePair({
    xIn: 2.05, xOut: 3.22, yIn: -0.04, yOut: 0.06,
    zHingeIn: 0.24, zHingeOut: 0.22, chordIn: 0.20, chordOut: 0.18, thick: 0.025, material: darkMat
  });
  const decelBot = createControlSurfacePair({
    xIn: 2.05, xOut: 3.22, yIn: -0.06, yOut: 0.04,
    zHingeIn: 0.24, zHingeOut: 0.22, chordIn: 0.20, chordOut: 0.18, thick: 0.025, material: darkMat
  });
  body.add(flaps.left, flaps.right, decelTop.left, decelTop.right, decelBot.left, decelBot.right);

  for (const side of [-1, 1]) {
    const pod = createLoftedFuselage([
      { z: -1.48, y: -0.19, rx: 0.03, ry: 0.03 },
      { z: -1.18, y: -0.19, rx: 0.17, ry: 0.16 },
      { z: -0.28, y: -0.19, rx: 0.19, ry: 0.17 },
      { z:  0.38, y: -0.17, rx: 0.08, ry: 0.08 }
    ], 24, gunshipMat, 2);
    pod.position.x = side * 1.30;
    body.add(pod);

    for (const px of [0.85, 1.74, 2.26, 2.78]) {
      const pylon = createAirfoilFin([
        { y: -0.34, zLead: -0.58, zTrail: -0.08, thick: 0.05 },
        { y: -0.12, zLead: -0.65, zTrail: -0.04, thick: 0.06 }
      ], darkMat);
      pylon.position.x = side * px;
      body.add(pylon);
    }
  }

  const afterburners = [];
  for (const side of [-1, 1]) {
    const nac = new THREE.Group();
    const pod = createLoftedFuselage([
      { z: 0.42, y: 0, rx: 0.34, ry: 0.34 },
      { z: 0.56, y: 0, rx: 0.40, ry: 0.40 },
      { z: 1.48, y: 0, rx: 0.38, ry: 0.38 },
      { z: 2.02, y: 0, rx: 0.27, ry: 0.27 }
    ], 32, gunshipMat, 2);
    nac.add(pod);

    const fanFace = new THREE.Mesh(new THREE.CircleGeometry(0.32, 24), intakeMat);
    fanFace.rotation.y = Math.PI;
    fanFace.position.z = 0.44;
    nac.add(fanFace);

    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.26, 20), gunMetal);
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.z = 2.10;
    nac.add(exhaust);

    const strut = createAirfoilWing([
      { x: 0.0, y: -0.10, zLead: 0.85, zTrail: 1.65, thick: 0.10 },
      { x: 0.52, y: 0.06, zLead: 0.85, zTrail: 1.65, thick: 0.10 }
    ], darkMat);
    if (side < 0) strut.scale.x = -1;
    strut.position.set(side * 0.24, 0.34, 0);
    body.add(strut);

    nac.position.set(side * 0.66, 0.46, 0);
    body.add(nac);

    const glow = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.48, 14), new THREE.MeshBasicMaterial({ color: 0xf97316 }));
    glow.rotation.x = Math.PI / 2;
    glow.position.set(side * 0.66, 0.46, 2.42);
    body.add(glow);
    afterburners.push(glow);
  }

  const hStabR = createAirfoilWing([
    { x: 0.08, y: 0.11, zLead: 2.42, zTrail: 3.16, thick: 0.095 },
    { x: 1.38, y: 0.11, zLead: 2.42, zTrail: 3.16, thick: 0.08 }
  ], gunshipMat);
  const hStabL = hStabR.clone();
  hStabL.scale.x = -1;
  body.add(hStabR, hStabL);

  for (const side of [-1, 1]) {
    const fin = createAirfoilFin([
      { y: -0.18, zLead: 2.40, zTrail: 3.20, thick: 0.08 },
      { y:  1.18, zLead: 2.58, zTrail: 3.16, thick: 0.05 }
    ], gunshipMat);
    fin.position.set(side * 1.36, 0.11, 0);
    body.add(fin);
  }

  const gear = createLandingGearSet({
    nose: { z: -2.52, yTop: -0.24, height: 0.54, wheelR: 0.135, wheelW: 0.09, strutR: 0.05, dual: false },
    main: { x: 1.30, z: -0.20, yTop: -0.31, height: 0.45, wheelR: 0.19, wheelW: 0.12, strutR: 0.06, dual: false }
  });
  body.add(gear);

  alignToGround(body);

  let aileronState = 0;
  let brakeState = 0;
  const syncDecelerons = () => {
    const a = aileronState * 0.42;
    const b = brakeState * 0.72; // Split airbrake jaw opening!
    decelTop.left.rotation.x = a + b;
    decelBot.left.rotation.x = a - b;
    decelTop.right.rotation.x = -a + b;
    decelBot.right.rotation.x = -a - b;
  };

  const controls = {
    setAilerons(val) {
      aileronState = THREE.MathUtils.clamp(val, -1, 1);
      syncDecelerons();
    },
    setFlaps(val) {
      const f = THREE.MathUtils.clamp(val, 0, 1) * 0.65;
      flaps.left.rotation.x = -f;
      flaps.right.rotation.x = -f;
    },
    setDoors(val) {
      brakeState = THREE.MathUtils.clamp(val, 0, 1);
      syncDecelerons();
    }
  };

  return { group: root, gear, afterburners, props: [], swingWings: null, controls };
}

/* ============================================================================
 * 3. ROCKWELL B-1B LANCER (True 1:1 Scale: Len 17.80u, Span 16.72u / 9.64u swept)
 * ============================================================================ */
export function buildB1BBlueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const bodyTex = getPanelTexture('#4b535d', '#3a414a', 'plain');
  const lancerMat = new THREE.MeshStandardMaterial({ map: bodyTex, roughness: 0.42, metalness: 0.36 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2c333c, roughness: 0.46, metalness: 0.46 });
  const nozzleMat = new THREE.MeshStandardMaterial({ color: 0x25282e, roughness: 0.34, metalness: 0.80 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b, roughness: 0.06, metalness: 0.90, transparent: true, opacity: 0.48
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });

  const fuselage = createLoftedFuselage([
    { z: -8.90, y: -0.04, rx: 0.02, ry: 0.02 },
    { z: -7.90, y:  0.00, rx: 0.34, ry: 0.26 },
    { z: -6.45, y:  0.10, rx: 0.62, ry: 0.50 },
    { z: -5.25, y:  0.18, rx: 0.76, ry: 0.64 },
    { z: -3.40, y:  0.14, rx: 0.94, ry: 0.66, chine: 0.55 },
    { z: -1.00, y:  0.10, rx: 1.50, ry: 0.68, chine: 0.75, flatBottom: 0.8 },
    { z:  1.45, y:  0.08, rx: 1.58, ry: 0.66, chine: 0.75, flatBottom: 0.8 },
    { z:  3.85, y:  0.10, rx: 1.12, ry: 0.58, chine: 0.55 },
    { z:  6.45, y:  0.14, rx: 0.68, ry: 0.46 },
    { z:  8.45, y:  0.16, rx: 0.36, ry: 0.30 },
    { z:  8.90, y:  0.16, rx: 0.08, ry: 0.10 }
  ], 40, lancerMat, 3);
  body.add(fuselage);

  for (const side of [-1, 1]) {
    const vane = createAirfoilWing([
      { x: 0.25, y: -0.02, zLead: -7.50, zTrail: -7.08, thick: 0.05 },
      { x: 0.78, y: -0.18, zLead: -7.28, zTrail: -7.02, thick: 0.03 }
    ], darkMat);
    if (side < 0) vane.scale.x = -1;
    body.add(vane);
  }

  // Dual-Pilot Bomber Flight Deck Interior + Semi-Transparent Windshield
  body.add(createCockpitInterior({ x: 0, y: 0.30, z: -5.58, scale: 0.86, dual: true, hasHUD: false }));
  const cockpit = createLoftedFuselage([
    { z: -6.65, y: 0.35, rx: 0.10, ry: 0.07 },
    { z: -6.00, y: 0.59, rx: 0.50, ry: 0.24 },
    { z: -5.30, y: 0.67, rx: 0.56, ry: 0.22 },
    { z: -4.72, y: 0.57, rx: 0.46, ry: 0.12 }
  ], 30, glassMat, 3);
  body.add(cockpit);

  const gloveR = createAirfoilWing([
    { x: 0.85, y:  0.02, zLead: -3.25, zTrail: 3.15, thick: 0.46 },
    { x: 2.15, y: -0.02, zLead: -1.10, zTrail: 2.42, thick: 0.32 }
  ], lancerMat);
  const gloveL = gloveR.clone();
  gloveL.scale.x = -1;
  body.add(gloveR, gloveL);

  // VARIABLE-SWEEP OUTER WINGS + Mounted Moving Flaps & Spoilers/Ailerons (sweep WITH the wing!)
  const swingLeft = new THREE.Group();
  const swingRight = new THREE.Group();
  swingRight.position.set(1.96, -0.02, 0.35);
  swingLeft.position.set(-1.96, -0.02, 0.35);

  const outerWingR = createAirfoilWing([
    { x: 0.0,  y:  0.00, zLead: -0.86, zTrail: 0.84, thick: 0.28 },
    { x: 3.45, y: -0.10, zLead: -0.10, zTrail: 0.94, thick: 0.18 },
    { x: 6.40, y: -0.22, zLead:  0.65, zTrail: 1.24, thick: 0.09 }
  ], lancerMat);
  const outerWingL = outerWingR.clone();
  outerWingL.scale.x = -1;

  // Hinged flaps & outer ailerons attached directly to the swing wings!
  const flaps = createControlSurfacePair({
    xIn: 0.45, xOut: 3.35, yIn: -0.02, yOut: -0.10,
    zHingeIn: 0.84, zHingeOut: 0.94, chordIn: 0.24, chordOut: 0.22, thick: 0.05, material: darkMat
  });
  const ailerons = createControlSurfacePair({
    xIn: 3.55, xOut: 6.15, yIn: -0.10, yOut: -0.21,
    zHingeIn: 0.95, zHingeOut: 1.20, chordIn: 0.20, chordOut: 0.15, thick: 0.04, material: darkMat
  });

  swingRight.add(outerWingR, flaps.right, ailerons.right);
  swingLeft.add(outerWingL, flaps.left, ailerons.left);
  body.add(swingRight, swingLeft);

  // Twin Paired Underwing Engine Nacelles
  const afterburners = [];
  for (const side of [-1, 1]) {
    const pod = new THREE.Group();
    const housing = createLoftedFuselage([
      { z: -0.35, y: -0.44, rx: 0.56, ry: 0.28, flatTop: 0.85, flatBottom: 0.85 },
      { z:  0.35, y: -0.44, rx: 0.62, ry: 0.33, flatTop: 0.80, flatBottom: 0.80 },
      { z:  2.75, y: -0.44, rx: 0.60, ry: 0.32, flatTop: 0.80, flatBottom: 0.80 },
      { z:  3.82, y: -0.44, rx: 0.52, ry: 0.26, flatTop: 0.70, flatBottom: 0.70 }
    ], 28, darkMat, 2);
    housing.position.x = side * 1.56;
    pod.add(housing);

    const intake = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.42), glassMat);
    intake.rotation.y = Math.PI;
    intake.position.set(side * 1.56, -0.44, -0.36);
    pod.add(intake);

    for (const dx of [-0.28, 0.28]) {
      const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.26, 0.82, 20), nozzleMat);
      noz.rotation.x = Math.PI / 2;
      noz.position.set(side * 1.56 + dx, -0.44, 4.18);
      pod.add(noz);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.19, 1.55, 16), glowMat);
      flame.rotation.x = Math.PI / 2;
      flame.position.set(side * 1.56 + dx, -0.44, 5.28);
      pod.add(flame);
      afterburners.push(flame);
    }
    body.add(pod);
  }

  // Twin Ventral Rotary Bomb Bays (Forward + Aft bays with JDAM bombs inside!)
  const bombBayFwd = createInternalWeaponsBay({
    y: -0.34, zCenter: -2.45, width: 1.15, length: 2.30, depth: 0.42, doorMat: darkMat, ordnanceType: 'bombs'
  });
  const bombBayAft = createInternalWeaponsBay({
    y: -0.34, zCenter: 1.15, width: 1.15, length: 2.30, depth: 0.42, doorMat: darkMat, ordnanceType: 'bombs'
  });
  body.add(bombBayFwd.group, bombBayAft.group);

  const vFin = createAirfoilFin([
    { y: 0.20, zLead: 4.15, zTrail: 7.65, thick: 0.26 },
    { y: 1.58, zLead: 5.60, zTrail: 7.85, thick: 0.16 },
    { y: 3.32, zLead: 7.05, zTrail: 8.45, thick: 0.08 }
  ], lancerMat);
  body.add(vFin);

  const hStabR = createAirfoilWing([
    { x: 0.14, y: 1.18, zLead: 5.40, zTrail: 7.22, thick: 0.14 },
    { x: 2.75, y: 1.12, zLead: 7.18, zTrail: 8.22, thick: 0.07 }
  ], darkMat);
  const hStabL = hStabR.clone();
  hStabL.scale.x = -1;
  body.add(hStabR, hStabL);

  const gear = createLandingGearSet({
    nose: { z: -5.80, yTop: -0.42, height: 1.05, wheelR: 0.22, wheelW: 0.13, strutR: 0.09, dual: true },
    main: { x: 1.36, z: 0.95, yTop: -0.48, height: 1.02, wheelR: 0.27, wheelW: 0.14, strutR: 0.11, bogie4: true }
  });
  body.add(gear);

  const setWingSweep = (norm01) => {
    const angle = THREE.MathUtils.lerp(0.06, 0.88, THREE.MathUtils.clamp(norm01, 0, 1));
    swingRight.rotation.y = -angle;
    swingLeft.rotation.y = angle;
  };
  setWingSweep(0.25);

  alignToGround(body);

  const controls = {
    setAilerons(val) {
      const a = THREE.MathUtils.clamp(val, -1, 1) * 0.45;
      ailerons.left.rotation.x = a;
      ailerons.right.rotation.x = -a;
    },
    setFlaps(val) {
      const f = THREE.MathUtils.clamp(val, 0, 1) * 0.65;
      flaps.left.rotation.x = -f;
      flaps.right.rotation.x = -f;
    },
    setDoors(val) {
      bombBayFwd.setOpen(val);
      bombBayAft.setOpen(val);
    }
  };

  return { group: root, gear, afterburners, props: [], swingWings: { left: swingLeft, right: swingRight, setSweep: setWingSweep }, controls };
}

/* ============================================================================
 * 4. NORTHROP GRUMMAN B-2 SPIRIT (True 1:1 Scale: Len 8.41u, Span 20.97u!)
 * ============================================================================ */
export function buildB2Blueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const ramTex = getPanelTexture('#2b313a', '#1e232b', 'ram');
  const stealthMat = new THREE.MeshStandardMaterial({ map: ramTex, roughness: 0.54, metalness: 0.28 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x3b434f, roughness: 0.50, metalness: 0.32 });
  const exhaustMat = new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.72, metalness: 0.45 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a, roughness: 0.06, metalness: 0.90, transparent: true, opacity: 0.48
  });

  const leSlope = Math.tan(THREE.MathUtils.degToRad(35));
  const noseZ = -4.25;
  const leAt = (x) => noseZ + x * leSlope;

  const wingR = createAirfoilWing([
    { x:  0.00, y: 0.08, zLead: leAt(0.00), zTrail: 1.45, thick: 0.92 },
    { x:  1.45, y: 0.06, zLead: leAt(1.45), zTrail: 2.52, thick: 0.76 },
    { x:  2.88, y: 0.02, zLead: leAt(2.88), zTrail: 3.45, thick: 0.54 },
    { x:  5.20, y: 0.00, zLead: leAt(5.20), zTrail: 1.80, thick: 0.40 },
    { x:  9.35, y: -0.04, zLead: leAt(9.35), zTrail: 4.55, thick: 0.20 },
    { x: 10.48, y: -0.05, zLead: leAt(10.48), zTrail: leAt(10.48) + 0.35, thick: 0.08 }
  ], stealthMat);
  const wingL = wingR.clone();
  wingL.scale.x = -1;
  body.add(wingR, wingL);

  // Hinged Trailing-Edge Elevons (Flaps & Ailerons along the sawtooth trailing edge!)
  const flaps = createControlSurfacePair({
    xIn: 3.10, xOut: 5.05, yIn: 0.02, yOut: 0.00,
    zHingeIn: 3.28, zHingeOut: 1.88, chordIn: 0.28, chordOut: 0.26, thick: 0.06, material: trimMat
  });
  const ailerons = createControlSurfacePair({
    xIn: 5.50, xOut: 9.05, yIn: 0.00, yOut: -0.04,
    zHingeIn: 1.98, zHingeOut: 4.35, chordIn: 0.26, chordOut: 0.20, thick: 0.05, material: trimMat
  });
  body.add(flaps.left, flaps.right, ailerons.left, ailerons.right);

  // Dual-Pilot Stealth Flight Deck Interior + Wraparound Glass
  const centerBody = createLoftedFuselage([
    { z: -4.10, y: 0.12, rx: 0.14, ry: 0.08, chine: 0.90 },
    { z: -3.20, y: 0.38, rx: 1.05, ry: 0.48, chine: 0.80, flatBottom: 0.90 },
    { z: -1.85, y: 0.50, rx: 1.52, ry: 0.62, chine: 0.75, flatBottom: 0.90 },
    { z:  0.00, y: 0.42, rx: 1.56, ry: 0.52, chine: 0.80, flatBottom: 0.90 },
    { z:  1.42, y: 0.24, rx: 0.90, ry: 0.26, chine: 0.90 }
  ], 36, stealthMat, 3);
  body.add(centerBody);

  body.add(createCockpitInterior({ x: 0, y: 0.45, z: -2.38, scale: 0.90, dual: true, hasHUD: false }));
  const windshield = createLoftedFuselage([
    { z: -3.38, y: 0.60, rx: 0.24, ry: 0.10 },
    { z: -2.82, y: 0.84, rx: 0.82, ry: 0.26 },
    { z: -2.15, y: 0.88, rx: 0.90, ry: 0.22 },
    { z: -1.65, y: 0.76, rx: 0.70, ry: 0.10 }
  ], 30, glassMat, 3);
  body.add(windshield);

  for (const side of [-1, 1]) {
    const nacelle = createLoftedFuselage([
      { z: -2.10, y: 0.32, rx: 0.44, ry: 0.28, flatBottom: 0.9 },
      { z: -1.20, y: 0.46, rx: 0.72, ry: 0.42, flatBottom: 0.9 },
      { z:  0.60, y: 0.40, rx: 0.66, ry: 0.34, flatBottom: 0.9 },
      { z:  1.72, y: 0.22, rx: 0.48, ry: 0.15, flatBottom: 0.9 }
    ], 28, trimMat, 3);
    nacelle.position.x = side * 1.88;
    body.add(nacelle);

    const intake = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.30), exhaustMat);
    intake.rotation.y = Math.PI;
    intake.position.set(side * 1.88, 0.48, -2.02);
    body.add(intake);

    const trough = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 1.15), exhaustMat);
    trough.rotation.x = -Math.PI / 2;
    trough.position.set(side * 1.88, 0.34, 1.78);
    body.add(trough);
  }

  // Twin Side-by-Side Ventral Stealth Bomb Bays!
  const bayL = createInternalWeaponsBay({
    y: -0.20, zCenter: -0.45, width: 1.15, length: 2.25, depth: 0.45, doorMat: trimMat, ordnanceType: 'bombs'
  });
  bayL.group.position.x = -0.78;
  const bayR = createInternalWeaponsBay({
    y: -0.20, zCenter: -0.45, width: 1.15, length: 2.25, depth: 0.45, doorMat: trimMat, ordnanceType: 'bombs'
  });
  bayR.group.position.x = 0.78;
  body.add(bayL.group, bayR.group);

  const gear = createLandingGearSet({
    nose: { z: -2.65, yTop: -0.22, height: 1.05, wheelR: 0.22, wheelW: 0.14, strutR: 0.09, dual: true },
    main: { x: 2.95, z: 0.35, yTop: -0.22, height: 1.05, wheelR: 0.28, wheelW: 0.15, strutR: 0.11, bogie4: true }
  });
  body.add(gear);

  alignToGround(body);

  const controls = {
    setAilerons(val) {
      const a = THREE.MathUtils.clamp(val, -1, 1) * 0.45;
      ailerons.left.rotation.x = a;
      ailerons.right.rotation.x = -a;
    },
    setFlaps(val) {
      const f = THREE.MathUtils.clamp(val, 0, 1) * 0.58;
      flaps.left.rotation.x = -f;
      flaps.right.rotation.x = -f;
    },
    setDoors(val) {
      bayL.setOpen(val);
      bayR.setOpen(val);
    }
  };

  return { group: root, gear, afterburners: [], props: [], swingWings: null, controls };
}

/* ============================================================================
 * 5. LOCKHEED C-130 HERCULES (True 1:1 Scale: Len 11.92u, Span 16.16u)
 * Full Walk-Through Interior: Open-Rear Cargo Bay, Ribbed Frames, Troop Benches,
 * Roller Floor, Flight-Deck Stairs, & Walk-In 4-Throttle Glass Cockpit!
 * ============================================================================ */
export function buildC130Blueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const bodyTex = getPanelTexture('#7c8791', '#64707a', 'plain');
  const hercMat = new THREE.MeshStandardMaterial({ map: bodyTex, roughness: 0.54, metalness: 0.22 });
  const innerWallMat = new THREE.MeshStandardMaterial({ color: 0x3b4438, roughness: 0.82, metalness: 0.12, side: THREE.BackSide });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.52, metalness: 0.38 });
  const radomeMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.32 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd, roughness: 0.06, metalness: 0.25, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide
  });
  const propMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.40, metalness: 0.52 });
  const tipMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

  // Custom watertight hollow C-130 fuselage matching the iconic smooth rounded dome + Pinocchio radome!
  const buildHollowC130Shell = (material, radialOffset = 0) => {
    const rawStations = [
      { z: -5.48, y: -0.10, rx: 0.005, ry: 0.005 },                   // Rounded dome forehead apex
      { z: -5.36, y: -0.06, rx: 0.44,  ry: 0.36 },                    // Smooth rounded upper brow
      { z: -5.06, y:  0.02, rx: 0.78,  ry: 0.64, flatBottom: 0.72 },  // Lower windshield sill
      { z: -4.54, y:  0.12, rx: 0.96,  ry: 0.89, flatBottom: 0.84 },  // Upper windshield brow
      { z: -3.75, y:  0.14, rx: 1.00,  ry: 0.96, flatBottom: 0.88 },  // Full cargo cylinder
      { z:  1.35, y:  0.14, rx: 1.00,  ry: 0.96, flatBottom: 0.88 },
      { z:  3.52, y:  0.34, rx: 0.80,  ry: 0.76 },
      { z:  5.08, y:  0.60, rx: 0.50,  ry: 0.48 },
      { z:  5.98, y:  0.74, rx: 0.005, ry: 0.005 }
    ];
    const stations = subdivideStations(rawStations, 3);
    const radialSegs = 48;
    const cols = radialSegs + 1;
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      const v = i / (stations.length - 1);
      const rx = Math.max(0.005, s.rx + radialOffset);
      const ry = Math.max(0.005, s.ry + radialOffset);
      const flatBottom = s.flatBottom || 0;
      for (let j = 0; j < cols; j++) {
        const u = j / radialSegs;
        const theta = u * Math.PI * 2;
        const cx = Math.cos(theta);
        let cy = Math.sin(theta);
        if (flatBottom > 0 && cy < -0.22) {
          cy = THREE.MathUtils.lerp(cy, -0.56, flatBottom * ((-cy - 0.22) / 0.78));
        }
        positions.push(cx * rx, (s.y || 0) + cy * ry, s.z);
        uvs.push(u * 2, v * 4);
      }
    }

    for (let i = 0; i < stations.length - 1; i++) {
      const zMid = (stations[i].z + stations[i + 1].z) * 0.5;
      const isCargoDoorZone = zMid > 1.68 && zMid < 3.55;
      // Cut smooth flush opening for the C-130 main windshield band (z = -5.08 .. -4.56)
      const isFrontGlassZone = zMid > -5.08 && zMid <= -4.56;
      const isSideGlassZone = zMid > -4.56 && zMid < -4.22;
      for (let j = 0; j < radialSegs; j++) {
        const thetaMid = ((j + 0.5) / radialSegs) * Math.PI * 2;
        const cosT = Math.cos(thetaMid);
        const sinT = Math.sin(thetaMid);
        if (isCargoDoorZone && sinT < -0.35 && Math.abs(cosT) < 0.72) continue;
        // Main front wraparound windshield band (leaves smooth dome crown above it!)
        if (isFrontGlassZone && sinT > 0.34) continue;
        // Side pilot windows under solid curved cockpit roof
        if (isSideGlassZone && sinT > 0.34 && sinT < 0.72) continue;

        const a = i * cols + j;
        const b = (i + 1) * cols + j;
        const c = (i + 1) * cols + (j + 1);
        const d = i * cols + (j + 1);
        indices.push(a, d, b, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, material);
  };

  // Outer aluminum skin + inner military olive-drab insulated cabin liner!
  body.add(buildHollowC130Shell(hercMat, 0));
  body.add(buildHollowC130Shell(innerWallMat, -0.055));

  // Signature C-130 Bulbous Grey "Pinocchio" Weather-Radar Nose Radome (matches photo!)
  const radomeNose = createLoftedFuselage([
    { z: -6.04, y: -0.26, rx: 0.01, ry: 0.01 },
    { z: -5.94, y: -0.26, rx: 0.24, ry: 0.22 },
    { z: -5.72, y: -0.24, rx: 0.44, ry: 0.38 },
    { z: -5.42, y: -0.20, rx: 0.52, ry: 0.44 },
    { z: -5.18, y: -0.16, rx: 0.48, ry: 0.40 }
  ], 36, hercMat, 3);
  body.add(radomeNose);

  // Subtle dark rubber radome boot seam ring + small dorsal VHF blade antennas along spine!
  const antMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 });
  for (const az of [-4.05, -2.65, -0.85]) {
    const ant = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.22, 0.09), antMat);
    ant.position.set(0, 1.18, az);
    ant.rotation.x = -0.35;
    body.add(ant);
  }

  // Iconic Real-Life C-130 3-Tier Greenhouse Window Array (matches photo!)
  //   - 3 Flat Main Center Panes (Left-Center, DEAD-CENTER, Right-Center)
  //   - 2 Wraparound Corner/Side Panes on each side
  //   - 2 Curved Upper Eyebrow Windows above the left & right corners
  //   - 2 Small Square Lower-Front Observation Windows above the radome shoulders
  //   - 2 Tall Vertical Side-Chin Windows (▯▯) on each side cheek!
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x6b7680, roughness: 0.48, metalness: 0.30 });
  const darkWindowMat = new THREE.MeshStandardMaterial({ color: 0x0b1526, roughness: 0.08, metalness: 0.88 });
  const paneGlassMat = new THREE.MeshStandardMaterial({
    color: 0x60a5fa, roughness: 0.05, metalness: 0.38, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide
  });
  const wiperMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });

  // Evaluate exact point on the smooth curved C-130 nose dome at (z, thetaDeg)
  const browPt = (z, thetaDeg, rPad = 0.008) => {
    const t = THREE.MathUtils.clamp((z - (-5.06)) / (-4.54 - (-5.06)), 0, 1);
    const y0 = THREE.MathUtils.lerp(0.02, 0.12, t);
    const rx = THREE.MathUtils.lerp(0.78, 0.96, t) + rPad;
    const ry = THREE.MathUtils.lerp(0.64, 0.89, t) + rPad;
    const rad = THREE.MathUtils.degToRad(thetaDeg);
    return new THREE.Vector3(Math.cos(rad) * rx, y0 + Math.sin(rad) * ry, z);
  };

  const makeQuadMesh = (pBL, pBR, pTR, pTL, mat) => {
    const gGeo = new THREE.BufferGeometry();
    const verts = new Float32Array([
      pBL.x, pBL.y, pBL.z,  pBR.x, pBR.y, pBR.z,  pTR.x, pTR.y, pTR.z,
      pBL.x, pBL.y, pBL.z,  pTR.x, pTR.y, pTR.z,  pTL.x, pTL.y, pTL.z
    ]);
    gGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    gGeo.computeVertexNormals();
    return new THREE.Mesh(gGeo, mat);
  };

  const addFlushWindow = (pBL, pBR, pTR, pTL, thick = 0.032, mat = paneGlassMat) => {
    const g = new THREE.Group();
    g.add(makeQuadMesh(pBL, pBR, pTR, pTL, mat));
    for (const [a, b] of [[pBL, pBR], [pBR, pTR], [pTR, pTL], [pTL, pBL]]) {
      const len = a.distanceTo(b);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(thick, thick, len + thick * 0.45), frameMat);
      bar.position.copy(a).add(b).multiplyScalar(0.5);
      bar.lookAt(b);
      g.add(bar);
    }
    return g;
  };

  const windshieldGroup = new THREE.Group();
  // 1. THREE Main Front Windshield Panes (108°..72° DEAD-CENTER, 72°..46° Right-Center, 134°..108° Left-Center)
  //    plus Outer Wraparound Panes (46°..22° Right, 158°..134° Left)!
  const angles = [158, 134, 108, 72, 46, 22];
  for (let i = 0; i < angles.length - 1; i++) {
    const aL = angles[i];
    const aR = angles[i + 1];
    const pBL = browPt(-5.06, aL), pBR = browPt(-5.06, aR);
    const pTL = browPt(-4.58, aL), pTR = browPt(-4.58, aR);
    windshieldGroup.add(addFlushWindow(pBL, pBR, pTR, pTL, 0.034, paneGlassMat));
  }

  // 2. Side Pilot/Co-Pilot Windows continuing flush aft from z = -4.58 to -4.24
  const pRS_FL = browPt(-4.58, 22), pRS_FU = browPt(-4.58, 46);
  const pRS_AL = new THREE.Vector3(0.92, 0.46, -4.24), pRS_AU = new THREE.Vector3(0.70, 0.80, -4.24);
  const pLS_FL = browPt(-4.58, 158), pLS_FU = browPt(-4.58, 134);
  const pLS_AL = new THREE.Vector3(-0.92, 0.46, -4.24), pLS_AU = new THREE.Vector3(-0.70, 0.80, -4.24);
  windshieldGroup.add(addFlushWindow(pRS_FL, pRS_AL, pRS_AU, pRS_FU, 0.030, paneGlassMat));
  windshieldGroup.add(addFlushWindow(pLS_AL, pLS_FL, pLS_FU, pLS_AU, 0.030, paneGlassMat));

  // 3. Iconic Upper Eyebrow Windows above the Left & Right corners (2 panes per side, as in photo!)
  for (const side of [-1, 1]) {
    const ebAngles = side > 0 ? [58, 42, 26] : [154, 138, 122];
    for (let i = 0; i < 2; i++) {
      const a1 = ebAngles[i], a2 = ebAngles[i + 1];
      const eBL = browPt(-4.56, a1, 0.012), eBR = browPt(-4.56, a2, 0.012);
      const eTL = browPt(-4.26, a1 + (side > 0 ? 6 : -6), 0.012);
      const eTR = browPt(-4.26, a2 + (side > 0 ? 6 : -6), 0.012);
      windshieldGroup.add(addFlushWindow(eBL, eBR, eTR, eTL, 0.024, darkWindowMat));
    }
  }

  // 4. Twin Small Square Lower-Front Observation Windows right above the Pinocchio radome shoulders!
  for (const side of [-1, 1]) {
    const fChin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.035), darkWindowMat);
    fChin.position.set(side * 0.42, 0.25, -5.18);
    fChin.rotation.y = side * -0.32;
    fChin.rotation.x = 0.26;
    windshieldGroup.add(fChin);
  }

  // 5. Twin Tall Vertical Side-Chin Windows (▯▯) on each side cheek (exact from photo!)
  for (const side of [-1, 1]) {
    for (const [cx, cz, ry] of [[0.69, -4.96, -0.68], [0.80, -4.74, -0.96]]) {
      const sChin = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.23, 0.03), darkWindowMat);
      sChin.position.set(side * cx, 0.12, cz);
      sChin.rotation.y = side * ry;
      sChin.rotation.x = 0.14;
      windshieldGroup.add(sChin);
    }
  }

  // 6. Twin Windshield Wipers on the Left-Center & Right-Center front panes
  for (const side of [-1, 1]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.22, 0.015), wiperMat);
    wiper.position.set(side * 0.34, 0.68, -4.84);
    wiper.rotation.x = 0.80;
    wiper.rotation.z = side * -0.20;
    windshieldGroup.add(wiper);
  }
  body.add(windshieldGroup);

  // =========================================================================
  // FULL WALK-THROUGH C-130 INTERIOR (Cargo Hold -> Stairs -> Flight Deck!)
  // =========================================================================
  const interior = new THREE.Group();
  const deckFloorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.82, metalness: 0.35 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.4, metalness: 0.7 });
  const ribMat = new THREE.MeshStandardMaterial({ color: 0x525d4e, roughness: 0.65, metalness: 0.3 });
  const seatRedMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.85 });
  const seatDarkMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.72 });
  const lightStripMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
  const mfdGreen = new THREE.MeshBasicMaterial({ color: 0x34d399 });
  const mfdCyan = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const mfdAmber = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

  // 1. Main Cargo Bay Treadplate Floor (z = -3.45 to +1.70, y = -0.46)
  const cargoFloor = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.06, 5.15), deckFloorMat);
  cargoFloor.position.set(0, -0.46, -0.88);
  interior.add(cargoFloor);

  // Twin cargo roller conveyor rails along the floor (clear center walkway!)
  for (const rx of [-0.36, 0.36]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 5.05), railMat);
    rail.position.set(rx, -0.42, -0.86);
    interior.add(rail);
  }

  // 2. Curved Structural Aluminum Fuselage Ribs + Warm Overhead Cargo Lighting
  for (let rz = -3.1; rz <= 1.5; rz += 0.65) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.89, 0.028, 8, 28, Math.PI * 1.25), ribMat);
    rib.position.set(0, 0.14, rz);
    rib.rotation.z = -Math.PI * 0.125;
    interior.add(rib);
  }
  for (const lz of [-2.4, -1.0, 0.4, 1.5]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.42), lightStripMat);
    lamp.position.set(0, 0.99, lz);
    interior.add(lamp);
  }

  // 3. Red Webbing Paratrooper Side Bench Seats lining Port & Starboard walls
  for (const side of [-1, 1]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 3.85), seatRedMat);
    bench.position.set(side * 0.64, -0.22, -0.85);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 3.85), seatRedMat);
    back.position.set(side * 0.76, -0.02, -0.85);
    interior.add(bench, back);
  }

  // 4. Military 463L Cargo Pallets seated cleanly BETWEEN the two floor roller rails (x = -0.36 .. +0.36)!
  const palletWoodMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85 });
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.80 });
  const strapMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.65 });

  const createCargoPallet = (zPos) => {
    const p = new THREE.Group();
    // Aluminum/wood 463L base skid fitting snugly between the two roller rails (width 0.62 < 0.72 rail span)
    const skid = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.86), palletWoodMat);
    skid.position.y = 0.025;
    // Stacked olive military supply load
    const load = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 0.78), crateMat);
    load.position.y = 0.26;
    // Yellow cargo tie-down webbing straps
    const strap1 = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.44, 0.05), strapMat);
    strap1.position.set(0, 0.26, -0.20);
    const strap2 = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.44, 0.05), strapMat);
    strap2.position.set(0, 0.26, 0.20);
    p.add(skid, load, strap1, strap2);
    p.position.set(0, -0.43, zPos);
    return p;
  };

  // 3 Military Pallets aligned dead-center between the two roller conveyor rails!
  const cargoPallets = [
    createCargoPallet(-1.85),
    createCargoPallet(-0.65),
    createCargoPallet(0.55)
  ];
  const cargoBaseZs = [-1.85, -0.65, 0.55];
  cargoPallets.forEach((p) => interior.add(p));

  // 5. Raised Flight-Deck Bulkhead & 4-Step Aluminum Stairway (z = -3.15 to -3.75)
  for (let s = 0; s < 4; s++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.04, 0.15), railMat);
    step.position.set(0, -0.36 + s * 0.11, -3.18 - s * 0.15);
    interior.add(step);
  }

  // 6. Full Walk-In Flight Deck Floor (z = -3.72 to -4.98, y = 0.02)
  const cockpitFloor = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.05, 1.28), deckFloorMat);
  cockpitFloor.position.set(0, 0.02, -4.35);
  interior.add(cockpitFloor);

  // Glare shield & Main Instrument Panel with 6 Glowing Glass-Cockpit MFDs!
  const dashPanel = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.24, 0.24), seatDarkMat);
  dashPanel.position.set(0, 0.26, -4.86);
  interior.add(dashPanel);

  const mfdColors = [mfdCyan, mfdGreen, mfdAmber, mfdGreen, mfdCyan, mfdGreen];
  for (let i = 0; i < 6; i++) {
    const mx = ((i / 5) - 0.5) * 1.02;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.11), mfdColors[i]);
    scr.position.set(mx, 0.28, -4.735);
    scr.rotation.x = -0.18;
    interior.add(scr);
  }

  // Center Throttle Quadrant with 4 Individual Turboprop Throttle Levers (clear of MFDs!)
  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.36), seatDarkMat);
  pedestal.position.set(0, 0.13, -4.42);
  interior.add(pedestal);
  for (let t = 0; t < 4; t++) {
    const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 6), railMat);
    lever.position.set(-0.06 + t * 0.04, 0.28, -4.45);
    lever.rotation.x = -0.22;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), seatRedMat);
    knob.position.set(-0.06 + t * 0.04, 0.35, -4.47);
    interior.add(lever, knob);
  }

  // Captain (Left) & First Officer (Right) Seats + Control Yokes!
  for (const sx of [-0.34, 0.34]) {
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.07, 0.32), seatDarkMat);
    cushion.position.set(sx, 0.14, -4.22);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.42, 0.07), seatDarkMat);
    seatBack.position.set(sx, 0.36, -4.08);
    seatBack.rotation.x = -0.12;
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.08), ribMat);
    headrest.position.set(sx, 0.58, -4.06);
    const yokePost = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.28, 8), railMat);
    yokePost.position.set(sx, 0.18, -4.56);
    const yokeBar = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.014, 8, 16, Math.PI * 1.15), seatDarkMat);
    yokeBar.position.set(sx, 0.31, -4.55);
    yokeBar.rotation.z = Math.PI * 0.92;
    interior.add(cushion, seatBack, headrest, yokePost, yokeBar);
  }

  // Overhead Avionics Switch Panel
  const overhead = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.05, 0.56), seatDarkMat);
  overhead.position.set(0, 0.80, -4.35);
  overhead.rotation.x = 0.25;
  interior.add(overhead);

  body.add(interior);

  // Real-Life C-130 Two-Stage Cargo Bay Doors:
  // 1) Lower Cargo Ramp: hinged at forward cargo deck (z=1.65), swings DOWNWARD to touch the tarmac!
  const rampPivot = new THREE.Group();
  rampPivot.position.set(0, -0.46, 1.65);
  const rampDeck = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.08, 1.98), hercMat);
  rampDeck.position.set(0, 0, 0.99);
  rampPivot.add(rampDeck);
  for (const rx of [-0.36, 0.36]) {
    const rRail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 1.82), railMat);
    rRail.position.set(rx, 0.05, 0.92);
    rampPivot.add(rRail);
  }
  // Tapered ramp toes at the aft edge so vehicles/pilots walk smoothly onto the ramp from tarmac
  const rampToe = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.04, 0.24), darkMat);
  rampToe.position.set(0, -0.02, 2.06);
  rampToe.rotation.x = 0.25;
  rampPivot.add(rampToe);
  rampPivot.rotation.x = -0.34; // CLOSED: tilted UP flush with the upswept belly!
  body.add(rampPivot);

  // 2) Upper Aft Cargo Door: hinged at aft edge (z=3.60), swings UPWARD INSIDE the tail ceiling FIRST!
  const upperDoorPivot = new THREE.Group();
  upperDoorPivot.position.set(0, 0.24, 3.60);
  const upperDoor = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.07, 1.62), hercMat);
  upperDoor.position.set(0, 0, -0.81);
  upperDoorPivot.add(upperDoor);
  upperDoorPivot.rotation.x = -0.36; // CLOSED: angled down flush to seal the rear belly!
  body.add(upperDoorPivot);

  // Solid Aft Tailcone Bulkhead Seal behind cargo doorway (z = 3.62) so zero light leaks into tail!
  const aftBulkhead = new THREE.Mesh(new THREE.CircleGeometry(0.76, 24), innerWallMat);
  aftBulkhead.rotation.y = Math.PI;
  aftBulkhead.position.set(0, 0.36, 3.62);
  body.add(aftBulkhead);

  for (const side of [-1, 1]) {
    const sponson = createLoftedFuselage([
      { z: -1.70, y: -0.56, rx: 0.06, ry: 0.10 },
      { z: -1.06, y: -0.56, rx: 0.33, ry: 0.35, flatBottom: 0.85 },
      { z:  1.02, y: -0.56, rx: 0.33, ry: 0.35, flatBottom: 0.85 },
      { z:  1.70, y: -0.50, rx: 0.08, ry: 0.12 }
    ], 24, hercMat, 2);
    sponson.position.x = side * 0.96;
    body.add(sponson);
  }

  const wingR = createAirfoilWing([
    { x: 0.82, y: 0.90, zLead: -1.72, zTrail: 0.50, thick: 0.42 },
    { x: 3.05, y: 0.90, zLead: -1.72, zTrail: 0.50, thick: 0.36 },
    { x: 8.08, y: 1.00, zLead: -1.10, zTrail: 0.14, thick: 0.15 }
  ], hercMat);
  const wingL = wingR.clone();
  wingL.scale.x = -1;
  body.add(wingR, wingL);

  // Working Fowler Flaps & Outboard Ailerons!
  const flaps = createControlSurfacePair({
    xIn: 1.15, xOut: 5.15, yIn: 0.88, yOut: 0.94,
    zHingeIn: 0.50, zHingeOut: 0.36, chordIn: 0.38, chordOut: 0.30, thick: 0.07, material: darkMat
  });
  const ailerons = createControlSurfacePair({
    xIn: 5.30, xOut: 7.88, yIn: 0.94, yOut: 0.99,
    zHingeIn: 0.35, zHingeOut: 0.16, chordIn: 0.26, chordOut: 0.18, thick: 0.05, material: darkMat
  });
  body.add(flaps.left, flaps.right, ailerons.left, ailerons.right);

  const props = [];
  for (const side of [-1, 1]) {
    const tank = createLoftedFuselage([
      { z: -2.00, y: 0.35, rx: 0.04, ry: 0.04 },
      { z: -1.52, y: 0.35, rx: 0.25, ry: 0.25 },
      { z:  0.10, y: 0.35, rx: 0.25, ry: 0.25 },
      { z:  0.62, y: 0.35, rx: 0.04, ry: 0.04 }
    ], 22, hercMat, 2);
    tank.position.x = side * 3.45;
    body.add(tank);

    for (const ex of [2.36, 4.52]) {
      const nac = createLoftedFuselage([
        { z: -2.58, y: 0.76, rx: 0.16, ry: 0.16 },
        { z: -2.20, y: 0.76, rx: 0.35, ry: 0.40 },
        { z: -0.62, y: 0.80, rx: 0.37, ry: 0.42 },
        { z:  0.46, y: 0.84, rx: 0.22, ry: 0.22 }
      ], 26, hercMat, 2);
      nac.position.x = side * ex;
      body.add(nac);

      const scoop = createLoftedFuselage([
        { z: -2.42, y: 0.44, rx: 0.14, ry: 0.08 },
        { z: -2.00, y: 0.44, rx: 0.16, ry: 0.10 },
        { z: -1.55, y: 0.48, rx: 0.10, ry: 0.06 }
      ], 16, darkMat, 2);
      scoop.position.x = side * ex;
      body.add(scoop);

      const propGroup = new THREE.Group();
      propGroup.position.set(side * ex, 0.76, -2.68);
      const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.40, 18), darkMat);
      spinner.rotation.x = -Math.PI / 2;
      propGroup.add(spinner);

      for (let b = 0; b < 4; b++) {
        const bladeWrap = new THREE.Group();
        bladeWrap.rotation.z = (b * Math.PI) / 2;
        const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, 1.12, 8), propMat);
        blade.scale.set(1.0, 1.0, 0.25);
        blade.position.y = 0.60;
        const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.056, 0.11, 8), tipMat);
        tip.scale.set(1.0, 1.0, 0.28);
        tip.position.y = 1.14;
        bladeWrap.add(blade, tip);
        propGroup.add(bladeWrap);
      }
      body.add(propGroup);
      props.push(propGroup);
    }
  }

  const vFin = createAirfoilFin([
    { y: 0.70, zLead: 2.30, zTrail: 5.62, thick: 0.30 },
    { y: 1.52, zLead: 3.58, zTrail: 5.70, thick: 0.23 },
    { y: 4.02, zLead: 4.68, zTrail: 5.76, thick: 0.10 }
  ], hercMat);
  body.add(vFin);

  const hStabR = createAirfoilWing([
    { x: 0.26, y: 0.80, zLead: 4.25, zTrail: 5.75, thick: 0.17 },
    { x: 3.22, y: 0.83, zLead: 4.68, zTrail: 5.60, thick: 0.085 }
  ], hercMat);
  const hStabL = hStabR.clone();
  hStabL.scale.x = -1;
  body.add(hStabR, hStabL);

  const gear = createLandingGearSet({
    nose: { z: -4.74, yTop: -0.66, height: 0.56, wheelR: 0.20, wheelW: 0.14, strutR: 0.08, dual: true },
    main: { x: 1.00, z: -0.10, yTop: -0.76, height: 0.44, wheelR: 0.27, wheelW: 0.18, strutR: 0.10, tandem: true }
  });
  body.add(gear);

  alignToGround(body);
  const yOff = body.position.y;

  const controls = {
    setAilerons(val) {
      const a = THREE.MathUtils.clamp(val, -1, 1) * 0.45;
      ailerons.left.rotation.x = a;
      ailerons.right.rotation.x = -a;
    },
    setFlaps(val) {
      const f = THREE.MathUtils.clamp(val, 0, 1) * 0.72;
      flaps.left.rotation.x = -f;
      flaps.right.rotation.x = -f;
    },
    setDoors(val) {
      const v = THREE.MathUtils.clamp(val, 0, 1);
      // Real-life C-130 two-stage sequence:
      // Stage 1 (0.0 -> 0.55): Upper aft cargo door swings UPWARD into the upper tail fuselage ceiling!
      const upperT = THREE.MathUtils.clamp(v / 0.55, 0, 1);
      upperDoorPivot.rotation.x = THREE.MathUtils.lerp(-0.36, 0.34, upperT);
      // Stage 2 (0.30 -> 1.00): Lower cargo ramp swings DOWNWARD until the ramp toes rest on the tarmac!
      const rampT = THREE.MathUtils.clamp((v - 0.30) / 0.70, 0, 1);
      rampPivot.rotation.x = THREE.MathUtils.lerp(-0.34, 0.51, rampT);
    },
    setCargoLoad(t01) {
      // 0 = Staging outside on tarmac / rolling up the ramp between the 2 rails; 1 = Loaded & locked inside!
      const loadT = THREE.MathUtils.clamp(t01, 0, 1);
      const offsetZ = (1 - loadT) * 3.15;
      for (let i = 0; i < cargoPallets.length; i++) {
        const z = cargoBaseZs[i] + offsetZ;
        const p = cargoPallets[i];
        p.position.x = 0; // Always centered strictly between the two roller rails!
        p.position.z = z;
        if (z <= 1.65) {
          p.position.y = -0.43;
          p.rotation.x = 0;
        } else if (z <= 3.63) {
          // Follow exact slope of the lowered cargo ramp between its two rails!
          const distOnRamp = z - 1.65;
          const rampAng = rampPivot.rotation.x;
          p.position.y = -0.43 - distOnRamp * Math.sin(rampAng);
          p.rotation.x = rampAng;
        } else {
          // Resting on the tarmac just behind the ramp toes
          p.position.y = -yOff + 0.02;
          p.rotation.x = 0;
        }
      }
    }
  };

  // Exact world-space walk-through elevation helper for first-person cabin walk & cockpit seating!
  const walkInfo = {
    startPos: new THREE.Vector3(0, 0.88, 4.45),
    pilotSeatEye: new THREE.Vector3(-0.33, yOff + 0.70, -4.18),
    getEyeY(z) {
      // Smoothly follow: Ground/Ramp (z > 1.68) -> Cargo Deck -> 4-Step Stairs (-3.1..-3.75) -> Flight Deck
      if (z > 3.55) return 0.72;
      if (z > 1.68) {
        const t = (3.55 - z) / (3.55 - 1.68);
        return THREE.MathUtils.lerp(0.72, yOff + 0.36, t);
      }
      if (z > -3.10) return yOff + 0.36;
      if (z > -3.78) {
        const t = (-3.10 - z) / (-3.10 - (-3.78));
        return THREE.MathUtils.lerp(yOff + 0.36, yOff + 0.66, t);
      }
      return yOff + 0.66;
    }
  };

  return { group: root, gear, afterburners: [], props, swingWings: null, controls, walkInfo };
}

/* ============================================================================
 * 6. CESSNA 172 SKYHAWK TRAINER (Trick Mode Easy Beginner Aircraft!)
 * High strut-braced wing, spinning front prop, dual-seat trainer cockpit,
 * working flaps/ailerons & forgiving tricycle landing gear.
 * ============================================================================ */
export function buildCessnaTrainerBlueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.32, metalness: 0.14 });
  const blueMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.36, metalness: 0.22 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.40, metalness: 0.18 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.50, metalness: 0.45 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.85 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc, roughness: 0.06, metalness: 0.65, transparent: true, opacity: 0.40
  });

  // Smooth classic Cessna 172 fuselage (tapered tailboom + full cabin)
  const fuselage = createLoftedFuselage([
    { z: -3.25, y:  0.00, rx: 0.08, ry: 0.08 },
    { z: -3.00, y:  0.00, rx: 0.36, ry: 0.32, flatBottom: 0.6 },
    { z: -2.15, y:  0.05, rx: 0.48, ry: 0.42, flatBottom: 0.75 },
    { z: -1.45, y:  0.22, rx: 0.54, ry: 0.58, flatBottom: 0.80 }, // Cabin windshield brow
    { z: -0.15, y:  0.20, rx: 0.54, ry: 0.56, flatBottom: 0.80 },
    { z:  0.75, y:  0.08, rx: 0.42, ry: 0.38 },                   // Rear cabin step-down!
    { z:  2.20, y:  0.06, rx: 0.24, ry: 0.24 },
    { z:  3.35, y:  0.08, rx: 0.10, ry: 0.12 }
  ], 34, whiteMat, 3);
  body.add(fuselage);

  // Bright Sky-Blue & Safety-Yellow Training Cheatline Stripes along both sides
  for (const side of [-1, 1]) {
    const blueStripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 4.6), blueMat);
    blueStripe.position.set(side * 0.49, 0.02, -0.35);
    const yelStripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 4.4), yellowMat);
    yelStripe.position.set(side * 0.50, -0.07, -0.35);
    body.add(blueStripe, yelStripe);
  }

  // Dual-Seat Trainer Cockpit Interior + Wraparound Cabin Glass
  body.add(createCockpitInterior({ x: 0, y: 0.08, z: -0.92, scale: 0.92, dual: true, hasHUD: false }));
  const cabinGlass = createLoftedFuselage([
    { z: -1.78, y: 0.32, rx: 0.34, ry: 0.18 },
    { z: -1.20, y: 0.48, rx: 0.53, ry: 0.28 },
    { z: -0.15, y: 0.46, rx: 0.52, ry: 0.25 },
    { z:  0.48, y: 0.34, rx: 0.38, ry: 0.16 }
  ], 26, glassMat, 2);
  body.add(cabinGlass);

  // High-Mounted Straight Forgiving Cessna NACA Wing (Span ~8.4u)
  const wingR = createAirfoilWing([
    { x: 0.36, y: 0.72, zLead: -1.32, zTrail: -0.14, thick: 0.22 },
    { x: 2.35, y: 0.76, zLead: -1.32, zTrail: -0.14, thick: 0.20 },
    { x: 4.25, y: 0.82, zLead: -1.20, zTrail: -0.26, thick: 0.12 }
  ], whiteMat);
  const wingL = wingR.clone();
  wingL.scale.x = -1;
  body.add(wingR, wingL);

  // High-visibility Yellow Wingtips & Classic Diagonal Cessna Wing Lift Struts!
  for (const side of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.88), yellowMat);
    tip.position.set(side * 4.24, 0.82, -0.74);
    body.add(tip);

    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.22, 8), blueMat);
    strut.position.set(side * 1.38, 0.28, -0.78);
    strut.rotation.z = side * -1.06;
    body.add(strut);
  }

  // Working Hinged Flaps & Ailerons
  const flaps = createControlSurfacePair({
    xIn: 0.55, xOut: 2.25, yIn: 0.72, yOut: 0.76,
    zHingeIn: -0.15, zHingeOut: -0.15, chordIn: 0.24, chordOut: 0.24, thick: 0.045, material: blueMat
  });
  const ailerons = createControlSurfacePair({
    xIn: 2.35, xOut: 4.08, yIn: 0.76, yOut: 0.81,
    zHingeIn: -0.15, zHingeOut: -0.24, chordIn: 0.22, chordOut: 0.16, thick: 0.04, material: blueMat
  });
  body.add(flaps.left, flaps.right, ailerons.left, ailerons.right);

  // Swept Cessna Vertical Stabilizer + Horizontal Tailplane
  const vFin = createAirfoilFin([
    { y: 0.10, zLead: 1.45, zTrail: 3.30, thick: 0.14 },
    { y: 0.55, zLead: 2.25, zTrail: 3.32, thick: 0.12 },
    { y: 1.62, zLead: 2.75, zTrail: 3.38, thick: 0.06 }
  ], blueMat);
  body.add(vFin);

  const hStabR = createAirfoilWing([
    { x: 0.08, y: 0.14, zLead: 2.48, zTrail: 3.32, thick: 0.09 },
    { x: 1.55, y: 0.14, zLead: 2.66, zTrail: 3.30, thick: 0.05 }
  ], whiteMat);
  const hStabL = hStabR.clone();
  hStabL.scale.x = -1;
  body.add(hStabR, hStabL);

  // Spinning Front 2-Blade Trainer Propeller + Chrome Spinner
  const propGroup = new THREE.Group();
  propGroup.position.set(0, 0.00, -3.32);
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.38, 18), chromeMat);
  spinner.rotation.x = -Math.PI / 2;
  propGroup.add(spinner);

  for (let b = 0; b < 2; b++) {
    const bw = new THREE.Group();
    bw.rotation.z = b * Math.PI;
    const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.065, 0.92, 8), darkMat);
    blade.scale.set(1.0, 1.0, 0.22);
    blade.position.y = 0.48;
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.046, 0.10, 8), yellowMat);
    tip.scale.set(1.0, 1.0, 0.25);
    tip.position.y = 0.92;
    bw.add(blade, tip);
    propGroup.add(bw);
  }
  body.add(propGroup);

  // Fixed Tricycle Trainer Landing Gear
  const gear = createLandingGearSet({
    nose: { z: -2.45, yTop: -0.24, height: 0.64, wheelR: 0.16, wheelW: 0.11, strutR: 0.05, dual: false },
    main: { x: 0.95, z: -0.55, yTop: -0.26, height: 0.62, wheelR: 0.18, wheelW: 0.12, strutR: 0.055, dual: false }
  });
  body.add(gear);

  alignToGround(body);

  const controls = {
    setAilerons(val) {
      const a = THREE.MathUtils.clamp(val, -1, 1) * 0.42;
      ailerons.left.rotation.x = a;
      ailerons.right.rotation.x = -a;
    },
    setFlaps(val) {
      const f = THREE.MathUtils.clamp(val, 0, 1) * 0.68;
      flaps.left.rotation.x = -f;
      flaps.right.rotation.x = -f;
    },
    setDoors() {}
  };

  return { group: root, gear, afterburners: [], props: [propGroup], swingWings: null, controls };
}

/* ============================================================================
 * UNIFIED SEAMLESS BOEING 747 DOUBLE-DECK FUSELAGE MESH + UV LIVERY SKIN
 * Blends the main widebody fuselage and upper-deck hump into ONE continuous,
 * organic double-deck 3D mesh (no overlapping separate tubes or boxy stripes!).
 * ============================================================================ */
function getB747SkinTexture(isFreighter) {
  const key = isFreighter ? 'b747f_skin_v2' : 'b747_skin_v2';
  if (_texCache.has(key)) return _texCache.get(key);

  const W = 2048, H = 1024;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');

  // Clean aerospace glossy white base + subtle silver belly shading
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, W, H);

  // Subtle metallic lower belly band around u = 0.75 (bottom of hull)
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, H * 0.64, W, H * 0.22);

  // Subtle fuselage circumferential frame lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1.5;
  for (let x = 48; x < W; x += 48) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }

  // Helper: map real 3D (z, degFromTop, side) -> exact (canvasX, canvasY) on unified fuselage!
  const uvPt = (z, degFromTop, side) => {
    const vLen = (z + 14.13) / 28.26;
    const u = 0.25 - side * (degFromTop / 360);
    return [vLen * W, u * H];
  };

  // Helper to paint symmetric bands on BOTH Starboard (u ~ 0 / 1) and Port (u ~ 0.5)
  const paintSideBand = (uOffsetFromEquator, thicknessU, xStartFrac, xEndFrac, color) => {
    ctx.fillStyle = color;
    const x0 = W * xStartFrac;
    const xw = W * (xEndFrac - xStartFrac);
    const th = H * thicknessU;
    let yStbd = ((uOffsetFromEquator % 1) + 1) % 1;
    ctx.fillRect(x0, H * yStbd - th * 0.5, xw, th);
    if (yStbd < 0.06) ctx.fillRect(x0, H * (yStbd + 1) - th * 0.5, xw, th);
    if (yStbd > 0.94) ctx.fillRect(x0, H * (yStbd - 1) - th * 0.5, xw, th);
    const yPort = 0.5 - uOffsetFromEquator;
    ctx.fillRect(x0, H * yPort - th * 0.5, xw, th);
  };

  if (isFreighter) {
    // Windowless Cargo Freighter Bold Navy & Orange Cheatlines wrapped flush on the skin!
    paintSideBand(0.015, 0.036, 0.06, 0.86, '#1e3a8a');
    paintSideBand(0.042, 0.016, 0.06, 0.86, '#ea580c');
    // Subtle flush Nose Cargo Door split seam line at z = -12.00
    const [nx] = uvPt(-12.00, 0, 1);
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(nx, 0); ctx.lineTo(nx, H); ctx.stroke();
    // Flush Port-Side L1 Crew Entry Door outline (z = -9.95, port side u ~ 0.47)
    const [dx] = uvPt(-9.95, 90, -1);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.strokeRect(dx - 16, H * 0.455, 32, 46);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(dx - 8, H * 0.475, 16, 6);
  } else {
    // Passenger 747-400 Classic Blue Cheatline + Crisp Main & Upper-Deck Window Rows!
    paintSideBand(0.012, 0.032, 0.08, 0.88, '#0369a1');
    ctx.fillStyle = '#0f172a';
    for (let wx = 0.11; wx <= 0.84; wx += 0.014) {
      for (const uy of [0.055, 0.5 - 0.055]) {
        ctx.fillRect(W * wx, H * uy - 7, 13, 14);
      }
    }
    for (let wx = 0.17; wx <= 0.34; wx += 0.016) {
      for (const uy of [0.155, 0.5 - 0.155]) {
        ctx.fillRect(W * wx, H * uy - 6, 13, 12);
      }
    }
  }

  // =========================================================================
  // FLUSH PHOTO-ACCURATE 6-PANE BOEING 747 WINDSHIELD (ZERO GAPS / ZERO PROTRUSIONS!)
  // Draws brushed riveted aluminum outer retainer frames + dark rubber gaskets
  // flush on the smooth curved hull, then punches clean alpha=0 window openings!
  // =========================================================================
  const tracePoly = (pts) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  };

  for (const side of [-1, 1]) {
    // Pane #1: Main pentagonal V-notched forward windshield (clean solid center post!)
    const p1 = [
      uvPt(-11.24,  4.2, side),
      uvPt(-11.18, 21.0, side),
      uvPt(-11.08, 38.0, side),
      uvPt(-11.54, 44.0, side),
      uvPt(-11.80, 21.0, side),
      uvPt(-11.76,  4.2, side)
    ];
    // Pane #2: Narrow tapered forward-side window
    const p2 = [
      uvPt(-11.04, 41.8, side),
      uvPt(-10.84, 49.5, side),
      uvPt(-11.12, 57.5, side),
      uvPt(-11.48, 47.8, side)
    ];
    // Pane #3: Longer aft rectangular/trapezoidal side window
    const p3 = [
      uvPt(-10.76, 51.5, side),
      uvPt(-10.34, 54.0, side),
      uvPt(-10.40, 61.5, side),
      uvPt(-11.02, 59.5, side)
    ];

    // 1. Brushed Aluminum Outer Retainer Frames (flush on hull!)
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#cbd5e1';
    for (const [poly, lw] of [[p1, 16], [p2, 12], [p3, 12]]) {
      tracePoly(poly);
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    // Subtle dark metallic panel border & rivets along Pane #1 retainer
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    tracePoly(p1);
    ctx.stroke();

    // 2. Crisp Dark Rubber Inner Gasket Seal
    ctx.strokeStyle = '#0f172a';
    for (const [poly, lw] of [[p1, 7], [p2, 5.5], [p3, 5.5]]) {
      tracePoly(poly);
      ctx.lineWidth = lw;
      ctx.stroke();
    }

    // 3. Punch Razor-Sharp Transparent Window Openings (alpha = 0) straight through the hull!
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000000';
    for (const poly of [p1, p2, p3]) {
      tracePoly(poly);
      ctx.fill();
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _texCache.set(key, tex);
  return tex;
}

function createB747UnifiedFuselage(rawStations, radialSegs = 48, material, subSteps = 3, skipQuad = null, zRange = [-14.13, 14.13]) {
  // Smoothly interpolate all cross-section + double-deck hump parameters via Catmull-Rom
  const stations = [];
  const n = rawStations.length;
  for (let i = 0; i < n - 1; i++) {
    const s0 = rawStations[Math.max(0, i - 1)];
    const s1 = rawStations[i];
    const s2 = rawStations[i + 1];
    const s3 = rawStations[Math.min(n - 1, i + 2)];
    for (let k = 0; k < subSteps; k++) {
      const t = k / subSteps;
      stations.push({
        z: _catmull(s0.z, s1.z, s2.z, s3.z, t),
        y: _catmull(s0.y || 0, s1.y || 0, s2.y || 0, s3.y || 0, t),
        rx: Math.max(0.002, _catmull(s0.rx, s1.rx, s2.rx, s3.rx, t)),
        ry: Math.max(0.002, _catmull(s0.ry, s1.ry, s2.ry, s3.ry, t)),
        humpH: Math.max(0, THREE.MathUtils.lerp(s1.humpH || 0, s2.humpH || 0, t * t * (3 - 2 * t))),
        humpPinch: Math.max(0, THREE.MathUtils.lerp(s1.humpPinch || 0, s2.humpPinch || 0, t * t * (3 - 2 * t)))
      });
    }
  }
  stations.push(rawStations[n - 1]);

  const evalPoint = (s, theta, push = 0) => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    let px = cosT * (s.rx + push);
    let py = s.y + sinT * (s.ry + push);
    if (s.humpH > 0.001 && sinT > 0) {
      const lobe = Math.pow(sinT, 1.55);
      py += s.humpH * lobe;
      if (s.humpPinch > 0.001 && sinT > 0.15) {
        const waist = Math.sin(Math.PI * THREE.MathUtils.clamp((sinT - 0.15) / 0.85, 0, 1));
        px *= (1 - s.humpPinch * waist);
      }
    }
    return new THREE.Vector3(px, py, s.z);
  };

  // Exact surface sampler at any (z, theta) so cockpit windows sit 100% flush on the unified mesh!
  const samplePoint = (z, theta, push = 0) => {
    let idx = 0;
    while (idx < stations.length - 2 && stations[idx + 1].z < z) idx++;
    const a = stations[idx];
    const b = stations[Math.min(stations.length - 1, idx + 1)];
    const t = THREE.MathUtils.clamp((z - a.z) / Math.max(1e-5, b.z - a.z), 0, 1);
    const s = {
      z,
      y: THREE.MathUtils.lerp(a.y, b.y, t),
      rx: THREE.MathUtils.lerp(a.rx, b.rx, t),
      ry: THREE.MathUtils.lerp(a.ry, b.ry, t),
      humpH: THREE.MathUtils.lerp(a.humpH, b.humpH, t),
      humpPinch: THREE.MathUtils.lerp(a.humpPinch, b.humpPinch, t)
    };
    return evalPoint(s, theta, push);
  };

  const rings = stations.length;
  const cols = radialSegs + 1;
  const positions = [];
  const uvs = [];
  const indices = [];
  const zSpan = Math.max(0.001, zRange[1] - zRange[0]);

  for (let i = 0; i < rings; i++) {
    const s = stations[i];
    const vLen = THREE.MathUtils.clamp((s.z - zRange[0]) / zSpan, 0, 1);
    for (let j = 0; j < cols; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const p = evalPoint(s, theta, 0);
      positions.push(p.x, p.y, p.z);
      uvs.push(vLen, u);
    }
  }

  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      if (skipQuad) {
        const mx = (positions[a * 3] + positions[b * 3] + positions[c * 3] + positions[d * 3]) * 0.25;
        const my = (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1] + positions[d * 3 + 1]) * 0.25;
        const mz = (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2] + positions[d * 3 + 2]) * 0.25;
        const thetaMid = ((j + 0.5) / radialSegs) * Math.PI * 2;
        if (skipQuad(mx, my, mz, thetaMid)) continue;
      }
      // Outward-facing winding for increasing Z!
      indices.push(a, d, b, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.userData.samplePoint = samplePoint;
  return mesh;
}

/* ============================================================================
 * BOEING 747-400 / 747-400F PHOTO-ACCURATE 6-PANE FLIGHT DECK & WINDSHIELD
 * Matches real 747 wrap-around 6-pane glass:
 *   - Twin large pentagonal/V-notched main forward windshields (#1 L/R)
 *   - Twin narrow tapered forward-side windows (#2 L/R)
 *   - Twin longer aft side cockpit windows (#3 L/R)
 *   - Riveted aluminum retainer frames, dark rubber seals, center post & twin wipers
 *   - Configured 747-400 6-screen EFIS/EICAS glass cockpit, 4-lever throttle
 *     quadrant, MCP glare shield, overhead switch panel, yokes & pilot seats!
 * ============================================================================ */
function createB747FlightDeck(zShift = 0, hullMat = null, samplePoint = null) {
  const deck = new THREE.Group();
  deck.position.z = zShift;

  const frameAlumMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.34, metalness: 0.68 });
  const rubberSealMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.82, metalness: 0.15 });
  const wiperMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.45, metalness: 0.55 });
  const clipMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.82 });
  // Dark smoky-blue reflective laminated cockpit glass (realistic outside, clear from inside!)
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f1e36,
    roughness: 0.06,
    metalness: 0.80,
    transparent: true,
    opacity: 0.54,
    side: THREE.DoubleSide,
    depthWrite: false
  });

  const makeQuad = (a, b, c, d, mat, outwardRef = null) => {
    let p1 = b, p3 = d;
    if (outwardRef) {
      const e1 = new THREE.Vector3().subVectors(b, a);
      const e2 = new THREE.Vector3().subVectors(c, a);
      const norm = new THREE.Vector3().crossVectors(e1, e2);
      const mid = new THREE.Vector3().add(a).add(b).add(c).add(d).multiplyScalar(0.25);
      if (norm.dot(mid.sub(outwardRef)) < 0) { p1 = d; p3 = b; }
    }
    const geo = new THREE.BufferGeometry();
    const verts = new Float32Array([
      a.x, a.y, a.z,  p1.x, p1.y, p1.z,  c.x, c.y, c.z,
      a.x, a.y, a.z,  c.x, c.y, c.z,  p3.x, p3.y, p3.z
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, mat);
  };

  const addBar = (pA, pB, thick, depth, mat) => {
    const dir = new THREE.Vector3().subVectors(pB, pA);
    const len = dir.length();
    if (len < 1e-4) return;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(thick, depth, len + thick * 0.55), mat);
    bar.position.copy(pA).add(pB).multiplyScalar(0.5);
    bar.lookAt(pB);
    deck.add(bar);
  };

  // Sample directly on the unified 747 fuselage mesh so glass & wipers hug 100% flush!
  const pt = (z, degFromTop, side, push = -0.012) => {
    const theta = Math.PI * 0.5 - side * THREE.MathUtils.degToRad(degFromTop);
    return samplePoint ? samplePoint(z, theta, push) : new THREE.Vector3(side * 0.3, 1.45, z);
  };

  const cTop = pt(-11.24, 0, 1, 0);
  const cBot = pt(-11.78, 0, 1, 0);

  // Smooth, curved recessed inner laminated cockpit glass sheet (strictly inside the alpha-cut 6-pane hull!)
  // Zero protruding boxes, zero crossing wiper bars, zero gaps — 100% fluid aerospace glass!
  const zSegs = 12;
  const aSegs = 28;
  const gPos = [];
  const gIdx = [];
  for (let iz = 0; iz <= zSegs; iz++) {
    const z = THREE.MathUtils.lerp(-11.84, -10.32, iz / zSegs);
    for (let ia = 0; ia <= aSegs; ia++) {
      const deg = THREE.MathUtils.lerp(-63, 63, ia / aSegs);
      const p = pt(z, Math.abs(deg), deg >= 0 ? 1 : -1, -0.022);
      gPos.push(p.x, p.y, p.z);
    }
  }
  for (let iz = 0; iz < zSegs; iz++) {
    for (let ia = 0; ia < aSegs; ia++) {
      const a = iz * (aSegs + 1) + ia;
      const b = (iz + 1) * (aSegs + 1) + ia;
      const c = (iz + 1) * (aSegs + 1) + (ia + 1);
      const d = iz * (aSegs + 1) + (ia + 1);
      gIdx.push(a, d, b, b, d, c);
    }
  }
  const glassGeo = new THREE.BufferGeometry();
  glassGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
  glassGeo.setIndex(gIdx);
  glassGeo.computeVertexNormals();
  deck.add(new THREE.Mesh(glassGeo, glassMat));

  // =========================================================================
  // CONFIGURED BOEING 747-400 UPPER-DECK FLIGHT DECK INTERIOR
  // Derived directly from the unified fuselage's sampled windshield sill & brow!
  // =========================================================================
  const ySill = cBot.y;
  const yBrow = cTop.y;
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.25 });
  const boeingGreyMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.68, metalness: 0.22 });
  const seatLeatherMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 });
  const seatFrameMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55, metalness: 0.55 });
  const pfdMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const ndMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const eicasMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const mcpGlowMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  // Sculpted 747-400 Glare Shield & Autopilot MCP (tucked cleanly inside the curved nose brow!)
  const glareShield = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.050, 0.24), panelMat);
  glareShield.position.set(0, ySill - 0.025, -11.42);
  deck.add(glareShield);
  const mcpStrip = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.030, 0.022), mcpGlowMat);
  mcpStrip.position.set(0, ySill - 0.042, -11.295);
  deck.add(mcpStrip);

  // Main Slanted Avionics Dash + 6-Screen Boeing 747-400 EFIS/EICAS Glass Cockpit (100% inside hull!)
  const mainDash = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.25, 0.18), boeingGreyMat);
  mainDash.position.set(0, ySill - 0.16, -11.38);
  mainDash.rotation.x = -0.22;
  deck.add(mainDash);

  const screenSpecs = [
    { x: -0.35, y: ySill - 0.14, mat: pfdMat },   // Captain PFD
    { x: -0.21, y: ySill - 0.14, mat: ndMat },    // Captain ND
    { x:  0.00, y: ySill - 0.11, mat: eicasMat }, // Upper EICAS (4-Engine CF6)
    { x:  0.00, y: ySill - 0.22, mat: eicasMat }, // Lower EICAS (Systems)
    { x:  0.21, y: ySill - 0.14, mat: ndMat },    // First Officer ND
    { x:  0.35, y: ySill - 0.14, mat: pfdMat }    // First Officer PFD
  ];
  for (const sc of screenSpecs) {
    const scr = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.090, 0.014), sc.mat);
    scr.position.set(sc.x, sc.y, -11.285);
    scr.rotation.x = -0.22;
    deck.add(scr);
  }

  // Overhead Switch Panel (tucked cleanly inside the curved upper-deck roof with zero protrusion!)
  const overhead = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.040, 0.46), boeingGreyMat);
  overhead.position.set(0, yBrow - 0.055, -10.86);
  overhead.rotation.x = 0.28;
  deck.add(overhead);
  for (let r = 0; r < 4; r++) {
    const swRow = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.012, 0.036), r % 2 === 0 ? mcpGlowMat : pfdMat);
    swRow.position.set(0, yBrow - 0.095 + r * 0.026, -11.02 + r * 0.095);
    swRow.rotation.x = 0.28;
    deck.add(swRow);
  }

  // Center Control Pedestal with 4-Engine Quad Throttle Levers & Dual FMC/CDU Screens!
  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.62), panelMat);
  pedestal.position.set(0, 1.05, -11.04);
  deck.add(pedestal);
  for (let e = 0; e < 4; e++) {
    const tx = -0.054 + e * 0.036;
    const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.11, 6), clipMat);
    lever.position.set(tx, 1.20, -11.12);
    lever.rotation.x = -0.28;
    const knob = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.016, 0.022), wiperMat);
    knob.position.set(tx, 1.25, -11.14);
    deck.add(lever, knob);
  }
  for (const fx of [-0.06, 0.06]) {
    const cdu = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.015, 0.11), ndMat);
    cdu.position.set(fx, 1.168, -10.92);
    deck.add(cdu);
  }

  // Captain (Left) & First Officer (Right) Control Yokes, Side Consoles & Pilot Seats
  for (const side of [-1, 1]) {
    const px = side * 0.29;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.26, 8), seatFrameMat);
    col.position.set(px, 1.07, -11.18);
    col.rotation.x = 0.12;
    const crossbar = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.022, 0.022), wiperMat);
    crossbar.position.set(px, 1.20, -11.16);
    const hornL = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.09, 0.022), wiperMat);
    hornL.position.set(px - 0.085, 1.235, -11.16);
    const hornR = hornL.clone();
    hornR.position.x = px + 0.085;
    deck.add(col, crossbar, hornL, hornR);

    const sideCon = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.56), panelMat);
    sideCon.position.set(side * 0.58, 1.11, -10.82);
    deck.add(sideCon);

    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.28), seatLeatherMat);
    cushion.position.set(px, 1.12, -10.90);
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.36, 0.07), seatLeatherMat);
    backrest.position.set(px, 1.32, -10.78);
    backrest.rotation.x = -0.10;
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.06), seatFrameMat);
    headrest.position.set(px, 1.52, -10.76);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.14, 8), seatFrameMat);
    base.position.set(px, 1.03, -10.90);
    deck.add(cushion, backrest, headrest, base);
  }

  return deck;
}

/* ============================================================================
 * 7. BOEING 747-400 "QUEEN OF THE SKIES" (True 1:1 Scale: Len 28.26u, Span 25.78u)
 * Iconic upper-deck hump, 4 underwing turbofans, canted 747-400 winglets,
 * dual-deck passenger windows, cockpit interior, working flaps/ailerons & cargo door!
 * ============================================================================ */
export function buildB747Blueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: getB747SkinTexture(false),
    roughness: 0.28,
    metalness: 0.18,
    alphaTest: 0.5,
    transparent: false,
    opacity: 1.0
  });
  const bellyMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.34, metalness: 0.42 });
  const blueTailMat = new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.34, metalness: 0.24 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.48, metalness: 0.45 });
  const intakeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.85 });

  // ONE CONTINUOUS, WATERTIGHT, MIRROR-SMOOTH BOEING 747-400 UNIFIED FUSELAGE MESH!
  const fuselage = createB747UnifiedFuselage([
    { z: -14.13, y: -0.18, rx: 0.02, ry: 0.02, humpH: 0.00, humpPinch: 0.00 },
    { z: -13.65, y: -0.15, rx: 0.56, ry: 0.52, humpH: 0.00, humpPinch: 0.00 },
    { z: -12.60, y: -0.05, rx: 1.06, ry: 0.98, humpH: 0.00, humpPinch: 0.00 },
    { z: -11.85, y:  0.00, rx: 1.22, ry: 1.14, humpH: 0.14, humpPinch: 0.06 },
    { z: -11.20, y:  0.03, rx: 1.29, ry: 1.24, humpH: 0.48, humpPinch: 0.17 },
    { z: -10.20, y:  0.04, rx: 1.32, ry: 1.32, humpH: 0.60, humpPinch: 0.21 },
    { z:  -5.40, y:  0.04, rx: 1.32, ry: 1.32, humpH: 0.56, humpPinch: 0.20 },
    { z:  -3.60, y:  0.04, rx: 1.32, ry: 1.34, humpH: 0.22, humpPinch: 0.10 },
    { z:  -2.20, y:  0.04, rx: 1.32, ry: 1.34, humpH: 0.00, humpPinch: 0.00 },
    { z:   5.80, y:  0.04, rx: 1.32, ry: 1.34, humpH: 0.00, humpPinch: 0.00 },
    { z:   9.80, y:  0.22, rx: 1.04, ry: 1.08, humpH: 0.00, humpPinch: 0.00 },
    { z:  12.60, y:  0.54, rx: 0.54, ry: 0.58, humpH: 0.00, humpPinch: 0.00 },
    { z:  14.13, y:  0.72, rx: 0.06, ry: 0.08, humpH: 0.00, humpPinch: 0.00 }
  ], 64, whiteMat, 4, null);
  body.add(fuselage);

  // =========================================================================
  // FULL 4-CLASS DOUBLE-DECK BOEING 747-400 INTERIOR (Matches 403-Pax Seatmap!)
  // =========================================================================
  const cabinGroup = new THREE.Group();
  const carpetMainMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.9 });
  const aisleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
  const galleyMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.55, metalness: 0.2 });
  const lavMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.6 });
  const stairMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.65 });

  // Main Deck Cabin Floor (y = -0.28, spans nose First Class to aft Economy)
  const mainDeckFloor = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.05, 22.8), carpetMainMat);
  mainDeckFloor.position.set(0, -0.28, -1.6);
  cabinGroup.add(mainDeckFloor);

  // Twin Main-Deck Walk Aisles (Port & Starboard corridors)
  for (const ax of [-0.52, 0.52]) {
    const aisle = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 20.6), aisleMat);
    aisle.position.set(ax, -0.275, -0.6);
    cabinGroup.add(aisle);
  }

  // Upper Deck ("The Bubble") Cabin Floor (y = +0.96, z = -11.4 .. -3.8)
  const upperDeckFloor = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.05, 7.6), carpetMainMat);
  upperDeckFloor.position.set(0, 0.96, -7.6);
  cabinGroup.add(upperDeckFloor);

  const upperAisle = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.055, 6.2), aisleMat);
  upperAisle.position.set(0, 0.965, -7.2);
  cabinGroup.add(upperAisle);

  // Iconic 747 Curved/Stepped Staircase connecting Main Deck (z=-5.9) -> Upper Deck (z=-4.4)!
  for (let s = 0; s < 10; s++) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.14), stairMat);
    st.position.set(-0.22, -0.18 + s * 0.125, -5.85 + s * 0.14);
    cabinGroup.add(st);
  }

  // Galley & Lavatory Blocks (Forward, Mid-Cabin & Aft per seatmap!)
  const addGalleyBlock = (x, y, z, w, h, d, isLav = false) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), isLav ? lavMat : galleyMat);
    b.position.set(x, y + h * 0.5, z);
    cabinGroup.add(b);
  };
  // Main deck forward, mid, and aft galley/lavatory dividers
  addGalleyBlock( 0.0, -0.25, -9.85, 0.72, 0.68, 0.72, true);
  addGalleyBlock( 0.0, -0.25, -6.15, 0.76, 0.70, 0.78, false);
  addGalleyBlock( 0.0, -0.25,  1.25, 0.80, 0.70, 0.95, true);
  addGalleyBlock(-0.88, -0.25, 5.25, 0.42, 0.68, 0.65, true);
  addGalleyBlock( 0.88, -0.25, 5.25, 0.42, 0.68, 0.65, true);
  addGalleyBlock( 0.0, -0.25,  9.55, 1.35, 0.70, 0.85, false); // Aft main galley
  // Upper deck rear galley & lavatory
  addGalleyBlock( 0.45, 0.99, -4.35, 0.46, 0.56, 0.75, true);

  // Helper: Batch-instance all 403-seat-style color-coded passenger seats for 60 FPS!
  const seatGeo = new THREE.BoxGeometry(1, 1, 1);
  const seatSpecs = []; // { x, y, z, sx, sy, sz, colorHex }
  const pushSeat = (x, y, z, w, h, d, hex) => {
    // Seat cushion + high seatback
    seatSpecs.push({ x, y: y + h * 0.28, z, sx: w, sy: h * 0.36, sz: d, hex });
    seatSpecs.push({ x, y: y + h * 0.68, z: z + d * 0.34, sx: w, sy: h * 0.62, sz: d * 0.32, hex });
  };

  // 1) FIRST CLASS (Nose Zone, z = -12.4 .. -10.5) — Spacious Beige/Gold Lie-Flat Suites!
  const cFirst = 0xc2b29f;
  for (const [fx, fz] of [
    [-0.48, -12.35], [0.48, -12.35],
    [-0.78, -11.55], [0.78, -11.55],
    [-0.86, -10.75], [-0.22, -10.75], [0.22, -10.75], [0.86, -10.75]
  ]) {
    pushSeat(fx, -0.25, fz, 0.28, 0.38, 0.42, cFirst);
  }

  // 2) MAIN DECK BUSINESS CLASS (z = -9.1 .. -6.8) — Wide Silver-Grey 2-3-2 Recliners!
  const cBiz = 0x94a3b8;
  for (let rz = -9.05; rz <= -6.95; rz += 0.68) {
    for (const bx of [-0.94, -0.70, -0.24, 0.0, 0.24, 0.70, 0.94]) {
      pushSeat(bx, -0.25, rz, 0.20, 0.34, 0.34, cBiz);
    }
  }

  // 3) ECONOMY PLUS (z = -5.45 .. -3.35) — Light Sky-Blue 3-4-3 Twin-Aisle!
  const cEcoPlus = 0x38bdf8;
  for (let rz = -5.35; rz <= -3.55; rz += 0.44) {
    for (const ex of [-1.02, -0.84, -0.66, -0.27, -0.09, 0.09, 0.27, 0.66, 0.84, 1.02]) {
      pushSeat(ex, -0.25, rz, 0.15, 0.30, 0.24, cEcoPlus);
    }
  }

  // 4) MAIN ECONOMY CLASS (z = -3.1 .. +8.9) — Royal Blue 3-4-3 + Purple Preference Bulkhead Rows!
  const cEco = 0x4f46e5;
  const cPref = 0xc084fc;
  for (let rz = -3.05; rz <= 8.85; rz += 0.42) {
    // Leave clean walkways at mid-cabin & aft lavatories/exits
    if ((rz > 0.65 && rz < 1.85) || (rz > 4.75 && rz < 5.70)) continue;
    const isPrefRow = Math.abs(rz - 2.05) < 0.25 || Math.abs(rz - 5.90) < 0.25;
    const col = isPrefRow ? cPref : cEco;
    const narrowTail = rz > 7.2;
    const rowXs = narrowTail
      ? [-0.84, -0.66, -0.27, -0.09, 0.09, 0.27, 0.66, 0.84]
      : [-1.02, -0.84, -0.66, -0.27, -0.09, 0.09, 0.27, 0.66, 0.84, 1.02];
    for (const ex of rowXs) {
      pushSeat(ex, -0.25, rz, 0.15, 0.29, 0.22, col);
    }
  }

  // 5) UPPER DECK BUSINESS CLASS ("The Bubble", y = +0.99, z = -9.6 .. -5.2) — 2-2 Wide Recliners!
  for (let rz = -9.55; rz <= -5.25; rz += 0.68) {
    for (const ux of [-0.56, -0.32, 0.32, 0.56]) {
      pushSeat(ux, 0.99, rz, 0.20, 0.32, 0.32, cBiz);
    }
  }

  const seatMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.08 });
  const seatInst = new THREE.InstancedMesh(seatGeo, seatMat, seatSpecs.length);
  const dummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();
  for (let i = 0; i < seatSpecs.length; i++) {
    const s = seatSpecs[i];
    dummy.position.set(s.x, s.y, s.z);
    dummy.scale.set(s.sx, s.sy, s.sz);
    dummy.updateMatrix();
    seatInst.setMatrixAt(i, dummy.matrix);
    seatInst.setColorAt(i, tmpCol.setHex(s.hex));
  }
  seatInst.instanceMatrix.needsUpdate = true;
  if (seatInst.instanceColor) seatInst.instanceColor.needsUpdate = true;
  cabinGroup.add(seatInst);

  body.add(cabinGroup);

  // Photo-Accurate 6-Pane Boeing 747-400 Wraparound Windshield + Configured Flight Deck!
  body.add(createB747FlightDeck(0, whiteMat, fuselage.userData.samplePoint));

  // Swept 747-400 Main Wings (Span 25.78u -> half 12.89u) + Canted Winglets!
  const wingR = createAirfoilWing([
    { x:  1.15, y: -0.45, zLead: -4.20, zTrail: 2.35, thick: 0.78 },
    { x:  5.40, y: -0.10, zLead: -0.95, zTrail: 3.15, thick: 0.52 },
    { x: 12.60, y:  0.55, zLead:  4.55, zTrail: 6.20, thick: 0.20 }
  ], bellyMat);
  const wingL = wingR.clone();
  wingL.scale.x = -1;
  body.add(wingR, wingL);

  // Iconic Canted 747-400 Winglets!
  for (const side of [-1, 1]) {
    const winglet = createAirfoilFin([
      { y: 0.0, zLead: 4.55, zTrail: 6.18, thick: 0.14 },
      { y: 1.25, zLead: 5.55, zTrail: 6.45, thick: 0.06 }
    ], blueTailMat);
    winglet.position.set(side * 12.62, 0.55, 0);
    winglet.rotation.z = side * -0.32;
    body.add(winglet);
  }

  // Working Triple-Slotted Flaps & Outboard Ailerons
  const flaps = createControlSurfacePair({
    xIn: 1.55, xOut: 8.60, yIn: -0.42, yOut: 0.22,
    zHingeIn: 2.35, zHingeOut: 4.50, chordIn: 0.55, chordOut: 0.42, thick: 0.09, material: darkMat
  });
  const ailerons = createControlSurfacePair({
    xIn: 8.85, xOut: 12.35, yIn: 0.24, yOut: 0.54,
    zHingeIn: 4.60, zHingeOut: 6.10, chordIn: 0.38, chordOut: 0.26, thick: 0.065, material: darkMat
  });
  body.add(flaps.left, flaps.right, ailerons.left, ailerons.right);

  // 4 Underwing High-Bypass CF6 Turbofan Nacelles on Forward-Swept Pylons!
  for (const side of [-1, 1]) {
    for (const [ex, ey, ez] of [[4.35, -0.95, -1.75], [8.10, -0.48, 1.35]]) {
      const nac = new THREE.Group();
      const cowling = createLoftedFuselage([
        { z: -1.35, y: 0, rx: 0.54, ry: 0.54 },
        { z: -0.95, y: 0, rx: 0.64, ry: 0.64 },
        { z:  0.65, y: 0, rx: 0.62, ry: 0.62 },
        { z:  1.45, y: 0, rx: 0.42, ry: 0.42 }
      ], 28, whiteMat, 2);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 10, 24), chromeMat);
      lip.position.z = -1.34;
      const fan = new THREE.Mesh(new THREE.CircleGeometry(0.51, 20), intakeMat);
      fan.rotation.y = Math.PI;
      fan.position.z = -1.28;
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.65, 16), darkMat);
      core.rotation.x = Math.PI / 2;
      core.position.z = 1.62;
      const pylon = createAirfoilFin([
        { y: 0.45, zLead: -0.75, zTrail: 1.55, thick: 0.16 },
        { y: 1.15, zLead: -0.35, zTrail: 2.25, thick: 0.14 }
      ], bellyMat);
      nac.add(cowling, lip, fan, core, pylon);
      nac.position.set(side * ex, ey, ez);
      body.add(nac);
    }
  }

  // Tall Swept Vertical Fin + Swept Horizontal Stabilizers
  const vFin = createAirfoilFin([
    { y: 0.65, zLead:  7.85, zTrail: 13.45, thick: 0.42 },
    { y: 3.40, zLead: 10.65, zTrail: 13.85, thick: 0.24 },
    { y: 6.25, zLead: 12.65, zTrail: 14.35, thick: 0.11 }
  ], blueTailMat);
  body.add(vFin);

  const hStabR = createAirfoilWing([
    { x: 0.32, y: 0.72, zLead: 10.35, zTrail: 13.65, thick: 0.24 },
    { x: 4.85, y: 1.12, zLead: 13.35, zTrail: 14.55, thick: 0.10 }
  ], bellyMat);
  const hStabL = hStabR.clone();
  hStabL.scale.x = -1;
  body.add(hStabR, hStabL);

  const gear = createLandingGearSet({
    nose: { z: -10.40, yTop: -0.95, height: 1.35, wheelR: 0.28, wheelW: 0.16, strutR: 0.12, dual: true },
    main: { x: 2.35, z: 0.85, yTop: -0.95, height: 1.35, wheelR: 0.34, wheelW: 0.18, strutR: 0.14, bogie4: true }
  });
  body.add(gear);

  alignToGround(body);
  const yOff = body.position.y;

  const controls = {
    setAilerons(val) {
      const a = THREE.MathUtils.clamp(val, -1, 1) * 0.42;
      ailerons.left.rotation.x = a;
      ailerons.right.rotation.x = -a;
    },
    setFlaps(val) {
      const f = THREE.MathUtils.clamp(val, 0, 1) * 0.68;
      flaps.left.rotation.x = -f;
      flaps.right.rotation.x = -f;
    },
    setDoors() {},
    setCutaway(enabled) {
      // Translucent X-Ray fuselage cutaway so the entire 4-class double-deck cabin is visible in 3D!
      whiteMat.transparent = enabled;
      whiteMat.alphaTest = enabled ? 0.01 : 0.5;
      whiteMat.opacity = enabled ? 0.16 : 1.0;
      whiteMat.depthWrite = !enabled;
      whiteMat.needsUpdate = true;
    }
  };

  return { group: root, gear, afterburners: [], props: [], swingWings: null, controls, yOff };
}

/* ============================================================================
 * 7B. BOEING 747-400F CARGO FREIGHTER (True 1:1 Scale: Len 28.26u, Span 25.78u)
 * Short freighter upper deck, windowless main hull, WORKING UPWARD-HINGING
 * NOSE CARGO DOOR, full main-deck ULD air-freight containers & Cabin Cutaway!
 * ============================================================================ */
export function buildB747FreighterBlueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: getB747SkinTexture(true),
    roughness: 0.28,
    metalness: 0.18,
    alphaTest: 0.5,
    transparent: false,
    opacity: 1.0
  });
  const bellyMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.34, metalness: 0.42 });
  const cargoOrangeMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.34, metalness: 0.22 });
  const cargoNavyMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.36, metalness: 0.24 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.48, metalness: 0.45 });
  const intakeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.85 });

  // ONE CONTINUOUS, WATERTIGHT, MIRROR-SMOOTH BOEING 747-400F UNIFIED FUSELAGE MESH!
  const fuselage = createB747UnifiedFuselage([
    { z: -12.00, y: -0.01, rx: 1.19, ry: 1.11, humpH: 0.10, humpPinch: 0.04 },
    { z: -11.85, y:  0.00, rx: 1.22, ry: 1.14, humpH: 0.14, humpPinch: 0.06 },
    { z: -11.20, y:  0.03, rx: 1.29, ry: 1.24, humpH: 0.48, humpPinch: 0.17 },
    { z: -10.20, y:  0.04, rx: 1.32, ry: 1.32, humpH: 0.60, humpPinch: 0.21 },
    { z:  -7.60, y:  0.04, rx: 1.32, ry: 1.32, humpH: 0.56, humpPinch: 0.20 },
    { z:  -6.00, y:  0.04, rx: 1.32, ry: 1.34, humpH: 0.20, humpPinch: 0.09 },
    { z:  -4.80, y:  0.04, rx: 1.32, ry: 1.34, humpH: 0.00, humpPinch: 0.00 },
    { z:   5.80, y:  0.04, rx: 1.32, ry: 1.34, humpH: 0.00, humpPinch: 0.00 },
    { z:   9.80, y:  0.22, rx: 1.04, ry: 1.08, humpH: 0.00, humpPinch: 0.00 },
    { z:  12.60, y:  0.54, rx: 0.54, ry: 0.58, humpH: 0.00, humpPinch: 0.00 },
    { z:  14.13, y:  0.72, rx: 0.06, ry: 0.08, humpH: 0.00, humpPinch: 0.00 }
  ], 64, whiteMat, 4, null);
  body.add(fuselage);

  // ICONIC BOEING 747-400F UPWARD-HINGING NOSE CARGO DOOR (seamless flush split at z = -12.00!)
  const noseDoorPivot = new THREE.Group();
  noseDoorPivot.position.set(0, 1.12, -12.00);
  const noseCone = createB747UnifiedFuselage([
    { z: -2.13, y: -1.30, rx: 0.02, ry: 0.02, humpH: 0, humpPinch: 0 },
    { z: -1.65, y: -1.27, rx: 0.56, ry: 0.52, humpH: 0, humpPinch: 0 },
    { z: -0.60, y: -1.17, rx: 1.06, ry: 0.98, humpH: 0, humpPinch: 0 },
    { z:  0.01, y: -1.13, rx: 1.19, ry: 1.11, humpH: 0.10, humpPinch: 0.04 }
  ], 64, whiteMat, 4, null, [-2.13, 26.13]);
  noseDoorPivot.add(noseCone);
  body.add(noseDoorPivot);

  // =========================================================================
  // FULL 747-400F CARGO HOLD + REAL CREW VESTIBULE, 9G BARRIER & COCKPIT LADDER!
  // =========================================================================
  const cargoHold = new THREE.Group();
  const rollerFloorMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.45 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.75 });
  const uldMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.38, metalness: 0.55 });
  const crateMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.72 });
  const strapMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const barrierMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.6, metalness: 0.5 });
  const handrailMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4, metalness: 0.35 });
  const crewSeatMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });

  // Full-length steel main-deck floor (z = -11.3 .. +9.4) — 100% open nose-to-tail cargo tunnel!
  const mainDeck = new THREE.Mesh(new THREE.BoxGeometry(2.30, 0.06, 20.7), rollerFloorMat);
  mainDeck.position.set(0, -0.32, -0.95);
  cargoHold.add(mainDeck);

  // 4 Longitudinal Roller-Ball Conveyor Tracks running ALL THE WAY to the Nose Cargo Door sill!
  for (const rx of [-0.82, -0.20, 0.22, 0.88]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 20.3), railMat);
    rail.position.set(rx, -0.28, -1.0);
    cargoHold.add(rail);
  }

  // Port-Side Forward Crew Entry Door (L1) interior trim (recessed inside hull so outer skin stays 100% smooth!)
  const crewDoorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.96, 0.56), cargoNavyMat);
  crewDoorFrame.position.set(-1.14, 0.22, -9.95);
  cargoHold.add(crewDoorFrame);

  // REAL 747-400F PORT-SIDEWALL STEEP CREW LADDER (tucked strictly INSIDE the curved left hull waist!)
  // Keeps the entire Nose Cargo Door loading tunnel clear AND stays 100% inside the outer skin!
  const ladderGroup = new THREE.Group();
  const numSteps = 9;
  for (let s = 0; s < numSteps; s++) {
    const t = s / (numSteps - 1);
    const sx = THREE.MathUtils.lerp(-0.88, -0.50, t); // Follows pinched upper-deck waist cleanly inside hull!
    const sy = THREE.MathUtils.lerp(-0.20, 0.88, t);
    const sz = THREE.MathUtils.lerp(-9.55, -8.85, t);
    const tread = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.030, 0.10), railMat);
    tread.position.set(sx, sy, sz);
    ladderGroup.add(tread);
  }
  // Twin side stringers + safety-yellow tubular handrails strictly inside the fuselage!
  for (const dx of [-0.13, 0.13]) {
    const pBot = new THREE.Vector3(-0.88 + dx, -0.24, -9.58);
    const pTop = new THREE.Vector3(-0.50 + dx,  0.90, -8.82);
    const len = pBot.distanceTo(pTop);
    const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.052, len), darkMat);
    stringer.position.copy(pBot).add(pTop).multiplyScalar(0.5);
    stringer.lookAt(pTop);
    const hBot = pBot.clone().add(new THREE.Vector3(0, 0.18, -0.06));
    const hTop = pTop.clone().add(new THREE.Vector3(0, 0.18, -0.06));
    const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.020, len), handrailMat);
    handrail.position.copy(hBot).add(hTop).multiplyScalar(0.5);
    handrail.lookAt(hTop);
    ladderGroup.add(stringer, handrail);
  }
  cargoHold.add(ladderGroup);

  // UPPER DECK CREW LOUNGE & SUPERNUMERARY FLOOR (y = +0.96, z = -11.4 .. -6.2)
  // Leaves a clean port-side stairwell hatch at (x = -0.82 .. -0.46, z = -9.25 .. -8.60)!
  const upperFwdFloor = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.05, 2.15), rollerFloorMat);
  upperFwdFloor.position.set(0, 0.96, -10.35);
  const upperMidStbd = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.05, 0.72), rollerFloorMat);
  upperMidStbd.position.set(0.24, 0.96, -8.92);
  const upperAftFloor = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.05, 1.85), rollerFloorMat);
  upperAftFloor.position.set(0, 0.96, -7.65);
  // Upper-deck rear 9G rigid smoke/pressure bulkhead tucked cleanly inside the tapered hump (z = -6.78)
  const upperBulkhead = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.56, 0.08), barrierMat);
  upperBulkhead.position.set(0, 1.24, -6.78);
  cargoHold.add(upperFwdFloor, upperMidStbd, upperAftFloor, upperBulkhead);

  // Upper-deck safety guardrail along the port stairwell hatch + 2 Supernumerary Crew Seats
  const hatchGuard = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.34, 0.72), handrailMat);
  hatchGuard.position.set(-0.34, 1.15, -8.92);
  cargoHold.add(hatchGuard);
  for (const cx of [-0.46, 0.46]) {
    const cSeat = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.30), crewSeatMat);
    cSeat.position.set(cx, 1.12, -7.55);
    const cBack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.38, 0.08), crewSeatMat);
    cBack.position.set(cx, 1.32, -7.42);
    cargoHold.add(cSeat, cBack);
  }

  // Twin Rows of Silver ULD Air-Freight Containers & Orange/Yellow-Strapped Pallets (straight-in from Nose Door!)
  for (let cz = -7.6; cz <= 7.8; cz += 1.65) {
    const isOrange = Math.round(cz) % 3 === 0;
    for (const side of [-1, 1]) {
      const uld = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.92, 1.38), isOrange ? crateMat : uldMat);
      box.position.y = 0.46;
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.94, 0.07), strapMat);
      strap.position.y = 0.46;
      uld.add(box, strap);
      uld.position.set(side * 0.54, -0.27, cz);
      cargoHold.add(uld);
    }
  }
  body.add(cargoHold);

  // Photo-Accurate 6-Pane Boeing 747-400F Wraparound Windshield + Configured Flight Deck!
  body.add(createB747FlightDeck(0, whiteMat, fuselage.userData.samplePoint));

  // Swept 747-400F Main Wings (Span 25.78u) + Canted Cargo-Orange Winglets!
  const wingR = createAirfoilWing([
    { x:  1.15, y: -0.45, zLead: -4.20, zTrail: 2.35, thick: 0.78 },
    { x:  5.40, y: -0.10, zLead: -0.95, zTrail: 3.15, thick: 0.52 },
    { x: 12.60, y:  0.55, zLead:  4.55, zTrail: 6.20, thick: 0.20 }
  ], bellyMat);
  const wingL = wingR.clone();
  wingL.scale.x = -1;
  body.add(wingR, wingL);

  for (const side of [-1, 1]) {
    const winglet = createAirfoilFin([
      { y: 0.0, zLead: 4.55, zTrail: 6.18, thick: 0.14 },
      { y: 1.25, zLead: 5.55, zTrail: 6.45, thick: 0.06 }
    ], cargoOrangeMat);
    winglet.position.set(side * 12.62, 0.55, 0);
    winglet.rotation.z = side * -0.32;
    body.add(winglet);
  }

  // Working Triple-Slotted Flaps & Outboard Ailerons
  const flaps = createControlSurfacePair({
    xIn: 1.55, xOut: 8.60, yIn: -0.42, yOut: 0.22,
    zHingeIn: 2.35, zHingeOut: 4.50, chordIn: 0.55, chordOut: 0.42, thick: 0.09, material: darkMat
  });
  const ailerons = createControlSurfacePair({
    xIn: 8.85, xOut: 12.35, yIn: 0.24, yOut: 0.54,
    zHingeIn: 4.60, zHingeOut: 6.10, chordIn: 0.38, chordOut: 0.26, thick: 0.065, material: darkMat
  });
  body.add(flaps.left, flaps.right, ailerons.left, ailerons.right);

  // 4 Underwing High-Bypass CF6 Turbofan Nacelles
  for (const side of [-1, 1]) {
    for (const [ex, ey, ez] of [[4.35, -0.95, -1.75], [8.10, -0.48, 1.35]]) {
      const nac = new THREE.Group();
      const cowling = createLoftedFuselage([
        { z: -1.35, y: 0, rx: 0.54, ry: 0.54 },
        { z: -0.95, y: 0, rx: 0.64, ry: 0.64 },
        { z:  0.65, y: 0, rx: 0.62, ry: 0.62 },
        { z:  1.45, y: 0, rx: 0.42, ry: 0.42 }
      ], 28, whiteMat, 2);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 10, 24), chromeMat);
      lip.position.z = -1.34;
      const fan = new THREE.Mesh(new THREE.CircleGeometry(0.51, 20), intakeMat);
      fan.rotation.y = Math.PI;
      fan.position.z = -1.28;
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.65, 16), darkMat);
      core.rotation.x = Math.PI / 2;
      core.position.z = 1.62;
      const pylon = createAirfoilFin([
        { y: 0.45, zLead: -0.75, zTrail: 1.55, thick: 0.16 },
        { y: 1.15, zLead: -0.35, zTrail: 2.25, thick: 0.14 }
      ], bellyMat);
      nac.add(cowling, lip, fan, core, pylon);
      nac.position.set(side * ex, ey, ez);
      body.add(nac);
    }
  }

  // Tall Swept Vertical Fin (Cargo-Navy with Orange accent) + Horizontal Stabilizers
  const vFin = createAirfoilFin([
    { y: 0.65, zLead:  7.85, zTrail: 13.45, thick: 0.42 },
    { y: 3.40, zLead: 10.65, zTrail: 13.85, thick: 0.24 },
    { y: 6.25, zLead: 12.65, zTrail: 14.35, thick: 0.11 }
  ], cargoNavyMat);
  body.add(vFin);

  const hStabR = createAirfoilWing([
    { x: 0.32, y: 0.72, zLead: 10.35, zTrail: 13.65, thick: 0.24 },
    { x: 4.85, y: 1.12, zLead: 13.35, zTrail: 14.55, thick: 0.10 }
  ], bellyMat);
  const hStabL = hStabR.clone();
  hStabL.scale.x = -1;
  body.add(hStabR, hStabL);

  const gear = createLandingGearSet({
    nose: { z: -10.40, yTop: -0.95, height: 1.35, wheelR: 0.28, wheelW: 0.16, strutR: 0.12, dual: true },
    main: { x: 2.35, z: 0.85, yTop: -0.95, height: 1.35, wheelR: 0.34, wheelW: 0.18, strutR: 0.14, bogie4: true }
  });
  body.add(gear);

  alignToGround(body);
  const yOff = body.position.y;

  const controls = {
    setAilerons(val) {
      const a = THREE.MathUtils.clamp(val, -1, 1) * 0.42;
      ailerons.left.rotation.x = a;
      ailerons.right.rotation.x = -a;
    },
    setFlaps(val) {
      const f = THREE.MathUtils.clamp(val, 0, 1) * 0.68;
      flaps.left.rotation.x = -f;
      flaps.right.rotation.x = -f;
    },
    setDoors(val) {
      // Swings the iconic 747-400F Nose Cargo Door UPWARD 110° (~1.92 rad) so tall ULD pallets clear cleanly!
      noseDoorPivot.rotation.x = THREE.MathUtils.clamp(val, 0, 1) * 1.92;
    },
    setCutaway(enabled) {
      whiteMat.transparent = enabled;
      whiteMat.alphaTest = enabled ? 0.01 : 0.5;
      whiteMat.opacity = enabled ? 0.16 : 1.0;
      whiteMat.depthWrite = !enabled;
      whiteMat.needsUpdate = true;
    }
  };

  // Real 747-400F Port-Sidewall L1 Crew Entry -> Steep Sidewall Ladder -> Upper Deck -> Flight Deck!
  const walkInfo = {
    startPos: new THREE.Vector3(-0.86, yOff + 0.30, -10.15),
    pilotSeatEye: new THREE.Vector3(-0.30, yOff + 1.50, -10.94),
    yOff,
    // Guided 1D progress t (0 = L1 port crew doorway facing sidewall ladder, 0.55 = top of ladder on upper deck, 1.0 = cockpit!)
    getClimbPose(t) {
      const v = THREE.MathUtils.clamp(t, 0, 1);
      if (v <= 0.55) {
        // Climb steep port-sidewall crew ladder cleanly up through the port stairwell hatch!
        const lt = v / 0.55;
        return {
          pos: new THREE.Vector3(
            THREE.MathUtils.lerp(-0.86, -0.48, lt),
            yOff + THREE.MathUtils.lerp(0.30, 1.48, lt),
            THREE.MathUtils.lerp(-10.15, -8.65, lt)
          ),
          yaw: Math.PI // Facing aft (+Z) up the port-sidewall ladder!
        };
      }
      // Step off top of port hatch into the Upper Deck aisle & walk forward into the Flight Deck!
      const ft = (v - 0.55) / 0.45;
      return {
        pos: new THREE.Vector3(
          THREE.MathUtils.lerp(-0.48, -0.26, ft),
          yOff + 1.48,
          THREE.MathUtils.lerp(-8.65, -10.52, ft)
        ),
        yaw: 0 // Facing forward (-Z) into the Flight Deck!
      };
    }
  };

  return { group: root, gear, afterburners: [], props: [], swingWings: null, controls, walkInfo };
}

/* ============================================================================
 * 8. AIRBUS A320neo (True 1:1 Scale: Len 15.03u, Span 14.32u)
 * Iconic Airbus dark cockpit mask, oversized neo turbofans, curved Sharklets,
 * cockpit interior, working flaps/ailerons & lower cargo door!
 * ============================================================================ */
export function buildA320Blueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.26, metalness: 0.18 });
  const wingMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.34, metalness: 0.38 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.34, metalness: 0.26 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.48, metalness: 0.45 });
  const intakeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.85 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a, roughness: 0.06, metalness: 0.90, transparent: true, opacity: 0.56
  });

  // Sleek A320 narrowbody fuselage (15.03u long!)
  const fuselage = createLoftedFuselage([
    { z: -7.52, y: -0.10, rx: 0.02, ry: 0.02 },
    { z: -7.15, y: -0.08, rx: 0.42, ry: 0.40 },
    { z: -6.30, y:  0.00, rx: 0.74, ry: 0.76 },
    { z: -5.10, y:  0.04, rx: 0.80, ry: 0.84 },
    { z:  3.60, y:  0.04, rx: 0.80, ry: 0.84 },
    { z:  5.80, y:  0.16, rx: 0.60, ry: 0.62 },
    { z:  7.10, y:  0.34, rx: 0.26, ry: 0.28 },
    { z:  7.52, y:  0.40, rx: 0.04, ry: 0.05 }
  ], 38, whiteMat, 3);
  body.add(fuselage);

  // Cockpit Interior + Iconic Airbus A320neo Dark "Raccoon Mask" Windshield
  body.add(createCockpitInterior({ x: 0, y: 0.14, z: -6.15, scale: 0.92, dual: true, hasHUD: false }));
  const maskGlass = createLoftedFuselage([
    { z: -6.74, y: 0.22, rx: 0.34, ry: 0.16 },
    { z: -6.28, y: 0.36, rx: 0.68, ry: 0.22 },
    { z: -5.85, y: 0.36, rx: 0.72, ry: 0.18 }
  ], 26, glassMat, 2);
  body.add(maskGlass);

  // Passenger window line & livery cheatline
  for (const side of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.16, 11.4), accentMat);
    stripe.position.set(side * 0.80, 0.02, -0.4);
    const wins = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.13, 10.6), darkMat);
    wins.position.set(side * 0.80, 0.24, -0.4);
    body.add(stripe, wins);
  }

  // Swept A320neo Main Wings (Span 14.32u -> half 7.16u) + Curved Sharklets!
  const wingR = createAirfoilWing([
    { x: 0.68, y: -0.34, zLead: -2.05, zTrail: 1.05, thick: 0.44 },
    { x: 3.10, y: -0.10, zLead: -0.45, zTrail: 1.55, thick: 0.30 },
    { x: 7.00, y:  0.34, zLead:  2.05, zTrail: 2.95, thick: 0.12 }
  ], wingMat);
  const wingL = wingR.clone();
  wingL.scale.x = -1;
  body.add(wingR, wingL);

  for (const side of [-1, 1]) {
    const sharklet = createAirfoilFin([
      { y: 0.0, zLead: 2.05, zTrail: 2.95, thick: 0.10 },
      { y: 0.95, zLead: 2.75, zTrail: 3.22, thick: 0.045 }
    ], accentMat);
    sharklet.position.set(side * 7.02, 0.34, 0);
    sharklet.rotation.z = side * -0.22;
    body.add(sharklet);
  }

  // Working Flaps & Ailerons
  const flaps = createControlSurfacePair({
    xIn: 0.95, xOut: 4.85, yIn: -0.32, yOut: 0.12,
    zHingeIn: 1.05, zHingeOut: 2.15, chordIn: 0.36, chordOut: 0.28, thick: 0.06, material: darkMat
  });
  const ailerons = createControlSurfacePair({
    xIn: 5.05, xOut: 6.85, yIn: 0.14, yOut: 0.32,
    zHingeIn: 2.22, zHingeOut: 2.90, chordIn: 0.24, chordOut: 0.18, thick: 0.05, material: darkMat
  });
  body.add(flaps.left, flaps.right, ailerons.left, ailerons.right);

  // Twin Oversized A320neo Geared Turbofans
  for (const side of [-1, 1]) {
    const nac = new THREE.Group();
    const cowling = createLoftedFuselage([
      { z: -1.05, y: 0, rx: 0.48, ry: 0.48 },
      { z: -0.70, y: 0, rx: 0.56, ry: 0.56 },
      { z:  0.55, y: 0, rx: 0.54, ry: 0.54 },
      { z:  1.15, y: 0, rx: 0.36, ry: 0.36 }
    ], 28, whiteMat, 2);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.05, 10, 22), chromeMat);
    lip.position.z = -1.04;
    const fan = new THREE.Mesh(new THREE.CircleGeometry(0.46, 20), intakeMat);
    fan.rotation.y = Math.PI;
    fan.position.z = -0.98;
    const pylon = createAirfoilFin([
      { y: 0.38, zLead: -0.55, zTrail: 1.15, thick: 0.12 },
      { y: 0.92, zLead: -0.25, zTrail: 1.65, thick: 0.11 }
    ], wingMat);
    nac.add(cowling, lip, fan, pylon);
    nac.position.set(side * 2.42, -0.68, -0.78);
    body.add(nac);
  }

  // Tall Vertical Tail + Swept Horizontal Stabilizer
  const vFin = createAirfoilFin([
    { y: 0.40, zLead: 4.15, zTrail: 7.20, thick: 0.24 },
    { y: 2.20, zLead: 5.55, zTrail: 7.35, thick: 0.15 },
    { y: 3.95, zLead: 6.55, zTrail: 7.55, thick: 0.08 }
  ], accentMat);
  body.add(vFin);

  const hStabR = createAirfoilWing([
    { x: 0.22, y: 0.42, zLead: 5.45, zTrail: 7.20, thick: 0.14 },
    { x: 2.75, y: 0.62, zLead: 6.95, zTrail: 7.62, thick: 0.06 }
  ], wingMat);
  const hStabL = hStabR.clone();
  hStabL.scale.x = -1;
  body.add(hStabR, hStabL);

  // Starboard Lower Baggage Cargo Door
  const cargoDoorPivot = new THREE.Group();
  cargoDoorPivot.position.set(0.78, -0.14, -3.2);
  const cargoDoor = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.48, 0.95), accentMat);
  cargoDoor.position.set(0, -0.24, 0);
  cargoDoorPivot.add(cargoDoor);
  body.add(cargoDoorPivot);

  const gear = createLandingGearSet({
    nose: { z: -5.40, yTop: -0.64, height: 0.92, wheelR: 0.19, wheelW: 0.12, strutR: 0.08, dual: true },
    main: { x: 1.65, z: 0.35, yTop: -0.62, height: 0.94, wheelR: 0.26, wheelW: 0.15, strutR: 0.10, dual: true }
  });
  body.add(gear);

  alignToGround(body);

  const controls = {
    setAilerons(val) {
      const a = THREE.MathUtils.clamp(val, -1, 1) * 0.42;
      ailerons.left.rotation.x = a;
      ailerons.right.rotation.x = -a;
    },
    setFlaps(val) {
      const f = THREE.MathUtils.clamp(val, 0, 1) * 0.68;
      flaps.left.rotation.x = -f;
      flaps.right.rotation.x = -f;
    },
    setDoors(val) {
      cargoDoorPivot.rotation.z = THREE.MathUtils.clamp(val, 0, 1) * 1.45;
    }
  };

  return { group: root, gear, afterburners: [], props: [], swingWings: null, controls };
}

/* ============================================================================
 * 9. CONCORDE SST (True 1:1 Scale: Len 24.66u, Span 10.24u)
 * Graceful ogival delta wing, quad Olympus 593 underwing engine boxes,
 * working Elevons, AND working Hydraulic Droop-Snoot Nose (Bay/Cargo toggle!)
 * ============================================================================ */
export function buildConcordeBlueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xfefefe, roughness: 0.22, metalness: 0.22 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.46, metalness: 0.55 });
  const redStripeMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.32, metalness: 0.2 });
  const blueTailMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.32, metalness: 0.22 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8, roughness: 0.06, metalness: 0.88, transparent: true, opacity: 0.50
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });

  // Main slender Mach 2 fuselage (from cockpit brow z = -8.40 aft to tailcone z = +12.33)
  const fuselage = createLoftedFuselage([
    { z: -8.45, y: 0.04, rx: 0.58, ry: 0.58 },
    { z: -6.80, y: 0.08, rx: 0.64, ry: 0.68 },
    { z:  6.40, y: 0.08, rx: 0.64, ry: 0.68 },
    { z:  9.80, y: 0.14, rx: 0.44, ry: 0.46 },
    { z: 12.33, y: 0.22, rx: 0.03, ry: 0.04 }
  ], 36, whiteMat, 3);
  body.add(fuselage);

  // Iconic Hydraulic DROOP-SNOOT NOSE Cone (pivots cleanly down 12.5° on landing / Bay toggle!)
  const droopNosePivot = new THREE.Group();
  droopNosePivot.position.set(0, 0.04, -8.42);
  const droopNose = createLoftedFuselage([
    { z: -3.90, y: -0.08, rx: 0.015, ry: 0.015 },
    { z: -2.60, y: -0.05, rx: 0.24,  ry: 0.22 },
    { z: -1.10, y: -0.02, rx: 0.46,  ry: 0.44 },
    { z:  0.04, y:  0.00, rx: 0.58,  ry: 0.58 }
  ], 30, whiteMat, 3);
  droopNosePivot.add(droopNose);
  body.add(droopNosePivot);

  // Supersonic Flight Deck Interior + Narrow V-Shaped Cockpit Windshield
  body.add(createCockpitInterior({ x: 0, y: 0.14, z: -7.75, scale: 0.80, dual: true, hasHUD: false }));
  const cockpitGlass = createLoftedFuselage([
    { z: -8.42, y: 0.24, rx: 0.24, ry: 0.14 },
    { z: -7.85, y: 0.42, rx: 0.54, ry: 0.20 },
    { z: -7.35, y: 0.44, rx: 0.56, ry: 0.16 }
  ], 24, glassMat, 2);
  body.add(cockpitGlass);

  // Speedbird Red/Blue Livery Cheatline & Tiny Supersonic Cabin Windows
  for (const side of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.11, 16.5), redStripeMat);
    stripe.position.set(side * 0.64, 0.02, 0.2);
    const wins = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.08, 14.5), darkMat);
    wins.position.set(side * 0.64, 0.20, 0.2);
    body.add(stripe, wins);
  }

  // Graceful Compound Ogival Delta Wing (Span 10.24u -> half 5.12u!)
  const wingR = createAirfoilWing([
    { x: 0.52, y: -0.22, zLead: -5.85, zTrail: 7.45, thick: 0.36 },
    { x: 1.55, y: -0.22, zLead: -2.10, zTrail: 7.55, thick: 0.28 },
    { x: 3.15, y: -0.20, zLead:  1.45, zTrail: 7.65, thick: 0.20 },
    { x: 4.55, y: -0.24, zLead:  4.25, zTrail: 7.75, thick: 0.13 },
    { x: 5.12, y: -0.32, zLead:  6.15, zTrail: 8.05, thick: 0.07 }
  ], whiteMat);
  const wingL = wingR.clone();
  wingL.scale.x = -1;
  body.add(wingR, wingL);

  // Working Trailing-Edge Elevons (act as both Flaps & Ailerons!)
  const flaps = createControlSurfacePair({
    xIn: 0.85, xOut: 2.95, yIn: -0.22, yOut: -0.20,
    zHingeIn: 7.48, zHingeOut: 7.62, chordIn: 0.44, chordOut: 0.42, thick: 0.06, material: darkMat
  });
  const ailerons = createControlSurfacePair({
    xIn: 3.10, xOut: 4.90, yIn: -0.20, yOut: -0.28,
    zHingeIn: 7.64, zHingeOut: 7.95, chordIn: 0.40, chordOut: 0.32, thick: 0.05, material: darkMat
  });
  body.add(flaps.left, flaps.right, ailerons.left, ailerons.right);

  // Quad Rolls-Royce Olympus 593 Afterburning Turbojets in Twin Underwing Rectangular Boxes!
  const afterburners = [];
  for (const side of [-1, 1]) {
    const box = createLoftedFuselage([
      { z: 2.35, y: -0.52, rx: 0.56, ry: 0.26, flatTop: 0.9, flatBottom: 0.9 },
      { z: 7.65, y: -0.52, rx: 0.56, ry: 0.26, flatTop: 0.9, flatBottom: 0.9 }
    ], 24, darkMat, 2);
    box.position.x = side * 2.12;
    body.add(box);

    for (const dx of [-0.26, 0.26]) {
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.85, 14), glowMat);
      flame.rotation.x = Math.PI / 2;
      flame.position.set(side * 2.12 + dx, -0.52, 8.65);
      body.add(flame);
      afterburners.push(flame);
    }
  }

  // Tall Swept Delta Vertical Stabilizer (No horizontal tailplane!)
  const vFin = createAirfoilFin([
    { y: 0.45, zLead: 4.85, zTrail: 10.65, thick: 0.22 },
    { y: 2.35, zLead: 7.85, zTrail: 11.15, thick: 0.14 },
    { y: 4.10, zLead: 9.85, zTrail: 11.55, thick: 0.07 }
  ], blueTailMat);
  body.add(vFin);

  // Tall Slender Concorde Landing Gear (for high-AoA delta landings!)
  const gear = createLandingGearSet({
    nose: { z: -6.15, yTop: -0.46, height: 1.55, wheelR: 0.20, wheelW: 0.12, strutR: 0.08, dual: true },
    main: { x: 1.55, z: 3.85, yTop: -0.44, height: 1.58, wheelR: 0.24, wheelW: 0.14, strutR: 0.09, bogie4: true }
  });
  body.add(gear);

  alignToGround(body);

  const controls = {
    setAilerons(val) {
      const a = THREE.MathUtils.clamp(val, -1, 1) * 0.45;
      ailerons.left.rotation.x = a;
      ailerons.right.rotation.x = -a;
    },
    setFlaps(val) {
      const f = THREE.MathUtils.clamp(val, 0, 1) * 0.55;
      flaps.left.rotation.x = -f;
      flaps.right.rotation.x = -f;
    },
    setDoors(val) {
      // Hydraulic Droop-Snoot Nose (0° supersonic cruise -> -12.5° downward landing visibility!)
      droopNosePivot.rotation.x = -THREE.MathUtils.clamp(val, 0, 1) * 0.24;
    }
  };

  return { group: root, gear, afterburners, props: [], swingWings: null, controls };
}

/* ============================================================================
 * 10. AIRPLANE PUSHBACK TUG (Goldhofer AST-1X Towbarless Blueprint, True 1:1 Scale)
 * Matched to 4-view blueprint: Len 3.64u (9.1m), Width 1.43u (3.57m), Wheelbase 1.36u (3.4m)
 * Features: Forward sloped glass cab + red beacon + wiper + twin mirrors,
 * black/white chevron front bumper, huge front drive wheels + smaller rear wheels,
 * white & safety-yellow U-shaped towbarless cradle arms, slatted cooling grilles,
 * WORKING Hydraulic Nose-Wheel Clamp Cradle & Steerable Rear Wheels!
 * ============================================================================ */
export function buildPushbackTugBlueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28, metalness: 0.16 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.34, metalness: 0.14 });
  const darkChassisMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.62, metalness: 0.45 });
  const grilleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.35 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.90 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.72 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd, roughness: 0.08, metalness: 0.75, transparent: true, opacity: 0.42, side: THREE.DoubleSide
  });
  const redLightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const amberLightMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

  // Procedural Diagonal Black/White Hazard Chevron Bumper Texture (matches front view!)
  const chevCanvas = document.createElement('canvas');
  chevCanvas.width = 256; chevCanvas.height = 64;
  const cCtx = chevCanvas.getContext('2d');
  cCtx.fillStyle = '#f8fafc'; cCtx.fillRect(0, 0, 256, 64);
  cCtx.fillStyle = '#1e293b';
  for (let x = -64; x < 320; x += 28) {
    cCtx.beginPath();
    cCtx.moveTo(x, 64); cCtx.lineTo(x + 14, 64); cCtx.lineTo(x + 34, 0); cCtx.lineTo(x + 20, 0);
    cCtx.closePath(); cCtx.fill();
  }
  const chevTex = new THREE.CanvasTexture(chevCanvas);
  chevTex.colorSpace = THREE.SRGBColorSpace;
  const chevronMat = new THREE.MeshStandardMaterial({ map: chevTex, roughness: 0.5 });

  // 1. Low-Profile Dark Steel Main Underframe & Front Hazard Bumper (z = -1.78 .. +0.20, y = 0.16 .. 0.32)
  const frontFrame = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.16, 1.96), darkChassisMat);
  frontFrame.position.set(0, 0.24, -0.78);
  body.add(frontFrame);

  // Diagonal black/white chevron front bumper + centered emergency tow hitch + quad red/amber lights
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.13, 0.08), chevronMat);
  frontBumper.position.set(0, 0.22, -1.80);
  const frontHitch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, 0.12), darkChassisMat);
  frontHitch.position.set(0, 0.24, -1.90);
  body.add(frontBumper, frontHitch);
  for (const side of [-1, 1]) {
    for (let li = 0; li < 3; li++) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 8), li === 0 ? amberLightMat : redLightMat);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(side * (0.42 + li * 0.06), 0.22, -1.85);
      body.add(lamp);
    }
  }

  // 2. Sculpted White & Safety-Yellow Twin Side Pontoons + Rear U-Shaped Cradle Arms (ZERO overlapping faces!)
  for (const side of [-1, 1]) {
    // Forward fender deck stacked cleanly: lower white (y = 0.32..0.50) + upper yellow crown (y = 0.50..0.64)
    const fwdDeck = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.18, 1.76), whiteMat);
    fwdDeck.position.set(side * 0.49, 0.41, -0.68);
    const yelArch = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 1.62), yellowMat);
    yelArch.position.set(side * 0.49, 0.57, -0.61);
    body.add(fwdDeck, yelArch);

    // Dark slatted engine cooling grilles mounted cleanly outboard (+0.015) with zero coplanar overlap!
    const fwdGrille = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.34), grilleMat);
    fwdGrille.position.set(side * 0.725, 0.42, -1.04);
    const midGrille = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.58), grilleMat);
    midGrille.position.set(side * 0.73, 0.34, 0.46);
    body.add(fwdGrille, midGrille);

    // Twin Rear U-Shaped Cradle Arms (z = +0.20 .. +1.64): lower yellow (y=0.24..0.40) + upper white (y=0.40..0.55)
    const yelMid = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.16, 1.44), yellowMat);
    yelMid.position.set(side * 0.57, 0.32, 0.92);
    const rearArm = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.15, 1.44), whiteMat);
    rearArm.position.set(side * 0.57, 0.475, 0.92);
    const rearTopVent = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.025, 0.40), grilleMat);
    rearTopVent.position.set(side * 0.57, 0.565, 1.38);
    // Yellow rear tail block butt-jointed cleanly behind rearArm (z = +1.64 .. +1.82)
    const tailYellow = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.31, 0.18), yellowMat);
    tailYellow.position.set(side * 0.57, 0.395, 1.73);
    const tailRed = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.025), redLightMat);
    tailRed.position.set(side * 0.57, 0.34, 1.835);
    const tailTopBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.025), amberLightMat);
    tailTopBar.position.set(side * 0.57, 0.46, 1.835);
    body.add(yelMid, rearArm, rearTopVent, tailYellow, tailRed, tailTopBar);

    // Tall External Side Mirrors on twin tubular brackets
    const mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.025), darkChassisMat);
    mirrorArm.position.set(side * 0.74, 0.78, -1.32);
    const mirrorHead = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.18, 0.09), grilleMat);
    mirrorHead.position.set(side * 0.81, 0.82, -1.32);
    body.add(mirrorArm, mirrorHead);
  }

  // 3. Forward Enclosed Glass Operator Cab + REALISTIC DETAILED INTERIOR (z = -1.68 .. -0.92)
  const cabGroup = new THREE.Group();
  const cabBase = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.18, 0.74), yellowMat);
  cabBase.position.set(0, 0.41, -1.30);
  const cabFloor = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.02, 0.68), darkChassisMat);
  cabFloor.position.set(0, 0.51, -1.30);
  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.05, 0.78), whiteMat);
  cabRoof.position.set(0, 1.045, -1.28);

  // Detailed Operator Cab Interior: Sculpted seat + headrest + armrests, glowing telemetry dash, steering wheel & cradle joystick!
  const dashBody = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.18, 0.18), grilleMat);
  dashBody.position.set(0, 0.60, -1.55);
  const mfdScreen = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.10, 0.015), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
  mfdScreen.position.set(0.16, 0.64, -1.45);
  mfdScreen.rotation.x = -0.35;
  const gaugeStrip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.015), new THREE.MeshBasicMaterial({ color: 0x22c55e }));
  gaugeStrip.position.set(-0.14, 0.64, -1.45);
  gaugeStrip.rotation.x = -0.35;
  const steerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.24, 8), darkChassisMat);
  steerCol.position.set(-0.14, 0.66, -1.42);
  steerCol.rotation.x = 0.48;
  const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 8, 18), grilleMat);
  steerWheel.position.set(-0.14, 0.74, -1.36);
  steerWheel.rotation.x = 0.55;
  const joyBase = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.22), darkChassisMat);
  joyBase.position.set(0.18, 0.58, -1.24);
  const joyStick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.14, 8), grilleMat);
  joyStick.position.set(0.18, 0.67, -1.24);
  const joyKnob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), redLightMat);
  joyKnob.position.set(0.18, 0.74, -1.24);
  const seatCush = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.24), grilleMat);
  seatCush.position.set(-0.14, 0.61, -1.16);
  const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.28, 0.06), grilleMat);
  seatBack.position.set(-0.14, 0.77, -1.05);
  seatBack.rotation.x = -0.08;
  const seatHead = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.05), darkChassisMat);
  seatHead.position.set(-0.14, 0.94, -1.04);
  cabGroup.add(cabBase, cabFloor, cabRoof, dashBody, mfdScreen, gaugeStrip, steerCol, steerWheel, joyBase, joyStick, joyKnob, seatCush, seatBack, seatHead);

  // Sloped front windshield + rear glass + WORKING HINGED Port & Starboard Cab Entry Doors & Boarding Steps!
  const cabWindshield = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.50, 0.02), glassMat);
  cabWindshield.position.set(0, 0.76, -1.65);
  cabWindshield.rotation.x = 0.16;
  const cabRearGlass = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.50, 0.02), glassMat);
  cabRearGlass.position.set(0, 0.76, -0.92);
  const cabDoorPivots = [];
  for (const side of [-1, 1]) {
    // Hinged cab entry door pivoted cleanly at front A-pillar (z = -1.60)
    const doorPivot = new THREE.Group();
    doorPivot.position.set(side * 0.405, 0.76, -1.60);
    const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.48, 0.62), glassMat);
    doorGlass.position.set(0, 0, 0.32);
    const doorBottomRail = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.06, 0.64), yellowMat);
    doorBottomRail.position.set(0, -0.23, 0.32);
    const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 0.09), darkChassisMat);
    doorHandle.position.set(side * 0.022, -0.14, 0.52);
    doorPivot.add(doorGlass, doorBottomRail, doorHandle);
    cabGroup.add(doorPivot);
    cabDoorPivots.push({ pivot: doorPivot, side });

    // Lower steel boarding step tread on fender right below cab door for AI entry!
    const boardStep = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.025, 0.34), rimMat);
    boardStep.position.set(side * 0.68, 0.20, -1.32);
    body.add(boardStep);

    const postF = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.52, 0.04), darkChassisMat);
    postF.position.set(side * 0.405, 0.76, -1.62);
    postF.rotation.x = 0.16;
    const postR = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.52, 0.04), whiteMat);
    postR.position.set(side * 0.405, 0.76, -0.93);
    const grab = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.46, 8), darkChassisMat);
    grab.rotation.x = Math.PI / 2;
    grab.position.set(side * 0.45, 0.56, -1.30);
    cabGroup.add(postF, postR, grab);
  }
  const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.014, 0.014), grilleMat);
  wiper.position.set(-0.08, 0.56, -1.68);
  wiper.rotation.z = 0.22;
  const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.04, 12), darkChassisMat);
  beaconBase.position.set(-0.18, 1.09, -1.42);
  const redBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.09, 12), redLightMat);
  redBeacon.position.set(-0.18, 1.15, -1.42);
  cabGroup.add(cabWindshield, cabRearGlass, wiper, beaconBase, redBeacon);
  body.add(cabGroup);

  // 4. HUGE Front Drive Wheels (z = -0.34, r = 0.34) & Smaller Steerable Rear Wheels (z = +1.02, r = 0.24)
  const makeTugWheel = (r, w) => {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 24), tireMat);
    tire.rotation.z = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.52, r * 0.52, w + 0.02, 16), rimMat);
    rim.rotation.z = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.22, r * 0.22, w + 0.04, 10), darkChassisMat);
    hub.rotation.z = Math.PI / 2;
    wg.add(tire, rim, hub);
    return wg;
  };
  const rearSteerPivots = [];
  for (const side of [-1, 1]) {
    const fw = makeTugWheel(0.34, 0.22);
    fw.position.set(side * 0.56, 0.34, -0.34);
    body.add(fw);

    const rwPivot = new THREE.Group();
    rwPivot.position.set(side * 0.58, 0.24, 1.02);
    rwPivot.add(makeTugWheel(0.24, 0.17));
    body.add(rwPivot);
    rearSteerPivots.push(rwPivot);
  }

  // 5. WORKING HYDRAULIC TOWBARLESS NOSE-WHEEL CRADLE & CLAMP JAWS (inside the U-Bay!)
  const cradleGroup = new THREE.Group();
  cradleGroup.position.set(0, 0.22, 0.26);
  const cradleDeck = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.08, 0.62), darkChassisMat);
  cradleDeck.position.set(0, 0, 0.20);
  cradleGroup.add(cradleDeck);

  const clampL = new THREE.Group();
  clampL.position.set(-0.34, 0.12, 0.05);
  const jawL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.20, 0.58), grilleMat);
  jawL.position.set(0.05, 0, 0.28);
  const padL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.42), yellowMat);
  padL.position.set(0.13, 0, 0.30);
  clampL.add(jawL, padL);

  const clampR = new THREE.Group();
  clampR.position.set(0.34, 0.12, 0.05);
  const jawR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.20, 0.58), grilleMat);
  jawR.position.set(-0.05, 0, 0.28);
  const padR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.42), yellowMat);
  padR.position.set(-0.13, 0, 0.30);
  clampR.add(jawR, padR);

  cradleGroup.add(clampL, clampR);
  body.add(cradleGroup);

  alignToGround(body);

  const controls = {
    setAilerons(val) {
      // Steer rear cradle wheels smoothly left/right!
      const s = THREE.MathUtils.clamp(val, -1, 1) * 0.48;
      for (const p of rearSteerPivots) p.rotation.y = s;
    },
    setFlaps(val) {
      // Raise/lower the hydraulic nose-wheel cradle!
      const f = THREE.MathUtils.clamp(val, 0, 1);
      cradleGroup.position.y = 0.22 + f * 0.24;
    },
    setDoors(val) {
      // Open/close the towbarless nose-wheel clamp jaws!
      const d = THREE.MathUtils.clamp(val, 0, 1);
      clampL.rotation.y = -d * 0.48;
      clampR.rotation.y =  d * 0.48;
    },
    setEntryDoors(val) {
      // Swing open/close both side cab entry doors for AI crew entry/exit!
      const e = THREE.MathUtils.clamp(val, 0, 1);
      for (const cd of cabDoorPivots) cd.pivot.rotation.y = cd.side * e * 1.25;
    }
  };

  return { group: root, gear: null, afterburners: [], props: [], swingWings: null, controls };
}

/* ============================================================================
 * 11. MAIN-DECK CARGO HIGH LOADER (Airport Widebody Scissor-Lift GSE, True 1:1 Scale)
 * Built for Boeing 747-400F Nose & Main-Deck Cargo Doors:
 *   - Low-profile chassis, 6 airport wheels & 4 deployable outrigger stabilizer jacks
 *   - WORKING Front Elevating Roller Bridge (Flaps toggle) + X-Scissor Hydraulic Arms
 *   - WORKING Rear Elevating Scissor Lift (Bay/Cargo toggle) + ULD Air-Freight Pallet
 *   - Side-mounted Glass Operator Control Cab + Flashing Amber Strobe + Floodlights!
 * ============================================================================ */
export function buildHighLoaderBlueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.30, metalness: 0.18 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.36, metalness: 0.18 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.55 });
  const rollerMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.32, metalness: 0.78 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.16, metalness: 0.90 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.90 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd, roughness: 0.08, metalness: 0.75, transparent: true, opacity: 0.44, side: THREE.DoubleSide
  });
  const amberMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const uldMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.38, metalness: 0.55 });

  // 1. Low-Profile Heavy Steel Main Chassis (cleanly stacked with zero coplanar overlap!)
  const chassisRim = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.06, 4.10), darkSteelMat);
  chassisRim.position.set(0, 0.19, 0);
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.18, 4.05), yellowMat);
  chassis.position.set(0, 0.31, 0);
  body.add(chassisRim, chassis);

  // 6 Solid-Rubber Heavy Airport GSE Wheels (2 steerable front + 4 rear bogie)
  const makeLoaderWheel = () => {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.15, 18), tireMat);
    tire.rotation.z = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.165, 12), rollerMat);
    hub.rotation.z = Math.PI / 2;
    wg.add(tire, hub);
    return wg;
  };
  const frontSteerPivots = [];
  for (const side of [-1, 1]) {
    const fp = new THREE.Group();
    fp.position.set(side * 0.78, 0.21, -1.42);
    fp.add(makeLoaderWheel());
    body.add(fp);
    frontSteerPivots.push(fp);

    for (const rz of [0.85, 1.48]) {
      const rw = makeLoaderWheel();
      rw.position.set(side * 0.78, 0.21, rz);
      body.add(rw);
    }
  }

  // 4 Hydraulic Outrigger Stabilizer Jacks (front & rear corners)
  const stabilizers = [];
  for (const [sx, sz] of [[-0.86, -1.85], [0.86, -1.85], [-0.86, 1.85], [0.86, 1.85]]) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.14), darkSteelMat);
    housing.position.set(sx, 0.28, sz);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.18), yellowMat);
    pad.position.set(sx, 0.08, sz);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.20, 8), chromeMat);
    rod.position.set(sx, 0.18, sz);
    body.add(housing, pad, rod);
    stabilizers.push({ pad, rod });
  }

  // Helper: Build a detailed powered steel roller-ball deck with yellow safety rails!
  const makeRollerDeck = (w, d, hasFrontBumpers = false) => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.11, d), darkSteelMat);
    g.add(base);
    // Longitudinal roller conveyor strips
    for (let rx = -w * 0.40; rx <= w * 0.40; rx += w * 0.20) {
      const rStrip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, d - 0.12), rollerMat);
      rStrip.position.set(rx, 0.065, 0);
      g.add(rStrip);
    }
    // Safety-yellow side guide rails + upright stanchions
    for (const side of [-1, 1]) {
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, d), yellowMat);
      topRail.position.set(side * (w * 0.49), 0.30, 0);
      const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, d), yellowMat);
      midRail.position.set(side * (w * 0.49), 0.17, 0);
      g.add(topRail, midRail);
      for (let pz = -d * 0.42; pz <= d * 0.43; pz += d * 0.42) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.04), yellowMat);
        post.position.set(side * (w * 0.49), 0.17, pz);
        g.add(post);
      }
    }
    if (hasFrontBumpers) {
      // Soft dark rubber aircraft-docking nose bumpers on front lip!
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.14, 0.08), tireMat);
      bumper.position.set(0, 0.02, -d * 0.5 - 0.04);
      g.add(bumper);
    }
    return g;
  };

  // Helper: Articulated Dual X-Scissor Lift Arms + Chrome Hydraulic Ram!
  const makeScissorRig = (zCenter, spanZ) => {
    const rig = new THREE.Group();
    rig.position.set(0, 0.40, zCenter);
    const arms = [];
    for (const side of [-1, 1]) {
      const armA = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, spanZ), darkSteelMat);
      const armB = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, spanZ), darkSteelMat);
      armA.position.x = side * 0.62;
      armB.position.x = side * 0.54;
      const ram = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.042, spanZ * 0.62, 10), chromeMat);
      ram.position.x = side * 0.40;
      rig.add(armA, armB, ram);
      arms.push({ armA, armB, ram });
    }
    const updateHeight = (h) => {
      const clampedH = THREE.MathUtils.clamp(h, 0.12, spanZ * 0.88);
      const ang = Math.asin(clampedH / spanZ);
      for (const a of arms) {
        a.armA.position.y = clampedH * 0.5;
        a.armB.position.y = clampedH * 0.5;
        a.armA.rotation.x =  ang;
        a.armB.rotation.x = -ang;
        a.ram.position.y = clampedH * 0.45;
        a.ram.rotation.x = Math.PI * 0.5 - ang;
      }
    };
    updateHeight(0.18);
    body.add(rig);
    return { rig, updateHeight };
  };

  // 2. FRONT ELEVATING BRIDGE PLATFORM + ELEVATING OPERATOR CONTROL CAB!
  const frontBridge = makeRollerDeck(1.62, 1.85, true);
  frontBridge.position.set(0, 0.58, -1.08);

  // Side-mounted Hollow Glass Operator Control Cab + REALISTIC INTERIOR (elevates to 747 nose door level!)
  const opCab = new THREE.Group();
  opCab.position.set(1.04, 0.08, -0.35);
  // Lower apron stacked cleanly: bottom yellow band (y = 0..0.10) + white mid band (y = 0.10..0.32)
  const cabStripe = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.10, 0.78), yellowMat);
  cabStripe.position.y = 0.05;
  const cabBody = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 0.78), whiteMat);
  cabBody.position.y = 0.21;
  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.04, 0.80), whiteMat);
  cabRoof.position.y = 0.70;
  const strobe = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.042, 0.08, 10), amberMat);
  strobe.position.set(0, 0.76, -0.22);
  opCab.add(cabStripe, cabBody, cabRoof, strobe);

  // 4 thin corner pillars + 4 separate transparent glass panes (zero overlapping faces!)
  for (const [px, pz] of [[-0.215, -0.375], [0.215, -0.375], [-0.215, 0.375], [0.215, 0.375]]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.36, 0.03), darkSteelMat);
    post.position.set(px, 0.50, pz);
    opCab.add(post);
  }
  const gFront = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.34, 0.015), glassMat);
  gFront.position.set(0, 0.50, -0.375);
  const gLeft = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.34, 0.72), glassMat);
  gLeft.position.set(-0.215, 0.50, 0);
  const gRight = gLeft.clone();
  gRight.position.x = 0.215;
  // WORKING HINGED Rear Operator Cab Entry Door (pivots open cleanly for AI crew boarding!)
  const cabDoorPivot = new THREE.Group();
  cabDoorPivot.position.set(0.215, 0.42, 0.375);
  const cabDoorLower = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.20, 0.02), whiteMat);
  cabDoorLower.position.set(-0.20, -0.18, 0);
  const cabDoorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.34, 0.015), glassMat);
  cabDoorGlass.position.set(-0.20, 0.08, 0);
  const cabDoorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 0.025), darkSteelMat);
  cabDoorHandle.position.set(-0.34, -0.10, 0.02);
  cabDoorPivot.add(cabDoorLower, cabDoorGlass, cabDoorHandle);
  opCab.add(gFront, gLeft, gRight, cabDoorPivot);

  // Side Access Boarding Steps on starboard chassis directly under the operator cab entry!
  for (let s = 0; s < 3; s++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.025, 0.30), rollerMat);
    step.position.set(0.92, 0.14 + s * 0.15, -0.95);
    body.add(step);
  }

  // Detailed Operator Interior: Control console, glowing load display, dual lift joysticks, E-stop & seat!
  const ctrlDesk = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.10, 0.20), darkSteelMat);
  ctrlDesk.position.set(0, 0.37, -0.22);
  const loadDisp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.012), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
  loadDisp.position.set(-0.08, 0.44, -0.24);
  loadDisp.rotation.x = -0.5;
  for (const jx of [0.04, 0.11]) {
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.010, 0.10, 6), tireMat);
    stick.position.set(jx, 0.46, -0.20);
    opCab.add(stick);
  }
  const eStop = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.025, 8), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
  eStop.position.set(-0.13, 0.43, -0.15);
  const opSeatCush = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.22), tireMat);
  opSeatCush.position.set(0, 0.35, 0.12);
  const opSeatBack = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.24, 0.05), tireMat);
  opSeatBack.position.set(0, 0.49, 0.22);
  opCab.add(ctrlDesk, loadDisp, eStop, opSeatCush, opSeatBack);

  frontBridge.add(opCab);
  body.add(frontBridge);

  const frontScissors = makeScissorRig(-1.08, 2.24);

  // 3. REAR MAIN ELEVATING SCISSOR LIFT PLATFORM + ULD AIR-FREIGHT CONTAINER!
  const rearLift = makeRollerDeck(1.62, 1.98, false);
  rearLift.position.set(0, 0.58, 0.98);
  // Silver & Yellow-Strapped ULD Air-Freight Container (clean 0.015 strap clearance — zero z-fighting!)
  const uldBox = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.92, 1.12), uldMat);
  uldBox.position.set(0, 0.52, 0);
  const uldStrap = new THREE.Mesh(new THREE.BoxGeometry(1.21, 0.95, 0.07), yellowMat);
  uldStrap.position.set(0, 0.52, 0);
  rearLift.add(uldBox, uldStrap);
  body.add(rearLift);

  const rearScissors = makeScissorRig(0.98, 2.24);

  alignToGround(body);

  const controls = {
    setAilerons(val) {
      // Steer front wheels left/right!
      const s = THREE.MathUtils.clamp(val, -1, 1) * 0.48;
      for (const p of frontSteerPivots) p.rotation.y = s;
    },
    setFlaps(val) {
      // Raise/lower Front Bridge + Elevating Operator Cab cleanly up to 747-400F main-deck sill (y = 2.26)!
      const f = THREE.MathUtils.clamp(val, 0, 1);
      const liftH = 0.18 + f * 1.68;
      frontBridge.position.y = 0.40 + liftH;
      frontScissors.updateHeight(liftH);
      for (const st of stabilizers) {
        st.pad.position.y = 0.08 - f * 0.055;
      }
    },
    setDoors(val) {
      // Raise/lower Rear Main Scissor Lift Platform + ULD Container flush with Front Bridge (y = 2.26)!
      const d = THREE.MathUtils.clamp(val, 0, 1);
      const liftH = 0.18 + d * 1.68;
      rearLift.position.y = 0.40 + liftH;
      rearScissors.updateHeight(liftH);
    },
    setEntryDoors(val) {
      // Swing open/close the elevating Operator Cab entry door for AI crew!
      cabDoorPivot.rotation.y = THREE.MathUtils.clamp(val, 0, 1) * 1.45;
    }
  };

  return { group: root, gear: null, afterburners: [], props: [], swingWings: null, controls };
}

/* ============================================================================
 * 12. AVIATION FUEL TRUCK (4-View Blueprint Ref, True 1:1 Scale: Len 4.05u, W 1.06u)
 * Matched to 4-view blueprint:
 *   - Cab-Over-Engine (COE) forward cab + twin wipers + slatted grille + tall mirrors
 *   - Mid-chassis Jet-A1 Pumping & Metering Module with recessed gauge panel
 *   - Elliptical horizontal Jet-A1 tanker with 4 top manhole hatches (2x2),
 *     3 aft vapor pipes, full roof spill coaming & rear curved aluminum ladder
 *   - Dual rear tires, under-chassis storage box & muffler, WORKING elevating
 *     underwing refueling boom (Flaps) & extending Jet-A1 hose (Bay/Cargo)!
 * ============================================================================ */
export function buildFuelTruckBlueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28, metalness: 0.20 });
  const tankMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.24, metalness: 0.55 });
  const redHazardMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.36, metalness: 0.15 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.40, metalness: 0.15 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.58, metalness: 0.50 });
  const grilleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.35 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.18, metalness: 0.88 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.90 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd, roughness: 0.08, metalness: 0.78, transparent: true, opacity: 0.45, side: THREE.DoubleSide
  });
  const headLightMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
  const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const amberMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

  // Procedural Pump & Gauge Control Panel Texture (matches side-view blueprint!)
  const pumpCanvas = document.createElement('canvas');
  pumpCanvas.width = 256; pumpCanvas.height = 256;
  const pCtx = pumpCanvas.getContext('2d');
  pCtx.fillStyle = '#334155'; pCtx.fillRect(0, 0, 256, 256);
  pCtx.fillStyle = '#0f172a'; pCtx.fillRect(16, 16, 224, 224);
  // 3 analog pressure dials + flow counter + red emergency shutoff + hose reel
  for (let i = 0; i < 3; i++) {
    pCtx.fillStyle = '#f8fafc';
    pCtx.beginPath(); pCtx.arc(58 + i * 44, 72, 16, 0, Math.PI * 2); pCtx.fill();
    pCtx.strokeStyle = '#ef4444'; pCtx.lineWidth = 3;
    pCtx.beginPath(); pCtx.moveTo(58 + i * 44, 72); pCtx.lineTo(66 + i * 44, 62); pCtx.stroke();
  }
  pCtx.fillStyle = '#22c55e'; pCtx.fillRect(42, 110, 110, 28);
  pCtx.fillStyle = '#1e293b'; pCtx.fillRect(174, 48, 48, 130);
  pCtx.fillStyle = '#ef4444';
  pCtx.beginPath(); pCtx.arc(198, 206, 16, 0, Math.PI * 2); pCtx.fill();
  const pumpTex = new THREE.CanvasTexture(pumpCanvas);
  pumpTex.colorSpace = THREE.SRGBColorSpace;
  const pumpPanelMat = new THREE.MeshStandardMaterial({ map: pumpTex, roughness: 0.5 });

  // 1. Heavy Steel Chassis Frame Rails (z = -1.96 .. +1.96)
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.14, 3.85), darkSteelMat);
  frame.position.set(0, 0.34, 0.02);
  body.add(frame);

  // Under-chassis storage cabinets mounted cleanly outboard of the 0.68-wide frame rails (zero overlap!)
  for (const side of [-1, 1]) {
    const sideBox = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.54), whiteMat);
    sideBox.position.set(side * 0.43, 0.28, -0.22);
    body.add(sideBox);
  }
  const muffler = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.50, 14), darkSteelMat);
  muffler.rotation.x = Math.PI / 2;
  muffler.position.set(0.45, 0.28, 0.42);
  body.add(muffler);

  // 2. Hollow Glass-Walled Cab-Over-Engine (COE) Truck Cab + REALISTIC DUAL-SEAT INTERIOR!
  const cabLower = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.48, 0.78), whiteMat);
  cabLower.position.set(0, 0.68, -1.56);
  const cabBackWall = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.44, 0.05), whiteMat);
  cabBackWall.position.set(0, 1.14, -1.19);
  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.05, 0.78), whiteMat);
  cabRoof.position.set(0, 1.385, -1.56);
  // Thin front corner A-pillars + panoramic front windshield + side windows (zero solid block overlap!)
  const cabWindshield = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.42, 0.02), glassMat);
  cabWindshield.position.set(0, 1.14, -1.94);
  cabWindshield.rotation.x = 0.06;
  const cabDoorPivots = [];
  for (const side of [-1, 1]) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.05), whiteMat);
    aPillar.position.set(side * 0.46, 1.14, -1.92);

    // WORKING HINGED COE Cab Entry Door (pivoted at front A-pillar z = -1.90) + 2 Boarding Steps!
    const doorPivot = new THREE.Group();
    doorPivot.position.set(side * 0.48, 0.94, -1.90);
    const doorLower = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.44, 0.66), whiteMat);
    doorLower.position.set(0, -0.22, 0.34);
    const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.40, 0.64), glassMat);
    doorGlass.position.set(0, 0.20, 0.34);
    const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.03, 0.09), grilleMat);
    doorHandle.position.set(side * 0.022, -0.06, 0.54);
    doorPivot.add(doorLower, doorGlass, doorHandle);
    body.add(doorPivot);
    cabDoorPivots.push({ pivot: doorPivot, side });

    // Twin recessed steel boarding steps below each COE cab door for AI driver entry!
    for (let st = 0; st < 2; st++) {
      const bStep = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.022, 0.26), chromeMat);
      bStep.position.set(side * 0.51, 0.26 + st * 0.16, -1.68);
      body.add(bStep);
    }

    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.025), headLightMat);
    hl.position.set(side * 0.36, 0.42, -2.01);
    const mArm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.02), darkSteelMat);
    mArm.position.set(side * 0.55, 1.16, -1.86);
    const mHead = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.07), grilleMat);
    mHead.position.set(side * 0.60, 1.10, -1.86);
    body.add(aPillar, hl, mArm, mHead);
  }
  // Detailed COE Truck Cab Interior: Dual air-ride seats + headrests, glowing gauge dash, steering wheel & shifter!
  const truckDash = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.14, 0.18), grilleMat);
  truckDash.position.set(0, 0.99, -1.82);
  const truckGauges = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.015), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
  truckGauges.position.set(-0.22, 1.03, -1.72);
  truckGauges.rotation.x = -0.35;
  const truckWheel = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 8, 18), grilleMat);
  truckWheel.position.set(-0.22, 1.09, -1.66);
  truckWheel.rotation.x = 0.62;
  const shifter = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.010, 0.16, 6), chromeMat);
  shifter.position.set(0.02, 1.02, -1.62);
  for (const sx of [-0.22, 0.22]) {
    const sCush = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.24), grilleMat);
    sCush.position.set(sx, 0.97, -1.42);
    const sBack = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.28, 0.05), grilleMat);
    sBack.position.set(sx, 1.13, -1.30);
    const sHead = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.045), darkSteelMat);
    sHead.position.set(sx, 1.30, -1.29);
    body.add(sCush, sBack, sHead);
  }
  body.add(truckDash, truckGauges, truckWheel, shifter);

  for (const wx of [-0.20, 0.20]) {
    const wip = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.014, 0.014), grilleMat);
    wip.position.set(wx, 0.96, -1.96);
    wip.rotation.z = 0.12;
    body.add(wip);
  }
  for (let g = 0; g < 3; g++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.045, 0.025), grilleMat);
    slat.position.set(0, 0.66 + g * 0.09, -1.965);
    body.add(slat);
  }
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.18, 0.10), whiteMat);
  frontBumper.position.set(0, 0.36, -1.96);
  const cabBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.048, 0.08, 10), amberMat);
  cabBeacon.position.set(0, 1.45, -1.56);
  body.add(cabLower, cabBackWall, cabRoof, cabWindshield, frontBumper, cabBeacon);

  // 3. Mid-Chassis Jet-A1 Pumping & Metering Control Module (cleanly stacked below red cap — ZERO overlap!)
  const pumpModule = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.78, 0.62), whiteMat);
  pumpModule.position.set(0, 0.81, -0.78);
  const pumpRedTop = new THREE.Mesh(new THREE.BoxGeometry(1.00, 0.14, 0.64), redHazardMat);
  pumpRedTop.position.set(0, 1.27, -0.78);
  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.62, 0.52), pumpPanelMat);
    panel.position.set(side * 0.502, 0.80, -0.78);
    body.add(panel);
  }
  body.add(pumpModule, pumpRedTop);

  // 4. Elliptical Horizontal Jet-A1 Fuel Tank (watertight domed front & rear bulkheads!)
  const tank = createLoftedFuselage([
    { z: -0.46, y: 0.94, rx: 0.02, ry: 0.015 },
    { z: -0.42, y: 0.94, rx: 0.44, ry: 0.26 },
    { z: -0.30, y: 0.94, rx: 0.54, ry: 0.34 },
    { z:  1.68, y: 0.94, rx: 0.54, ry: 0.34 },
    { z:  1.82, y: 0.94, rx: 0.42, ry: 0.24 },
    { z:  1.88, y: 0.94, rx: 0.02, ry: 0.015 }
  ], 36, tankMat, 2);
  body.add(tank);

  // Red Jet-A1 Aviation Hazard Stripe along both flanks of the elliptical tank
  for (const side of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.12, 2.02), redHazardMat);
    stripe.position.set(side * 0.545, 0.94, 0.68);
    body.add(stripe);
  }

  // Roof Spill Coaming Rails + 4 Bolted Circular Manhole Hatches (2x2!) + 3 Aft Vapor Pipes (per top view!)
  for (const side of [-1, 1]) {
    const coam = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 2.06), whiteMat);
    coam.position.set(side * 0.38, 1.32, 0.68);
    body.add(coam);
  }
  for (const [mx, mz] of [[-0.16, 0.04], [0.16, 0.04], [-0.16, 0.42], [0.16, 0.42]]) {
    const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.06, 16), chromeMat);
    hatch.position.set(mx, 1.30, mz);
    body.add(hatch);
  }
  for (const vx of [-0.18, 0.0, 0.18]) {
    const vPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.62, 10), chromeMat);
    vPipe.rotation.x = Math.PI / 2;
    vPipe.position.set(vx, 1.31, 1.18);
    body.add(vPipe);
  }

  // Rear Curved Aluminum Access Ladder + Rear Bumper & Tail Lights (matches rear & side views!)
  for (const lx of [-0.12, 0.12]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.02, 8), chromeMat);
    rail.position.set(lx, 0.92, 1.90);
    body.add(rail);
  }
  for (let r = 0; r < 5; r++) {
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 8), chromeMat);
    rung.rotation.z = Math.PI / 2;
    rung.position.set(0, 0.50 + r * 0.21, 1.90);
    body.add(rung);
  }
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.16, 0.10), darkSteelMat);
  rearBumper.position.set(0, 0.42, 1.96);
  for (const side of [-1, 1]) {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.03), tailLightMat);
    tl.position.set(side * 0.36, 0.42, 2.015);
    body.add(tl);
  }
  body.add(rearBumper);

  // 5. Steerable Front Wheels & Dual Rear Axle Tires (matches rear view!)
  const makeTruckWheel = (dual = false) => {
    const wg = new THREE.Group();
    const offsets = dual ? [-0.07, 0.07] : [0];
    for (const ox of offsets) {
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.11, 20), tireMat);
      tire.rotation.z = Math.PI / 2;
      tire.position.x = ox;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 14), chromeMat);
      rim.rotation.z = Math.PI / 2;
      rim.position.x = ox;
      wg.add(tire, rim);
    }
    return wg;
  };
  const frontSteerPivots = [];
  for (const side of [-1, 1]) {
    const fp = new THREE.Group();
    fp.position.set(side * 0.44, 0.25, -1.42);
    fp.add(makeTruckWheel(false));
    body.add(fp);
    frontSteerPivots.push(fp);

    const rw = makeTruckWheel(true);
    rw.position.set(side * 0.42, 0.25, 1.16);
    body.add(rw);
  }

  // 6. WORKING Elevating Underwing Refueling Lift Platform (Flaps) with Twin Telescoping Columns & Hose (Doors)!
  const refuelLift = new THREE.Group();
  refuelLift.position.set(0, 1.38, -0.78);
  const liftDeck = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.05, 0.56), darkSteelMat);
  refuelLift.add(liftDeck);
  // Crisp yellow safety guardrail posts & top bar around the refueling lift deck
  for (const side of [-1, 1]) {
    const rSide = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.56), yellowMat);
    rSide.position.set(side * 0.45, 0.24, 0);
    refuelLift.add(rSide);
    for (const pz of [-0.26, 0.26]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24, 0.03), yellowMat);
      post.position.set(side * 0.45, 0.12, pz);
      refuelLift.add(post);
    }
  }
  const rFront = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.03, 0.03), yellowMat);
  rFront.position.set(0, 0.24, -0.26);
  const rBack = rFront.clone();
  rBack.position.z = 0.26;
  refuelLift.add(rFront, rBack);
  body.add(refuelLift);

  // Twin Telescoping Chrome Hydraulic Columns anchoring the Refuel Lift to the pump module!
  const liftCols = [];
  for (const cx of [-0.32, 0.32]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, 1.0, 10), chromeMat);
    col.position.set(cx, 1.34, -0.78);
    col.scale.y = 0.08;
    body.add(col);
    liftCols.push(col);
  }

  const hoseBoom = new THREE.Group();
  hoseBoom.position.set(-0.52, 0.86, -0.78);
  const hosePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.95, 10), grilleMat);
  hosePipe.rotation.z = Math.PI / 2;
  hosePipe.position.x = -0.45;
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.14, 10), redHazardMat);
  nozzle.rotation.z = Math.PI / 2;
  nozzle.position.x = -0.94;
  hoseBoom.add(hosePipe, nozzle);
  hoseBoom.scale.x = 0.05;
  body.add(hoseBoom);

  alignToGround(body);

  const controls = {
    setAilerons(val) {
      const s = THREE.MathUtils.clamp(val, -1, 1) * 0.48;
      for (const p of frontSteerPivots) p.rotation.y = s;
    },
    setFlaps(val) {
      // Raise/lower the underwing refueling operator lift deck + extend telescoping chrome columns!
      const f = THREE.MathUtils.clamp(val, 0, 1);
      const liftY = 1.38 + f * 0.72;
      refuelLift.position.y = liftY;
      const colH = Math.max(0.08, liftY - 1.30);
      for (const col of liftCols) {
        col.scale.y = colH;
        col.position.y = 1.30 + colH * 0.5;
      }
    },
    setDoors(val) {
      // Extend/retract the Jet-A1 underwing pressure-refueling hose & nozzle!
      const d = THREE.MathUtils.clamp(val, 0, 1);
      hoseBoom.scale.x = 0.08 + d * 0.95;
    },
    setEntryDoors(val) {
      // Swing open/close both COE cab doors for AI driver/operator boarding!
      const e = THREE.MathUtils.clamp(val, 0, 1);
      for (const cd of cabDoorPivots) cd.pivot.rotation.y = cd.side * e * 1.18;
    }
  };

  return { group: root, gear: null, afterburners: [], props: [], swingWings: null, controls };
}

/* ============================================================================
 * 13. COMPACT PUSHBACK TUG FOR SMALLER PLANES (TUG GT-35 / MA-50 Blueprint)
 * Exact blueprint measurements at 0.40 u/m:
 *   - Length 204.1" (5.18m -> 2.07u), Body 179.1" (1.82u), Width 86.0" (0.87u)
 *   - Height 75" cab (0.76u), 49" engine hood (0.50u), 35" rear deck (0.36u)
 *   - Wheelbase 80.0" (0.81u) with 4 chunky equal-sized airport tractor tires
 *   - Forward glass cab (sloped windshield + angled rear door + steering wheel),
 *     tapered nose cheeks, hinged top engine hatches, recessed mid "TUG" step,
 *     front & rear E-hitches + WORKING hinged Towbar (Bay/Cargo)!
 * ============================================================================ */
export function buildSmallTugBlueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.34, metalness: 0.16 });
  const whiteRoofMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.30, metalness: 0.15 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.58, metalness: 0.55 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.90 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.72 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd, roughness: 0.08, metalness: 0.75, transparent: true, opacity: 0.42, side: THREE.DoubleSide
  });
  const headLightMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
  const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const amberMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

  // 1. Heavy Armored Ballast Lower Chassis & Tapered Nose (butt-jointed with ZERO coplanar overlap!)
  const noseBox = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.28, 0.34), yellowMat);
  noseBox.position.set(0, 0.28, -0.73); // z = -0.90 .. -0.56
  const mainBody = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.34, 1.20), yellowMat);
  mainBody.position.set(0, 0.32, 0.04);  // z = -0.56 .. +0.64
  const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.22, 0.24), yellowMat);
  rearDeck.position.set(0, 0.26, 0.76);  // z = +0.64 .. +0.88 (35" stepped-down rear deck!)
  // Heavy dark steel front & rear bumpers cleanly outboard of nose/tail
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.16, 0.06), darkSteelMat);
  frontBumper.position.set(0, 0.20, -0.93);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.18, 0.06), darkSteelMat);
  rearBumper.position.set(0, 0.22, 0.91);
  body.add(noseBox, mainBody, rearDeck, frontBumper, rearBumper);

  // Recessed side ballast/step panel cleanly outboard (x = ±0.435) + headlights & tail lights
  for (const side of [-1, 1]) {
    const stepBox = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.34), darkSteelMat);
    stepBox.position.set(side * 0.435, 0.24, 0.10);
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.025), headLightMat);
    hl.position.set(side * 0.25, 0.36, -0.915);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.025), tailLightMat);
    tl.position.set(side * 0.28, 0.31, 0.95);
    body.add(stepBox, hl, tl);
  }

  // WORKING Hinged Twin Top Engine Service Hatches (sitting cleanly above mainBody top y = 0.49!)
  const hoodL = new THREE.Group();
  hoodL.position.set(-0.28, 0.505, 0.24);
  const hoodMeshL = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.028, 0.62), yellowMat);
  hoodMeshL.position.x = 0.135;
  hoodL.add(hoodMeshL);
  const hoodR = new THREE.Group();
  hoodR.position.set(0.28, 0.505, 0.24);
  const hoodMeshR = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.028, 0.62), yellowMat);
  hoodMeshR.position.x = -0.135;
  hoodR.add(hoodMeshR);
  body.add(hoodL, hoodR);

  // 2. Forward Enclosed Glass Operator Cab + REALISTIC INTERIOR (Height 75" -> 0.76u)
  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.04, 0.58), whiteRoofMat);
  cabRoof.position.set(0, 0.75, -0.48);
  const cabWindshield = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.32, 0.02), glassMat);
  cabWindshield.position.set(0, 0.57, -0.79);
  cabWindshield.rotation.x = 0.22;
  const cabRearGlass = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.26, 0.02), glassMat);
  cabRearGlass.position.set(0, 0.60, -0.20);
  const cabDoorPivots = [];
  for (const side of [-1, 1]) {
    // WORKING HINGED Cab Entry Door (pivoted at front A-pillar z = -0.76) + lower boarding step!
    const doorPivot = new THREE.Group();
    doorPivot.position.set(side * 0.33, 0.58, -0.76);
    const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.28, 0.50), glassMat);
    doorGlass.position.set(0, 0, 0.26);
    const doorRail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.52), yellowMat);
    doorRail.position.set(0, -0.14, 0.26);
    const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.07), darkSteelMat);
    doorHandle.position.set(side * 0.02, -0.09, 0.42);
    doorPivot.add(doorGlass, doorRail, doorHandle);
    body.add(doorPivot);
    cabDoorPivots.push({ pivot: doorPivot, side });

    // Lower side boarding step below the cab door for AI driver entry
    const bStep = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.022, 0.26), rimMat);
    bStep.position.set(side * 0.41, 0.16, -0.52);
    body.add(bStep);

    const pF = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.35, 0.034), darkSteelMat);
    pF.position.set(side * 0.33, 0.57, -0.77);
    pF.rotation.x = 0.22;
    const pR = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.33, 0.034), yellowMat);
    pR.position.set(side * 0.33, 0.58, -0.21);
    body.add(pF, pR);
  }
  // Detailed Compact Tug Cab Interior: Dash with glowing gauges, steering column+wheel, shift lever, sculpted seat+headrest!
  const tugDash = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.11, 0.14), darkSteelMat);
  tugDash.position.set(0, 0.49, -0.70);
  const tugGauges = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.012), new THREE.MeshBasicMaterial({ color: 0x22c55e }));
  tugGauges.position.set(0.14, 0.52, -0.625);
  tugGauges.rotation.x = -0.35;
  const steerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.16, 8), darkSteelMat);
  steerCol.position.set(0.14, 0.52, -0.66);
  steerCol.rotation.x = 0.45;
  const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.070, 0.012, 8, 16), darkSteelMat);
  steerWheel.position.set(0.14, 0.58, -0.62);
  steerWheel.rotation.x = 0.55;
  const gearLever = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.010, 0.13, 6), rimMat);
  gearLever.position.set(-0.04, 0.53, -0.58);
  const parkKnob = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 0.025), yellowMat);
  parkKnob.position.set(-0.04, 0.60, -0.58);
  const drvCush = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.05, 0.20), darkSteelMat);
  drvCush.position.set(0.14, 0.48, -0.44);
  const drvBack = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.20, 0.045), darkSteelMat);
  drvBack.position.set(0.14, 0.59, -0.35);
  const drvHead = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.04), tireMat);
  drvHead.position.set(0.14, 0.70, -0.34);
  const strobe = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.06, 10), amberMat);
  strobe.position.set(0, 0.80, -0.48);
  body.add(cabRoof, cabWindshield, cabRearGlass, tugDash, tugGauges, steerCol, steerWheel, gearLever, parkKnob, drvCush, drvBack, drvHead, strobe);

  // 3. Front & Rear Heavy Steel E-Hitches + Drop Pins (8.0" overhang each end!)
  for (const hz of [-0.99, 0.99]) {
    const hitch = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.10, 0.14), darkSteelMat);
    hitch.position.set(0, 0.22, hz);
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.18, 8), yellowMat);
    pin.position.set(0, 0.27, hz + Math.sign(hz) * 0.04);
    body.add(hitch, pin);
  }

  // WORKING Articulated Yellow Regional-Jet Towbar attached to Front E-Hitch (Bay/Cargo toggle!)
  const towbarPivot = new THREE.Group();
  towbarPivot.position.set(0, 0.22, -1.03);
  const tbPole = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 1.35, 10), yellowMat);
  tbPole.rotation.x = Math.PI / 2;
  tbPole.position.z = -0.68;
  const tbHead = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.14), darkSteelMat);
  tbHead.position.z = -1.36;
  const tbWheels = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.22, 12), tireMat);
  tbWheels.rotation.z = Math.PI / 2;
  tbWheels.position.set(0, -0.06, -0.58);
  towbarPivot.add(tbPole, tbHead, tbWheels);
  body.add(towbarPivot);

  // 4. Four Chunky Equal-Sized Airport Tractor Tires (Wheelbase 80" -> 0.81u!)
  const makeSmallWheel = () => {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.15, 22), tireMat);
    tire.rotation.z = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.165, 14), rimMat);
    rim.rotation.z = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.18, 10), darkSteelMat);
    hub.rotation.z = Math.PI / 2;
    wg.add(tire, rim, hub);
    return wg;
  };
  const frontSteerPivots = [];
  for (const side of [-1, 1]) {
    const fp = new THREE.Group();
    fp.position.set(side * 0.42, 0.21, -0.30);
    fp.add(makeSmallWheel());
    body.add(fp);
    frontSteerPivots.push(fp);

    const rw = makeSmallWheel();
    rw.position.set(side * 0.42, 0.21, 0.51);
    body.add(rw);
  }

  alignToGround(body);

  const controls = {
    setAilerons(val) {
      const s = THREE.MathUtils.clamp(val, -1, 1) * 0.52;
      for (const p of frontSteerPivots) p.rotation.y = s;
    },
    setFlaps(val) {
      // Open/close the twin top engine hood service hatches!
      const f = THREE.MathUtils.clamp(val, 0, 1);
      hoodL.rotation.z =  f * 1.15;
      hoodR.rotation.z = -f * 1.15;
    },
    setDoors(val) {
      // Raise/deploy the articulated front aircraft towbar!
      const d = THREE.MathUtils.clamp(val, 0, 1);
      towbarPivot.rotation.x = d * 0.32;
    },
    setEntryDoors(val) {
      // Swing open/close both side cab entry doors for AI driver entry/exit!
      const e = THREE.MathUtils.clamp(val, 0, 1);
      for (const cd of cabDoorPivots) cd.pivot.rotation.y = cd.side * e * 1.25;
    }
  };

  return { group: root, gear: null, afterburners: [], props: [], swingWings: null, controls };
}

/* ============================================================================
 * 14. ELONGATED CARGO FLATBED TRUCK (COE Fuel-Truck Cab + Long Roller Flatbed)
 * Built on an elongated 3-axle tandem-rear Fuel-Truck COE chassis (Len 5.45u):
 *   - Exact hollow glass-walled COE cab (dual seats, gauges, wheel, shifter,
 *     working hinged Cab Doors + twin boarding steps, slatted grille & wipers)
 *   - Long steel roller-ball flatbed (width 1.64u, length 4.25u — holds 3 ULDs!)
 *     calibrated so roller top sits at EXACTLY y = 0.66u — dead-flush with the
 *     Cargo High Loader's lowered rear scissor deck!
 *   - Tandem dual rear axles, safety-yellow side rails & folding rear pallet stops!
 * ============================================================================ */
export function buildCargoFlatbedTruckBlueprint() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28, metalness: 0.20 });
  const blueStripeMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.34, metalness: 0.22 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.38, metalness: 0.16 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.56, metalness: 0.52 });
  const rollerMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.32, metalness: 0.78 });
  const grilleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.35 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.18, metalness: 0.88 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.90 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd, roughness: 0.08, metalness: 0.78, transparent: true, opacity: 0.45, side: THREE.DoubleSide
  });
  const headLightMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
  const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const amberMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

  // 1. Elongated Heavy Steel Chassis Frame Rails (z = -2.62 .. +2.68, Len 5.30u!)
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 5.26), darkSteelMat);
  frame.position.set(0, 0.36, 0.04);
  body.add(frame);

  // Under-bed storage boxes & air-brake tanks mounted cleanly outboard of frame rails (zero overlap!)
  for (const side of [-1, 1]) {
    const sBox = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.20, 0.68), darkSteelMat);
    sBox.position.set(side * 0.50, 0.32, -0.78);
    body.add(sBox);
  }
  const airTank = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.58, 12), darkSteelMat);
  airTank.rotation.x = Math.PI / 2;
  airTank.position.set(0.50, 0.32, 0.08);
  body.add(airTank);

  // 2. Hollow Glass-Walled Fuel-Truck COE Cab + REALISTIC DUAL-SEAT INTERIOR (z = -2.68 .. -1.88)
  const cabZ = -2.28;
  const cabLower = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.48, 0.78), whiteMat);
  cabLower.position.set(0, 0.68, cabZ);
  const cabStripe = new THREE.Mesh(new THREE.BoxGeometry(1.00, 0.10, 0.79), blueStripeMat);
  cabStripe.position.set(0, 0.52, cabZ);
  const cabBackWall = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.44, 0.05), whiteMat);
  cabBackWall.position.set(0, 1.14, cabZ + 0.37);
  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.05, 0.78), whiteMat);
  cabRoof.position.set(0, 1.385, cabZ);
  const cabWindshield = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.42, 0.02), glassMat);
  cabWindshield.position.set(0, 1.14, cabZ - 0.38);
  cabWindshield.rotation.x = 0.06;

  const cabDoorPivots = [];
  for (const side of [-1, 1]) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.05), whiteMat);
    aPillar.position.set(side * 0.46, 1.14, cabZ - 0.36);

    // Working Hinged COE Cab Entry Door + Twin Chrome Boarding Steps!
    const doorPivot = new THREE.Group();
    doorPivot.position.set(side * 0.48, 0.94, cabZ - 0.34);
    const doorLower = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.44, 0.66), whiteMat);
    doorLower.position.set(0, -0.22, 0.34);
    const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.40, 0.64), glassMat);
    doorGlass.position.set(0, 0.20, 0.34);
    const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.03, 0.09), grilleMat);
    doorHandle.position.set(side * 0.022, -0.06, 0.54);
    doorPivot.add(doorLower, doorGlass, doorHandle);
    body.add(doorPivot);
    cabDoorPivots.push({ pivot: doorPivot, side });

    for (let st = 0; st < 2; st++) {
      const bStep = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.022, 0.26), chromeMat);
      bStep.position.set(side * 0.51, 0.26 + st * 0.16, cabZ - 0.12);
      body.add(bStep);
    }

    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.025), headLightMat);
    hl.position.set(side * 0.36, 0.42, cabZ - 0.45);
    const mArm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.02), darkSteelMat);
    mArm.position.set(side * 0.55, 1.16, cabZ - 0.30);
    const mHead = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.07), grilleMat);
    mHead.position.set(side * 0.60, 1.10, cabZ - 0.30);
    body.add(aPillar, hl, mArm, mHead);
  }

  // Dual-Seat COE Interior: Seats + Headrests, Glowing Gauges, Steering Wheel & Chrome Shifter
  const truckDash = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.14, 0.18), grilleMat);
  truckDash.position.set(0, 0.99, cabZ - 0.26);
  const truckGauges = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.015), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
  truckGauges.position.set(-0.22, 1.03, cabZ - 0.16);
  truckGauges.rotation.x = -0.35;
  const truckWheel = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 8, 18), grilleMat);
  truckWheel.position.set(-0.22, 1.09, cabZ - 0.10);
  truckWheel.rotation.x = 0.62;
  const shifter = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.010, 0.16, 6), chromeMat);
  shifter.position.set(0.02, 1.02, cabZ - 0.06);
  for (const sx of [-0.22, 0.22]) {
    const sCush = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.24), grilleMat);
    sCush.position.set(sx, 0.97, cabZ + 0.14);
    const sBack = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.28, 0.05), grilleMat);
    sBack.position.set(sx, 1.13, cabZ + 0.26);
    const sHead = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.045), darkSteelMat);
    sHead.position.set(sx, 1.30, cabZ + 0.27);
    body.add(sCush, sBack, sHead);
  }
  for (const wx of [-0.20, 0.20]) {
    const wip = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.014, 0.014), grilleMat);
    wip.position.set(wx, 0.96, cabZ - 0.40);
    wip.rotation.z = 0.12;
    body.add(wip);
  }
  for (let g = 0; g < 3; g++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.045, 0.025), grilleMat);
    slat.position.set(0, 0.66 + g * 0.09, cabZ - 0.405);
    body.add(slat);
  }
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.18, 0.10), whiteMat);
  frontBumper.position.set(0, 0.36, cabZ - 0.40);
  const cabBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.048, 0.08, 10), amberMat);
  cabBeacon.position.set(0, 1.45, cabZ);
  body.add(cabLower, cabStripe, cabBackWall, cabRoof, cabWindshield, truckDash, truckGauges, truckWheel, shifter, frontBumper, cabBeacon);

  // 3. LONG STEEL ROLLER-BALL FLATBED CALIBRATED EXACTLY TO HIGH LOADER DOWN HEIGHT (roller top = y 0.66u!)
  // Deck base: y = 0.58 (h = 0.11, top = 0.635) + roller strips at y = 0.648 (h = 0.028, top = 0.662 — dead-flush!)
  const bedLen = 4.38;
  const bedZ = 0.48; // spans z = -1.71 .. +2.67
  const bedBase = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.11, bedLen), darkSteelMat);
  bedBase.position.set(0, 0.58, bedZ);
  body.add(bedBase);

  // 5 Longitudinal Steel Roller-Ball Conveyor Tracks matching the High Loader spacing!
  for (let rx = -0.64; rx <= 0.65; rx += 0.32) {
    const rStrip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.028, bedLen - 0.08), rollerMat);
    rStrip.position.set(rx, 0.648, bedZ);
    body.add(rStrip);
  }
  // Safety-Yellow Side Guide Rails + Front Cab-Protector Headache Rack!
  for (const side of [-1, 1]) {
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, bedLen), yellowMat);
    railTop.position.set(side * 0.80, 0.82, bedZ);
    const railMid = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, bedLen), yellowMat);
    railMid.position.set(side * 0.80, 0.72, bedZ);
    body.add(railTop, railMid);
    for (let pz = -1.58; pz <= 2.58; pz += 1.04) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.20, 0.04), yellowMat);
      post.position.set(side * 0.80, 0.72, pz);
      body.add(post);
    }
  }
  const frontStop = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.42, 0.05), darkSteelMat);
  frontStop.position.set(0, 0.84, -1.70);
  body.add(frontStop);

  // WORKING Rear Flip-Down ULD Pallet Stop / Transfer Flap (Bay/Cargo toggle!)
  const rearStopPivot = new THREE.Group();
  rearStopPivot.position.set(0, 0.63, 2.67);
  const rearStopBar = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.18, 0.04), yellowMat);
  rearStopBar.position.set(0, 0.09, 0);
  rearStopPivot.add(rearStopBar);
  body.add(rearStopPivot);

  // Rear Bumper + Dual Red Tail/Brake Lights
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.14, 0.08), darkSteelMat);
  rearBumper.position.set(0, 0.42, 2.68);
  for (const side of [-1, 1]) {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.025), tailLightMat);
    tl.position.set(side * 0.56, 0.42, 2.73);
    body.add(tl);
  }
  body.add(rearBumper);

  // 4. Steerable Front Wheels + Heavy Tandem Dual Rear Axles (2 front + 8 rear tires!)
  const makeTruckWheel = (dual = false) => {
    const wg = new THREE.Group();
    const offsets = dual ? [-0.075, 0.075] : [0];
    for (const ox of offsets) {
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.11, 20), tireMat);
      tire.rotation.z = Math.PI / 2;
      tire.position.x = ox;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.12, 14), chromeMat);
      rim.rotation.z = Math.PI / 2;
      rim.position.x = ox;
      wg.add(tire, rim);
    }
    return wg;
  };
  const frontSteerPivots = [];
  for (const side of [-1, 1]) {
    const fp = new THREE.Group();
    fp.position.set(side * 0.46, 0.24, -2.14);
    fp.add(makeTruckWheel(false));
    body.add(fp);
    frontSteerPivots.push(fp);

    for (const rz of [1.22, 1.88]) {
      const rw = makeTruckWheel(true);
      rw.position.set(side * 0.62, 0.24, rz);
      body.add(rw);
    }
  }

  alignToGround(body);

  const controls = {
    setAilerons(val) {
      const s = THREE.MathUtils.clamp(val, -1, 1) * 0.48;
      for (const p of frontSteerPivots) p.rotation.y = s;
    },
    setFlaps() {},
    setDoors(val) {
      // Fold rear yellow pallet stop flat so ULDs roll smoothly from High Loader onto flatbed!
      rearStopPivot.rotation.x = THREE.MathUtils.clamp(val, 0, 1) * (Math.PI * 0.5);
    },
    setEntryDoors(val) {
      const e = THREE.MathUtils.clamp(val, 0, 1);
      for (const cd of cabDoorPivots) cd.pivot.rotation.y = cd.side * e * 1.18;
    }
  };

  return { group: root, gear: null, afterburners: [], props: [], swingWings: null, controls };
}

export const BLUEPRINT_AIRCRAFT_LIST = [
  {
    id: 'f22',
    category: 'military',
    name: 'F-22 Raptor',
    role: 'Air Superiority Fighter',
    specs: 'Len 62.1 ft · Span 44.5 ft · Cockpit + Ailerons/Flaps + Missile Bay',
    builder: buildF22Blueprint
  },
  {
    id: 'a10',
    category: 'military',
    name: 'A-10 Thunderbolt II',
    role: 'Close Air Support',
    specs: 'Len 53.3 ft · Span 57.5 ft · Cockpit + Flaps + Split Decelerons',
    builder: buildA10Blueprint
  },
  {
    id: 'b1b',
    category: 'military',
    name: 'B-1B Lancer',
    role: 'Supersonic Variable-Sweep Bomber',
    specs: 'Len 145.6 ft · Span 137.7 / 78.2 ft · Dual Bomb Bays + Swing Wings',
    builder: buildB1BBlueprint
  },
  {
    id: 'b2',
    category: 'military',
    name: 'B-2 Spirit',
    role: 'Stealth Flying-Wing Bomber',
    specs: 'Len 69.0 ft · Span 172.0 ft · Dual Stealth Bomb Bays + Elevons',
    builder: buildB2Blueprint
  },
  {
    id: 'c130',
    category: 'military',
    name: 'C-130 Hercules',
    role: 'Tactical Airlift Transport',
    specs: 'Len 97.8 ft · Span 132.6 ft · Full Walk-Through Cabin & Cargo Ramp',
    builder: buildC130Blueprint
  },
  {
    id: 'b747',
    category: 'commercial',
    name: 'Boeing 747-400',
    role: 'Widebody Jumbo Airliner',
    specs: 'Len 231.8 ft · Span 211.4 ft · 4-Class Double-Deck Cabin',
    builder: buildB747Blueprint
  },
  {
    id: 'b747f',
    category: 'commercial',
    name: 'Boeing 747-400F',
    role: 'Widebody Cargo Freighter',
    specs: 'Len 231.8 ft · Span 211.4 ft · Opening Nose Door + ULD Cargo Deck',
    builder: buildB747FreighterBlueprint
  },
  {
    id: 'a320',
    category: 'commercial',
    name: 'Airbus A320neo',
    role: 'Narrowbody Jetliner',
    specs: 'Len 123.3 ft · Span 117.5 ft · Sharklets + Geared Turbofans + Cargo Door',
    builder: buildA320Blueprint
  },
  {
    id: 'tug',
    category: 'gse',
    name: 'Pushback Tug',
    role: 'Towbarless Aircraft Tractor',
    specs: 'Len 29.8 ft · Width 11.7 ft · U-Cradle Clamp + Steerable Rear Wheels',
    builder: buildPushbackTugBlueprint
  },
  {
    id: 'highloader',
    category: 'gse',
    name: 'Cargo High Loader',
    role: 'Main-Deck Scissor-Lift GSE',
    specs: 'Len 33.6 ft · Width 13.8 ft · Dual X-Scissor Lifts + Elevating Cab + ULD',
    builder: buildHighLoaderBlueprint
  },
  {
    id: 'fueltruck',
    category: 'gse',
    name: 'Aviation Fuel Truck',
    role: 'Jet-A1 Airport Refueler',
    specs: 'Len 33.2 ft · Width 8.7 ft · Elliptical Tank + Pump Panel + Elevating Boom',
    builder: buildFuelTruckBlueprint
  },
  {
    id: 'smalltug',
    category: 'gse',
    name: 'Compact Pushback Tug',
    role: 'Regional / Narrowbody Tractor',
    specs: 'Len 17.0 ft · Width 7.2 ft · TUG GT-35 + Articulated Towbar + Hinged Hood',
    builder: buildSmallTugBlueprint
  },
  {
    id: 'cargotruck',
    category: 'gse',
    name: 'Cargo Flatbed Truck',
    role: 'Elongated ULD Roller Transfer Truck',
    specs: 'Len 44.7 ft · Width 13.5 ft · Roller Deck Matched to Lowered High Loader',
    builder: buildCargoFlatbedTruckBlueprint
  }
];
