import * as THREE from 'three';
import { buildMilitaryAircraftMesh } from './aircraftCatalog.js';
import { CommercialGSEManager } from './gseManager.js';
import { CommercialAITrafficManager } from './aiTraffic.js';

// Deterministic pseudo-noise for procedural archipelago islands
function hash2D(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x, z) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);

  const a = hash2D(xi, zi);
  const b = hash2D(xi + 1, zi);
  const c = hash2D(xi, zi + 1);
  const d = hash2D(xi + 1, zi + 1);

  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(a, b, u),
    THREE.MathUtils.lerp(c, d, u),
    v
  );
}

function fbm(x, z) {
  let val = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    val += valueNoise(x * freq, z * freq) * amp;
    freq *= 2.05;
    amp *= 0.48;
  }
  return val;
}

export class FlightWorld {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x8ec5e8, 0.00028);

    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.5, 11500);
    this.cameraMode = 'chase'; // 'chase' | 'cockpit'

    // Runway & Airfield geometry constants (Main hub RWY 36 + East taxiway & parking apron)
    this.runway = {
      id: 'OCULUS INTL',
      x: 0,
      zStart: 270, // South threshold (takeoff start, facing -Z / North)
      zEnd: -150,  // North threshold
      width: 44,
      elevation: 14.0
    };

    // Active map airports (Commercial has 4 airports; Military & Trick have 1 main base)
    this.airports = [this.runway];

    // 5 Designated Parking Bays on the East Apron:
    // BAY 1 & 2 share the Fighter Hangar; BAY 3 & 4 have individual Bomber Hangars; BAY 5 Cargo stays outside!
    this.parkingBays = [
      { id: 'FIGHTER HANGAR 1', x: 96, z: 6,   radius: 14, aircraftId: 'f22' },
      { id: 'FIGHTER HANGAR 2', x: 96, z: 33,  radius: 14, aircraftId: 'a10' },
      { id: 'BOMBER HANGAR A',  x: 98, z: 82,  radius: 16, aircraftId: 'b1b' },
      { id: 'BOMBER HANGAR B',  x: 98, z: 132, radius: 17, aircraftId: 'b2' },
      { id: 'CARGO RAMP',       x: 96, z: 180, radius: 16, aircraftId: 'c130' }
    ];
    // Military Rearm & Refuel Pad in front of Ordnance Warehouse (North Apron, off North Taxiway)
    this.rearmPad = { id: 'REARM / REFUEL PAD', x: 92, z: -68, radius: 19 };
    this.parkedFleetGroup = null;
    this.bayLights = [];
    this.towTug = null;
    this.towState = {
      active: false,
      mode: 'OUT', // 'OUT' (pull out of bay) | 'IN' (back into hangar/bay)
      phase: 'IDLE', // IDLE | APPROACH | TOWING | RETURN
      tugPos: new THREE.Vector3(74, 14, -34),
      tugYaw: Math.PI * 0.5,
      standbyPos: new THREE.Vector3(74, 14, -34),
      targetTaxiX: 70, // Disconnect right before the parallel taxiway edge (x = 64.2)!
      targetBay: null,
      waypoints: [],
      onComplete: null
    };

    this.currentMapMode = 'military';
    this.mapGroup = new THREE.Group();
    this.scene.add(this.mapGroup);

    this.islands = [];
    this.clouds = [];
    this.rings = [];
    this.colliders = [];
    this.aiTraffic = [];
    this.commercialGSE = null;
    this.commercialAI = null;
    this._playerGseNoseTarget = 0;
    this.warzoneTracers = [];
    this.warzoneSmoke = [];
    this.samSites = [];
    this.bombTargets = [];
    this.dropZones = [];
    this.missiles = [];
    this.playerMissiles = [];
    this.cannonRounds = [];
    this.bombs = [];
    this.supplyPallets = [];
    this.lockedStrongpost = null;
    this.airBursts = [];
    this.towerBeacon = null;
    this.rabbitStrobes = [];
    this.reilStrobes = [];
    this.papiLights = [];
    this.nightGlowMeshes = [];
    this.timeOfDay = 15.5;
    this.cycleSpeed = 0.14;
    this.flares = [];
    this.flareSmoke = [];
    this.explosionParticles = [];
    this.explosionActive = false;
    this.explosionPos = new THREE.Vector3();
    this.explosionTime = 0;
    this.activeRingIndex = 0;
    this.radarDish = null;
    this.gearDeployAnim = 1.0;

    // Wingtip contrail history
    this.trailPointsLeft = [];
    this.trailPointsRight = [];
    this.maxTrailLength = 52;

    this._buildLighting();
    this._buildSky();
    this._buildOcean();
    this._buildAircraft();
    this._buildContrails();
    this.setMapForMode('military');

    // Smooth chase camera state
    this._camPos = new THREE.Vector3(0, 138, 165);
    this._camLook = new THREE.Vector3(0, 130, 100);
  }

  _buildLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xcceeff, 0x264a68, 1.15);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5dc, 2.5);
    this.sunLight.position.set(900, 1100, -1400);
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.85);
    this.rimLight.position.set(-700, 350, 800);
    this.scene.add(this.rimLight);

    // 600-star night sky dome (fades in smoothly at sunset/night)
    const starCount = 650;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 0.92 + 0.06); // upper hemisphere
      const rad = 4600;
      starPos[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = rad * Math.cos(phi);
      starPos[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xf8fafc,
      size: 16,
      transparent: true,
      opacity: 0.0,
      fog: false
    });
    this.starField = new THREE.Points(starGeo, this.starMat);
    this.scene.add(this.starField);

    // Procedural sky/ocean environment map so metallic fuselages, chrome lips & glass canopies reflect realistically!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(
      new THREE.SphereGeometry(50, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vDir;
          void main() {
            float y = vDir.y;
            vec3 sky = mix(vec3(0.75, 0.88, 0.98), vec3(0.08, 0.32, 0.65), clamp(y, 0.0, 1.0));
            vec3 sea = mix(vec3(0.55, 0.72, 0.85), vec3(0.05, 0.22, 0.38), clamp(-y * 2.0, 0.0, 1.0));
            vec3 col = y >= 0.0 ? sky : sea;
            float sun = max(dot(vDir, normalize(vec3(0.5, 0.6, -0.7))), 0.0);
            col += vec3(1.0, 0.96, 0.85) * pow(sun, 32.0) * 1.4;
            gl_FragColor = vec4(col, 1.0);
          }
        `
      })
    );
    envScene.add(envSky);
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();
  }

  _buildSky() {
    const skyGeo = new THREE.SphereGeometry(5200, 32, 20);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x0b4b8a) },
        midColor: { value: new THREE.Color(0x4ea3dc) },
        horizonColor: { value: new THREE.Color(0xdbeeff) },
        sunDir: { value: new THREE.Vector3(900, 1100, -1400).normalize() }
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.25, h));
          col = mix(col, topColor, smoothstep(0.22, 0.85, h));
          float sunAmt = max(dot(dir, sunDir), 0.0);
          col += vec3(1.0, 0.92, 0.72) * pow(sunAmt, 24.0) * 0.45;
          col += vec3(1.0, 0.98, 0.9) * pow(sunAmt, 240.0) * 1.1;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.scene.add(new THREE.Mesh(skyGeo, this.skyMat));
  }

  _clearMap() {
    while (this.mapGroup.children.length > 0) {
      const child = this.mapGroup.children[0];
      this.mapGroup.remove(child);
    }
    this.clouds = [];
    this.rings = [];
    this.colliders = [];
    this.aiTraffic = [];
    this.commercialGSE = null;
    this.commercialAI = null;
    this._playerGseNoseTarget = 0;
    this.warzoneTracers = [];
    this.warzoneSmoke = [];
    this.samSites = [];
    this.bombTargets = [];
    this.dropZones = [];
    this.missiles = [];
    this.playerMissiles = [];
    this.cannonRounds = [];
    this.bombs = [];
    this.supplyPallets = [];
    this.lockedStrongpost = null;
    this.airBursts = [];
    this.radarDish = null;
    this.towerBeacon = null;
    this.rabbitStrobes = [];
    this.reilStrobes = [];
    this.papiLights = [];
    this.nightGlowMeshes = [];
    this.towTug = null;
    this.towState.active = false;
    this.towState.phase = 'IDLE';
    this.activeRingIndex = 0;
  }

  setMapForMode(mode) {
    this.currentMapMode = mode;
    this._clearMap();

    if (mode === 'military') {
      // RED SANDS WARZONE: flat landmass, northern bay + naval yard, fortified SAM strongposts!
      this.skyMat.uniforms.topColor.value.setHex(0x162033);
      this.skyMat.uniforms.midColor.value.setHex(0x475569);
      this.skyMat.uniforms.horizonColor.value.setHex(0xc27849);
      this.scene.fog.color.setHex(0x8c5a3c);
      this.ocean.material.color.setHex(0x132c3d);

      this.runway.id = 'OCULUS AFB';
      this.airports = [this.runway];
      this.parkingBays = [
        { id: 'FIGHTER HANGAR 1', x: 96, z: 6,   radius: 14, aircraftId: 'f22' },
        { id: 'FIGHTER HANGAR 2', x: 96, z: 33,  radius: 14, aircraftId: 'a10' },
        { id: 'BOMBER HANGAR A',  x: 98, z: 82,  radius: 16, aircraftId: 'b1b' },
        { id: 'BOMBER HANGAR B',  x: 98, z: 132, radius: 17, aircraftId: 'b2' },
        { id: 'CARGO RAMP',       x: 96, z: 180, radius: 16, aircraftId: 'c130' }
      ];
      this.islands = []; // Flat military landmass instead of scattered islands!

      this._buildMilitaryMainlandAndBay();
      this._buildRunway();
      this._buildWarzoneElements();
      this.syncMilitaryParkedFleet('f22');
      this._buildClouds(0x94a3b8);

    } else if (mode === 'commercial') {
      // REGIONAL AIRLINE NETWORK: bright blue sky, 4 landable airports + live AI airliner traffic!
      this.skyMat.uniforms.topColor.value.setHex(0x0b4b8a);
      this.skyMat.uniforms.midColor.value.setHex(0x4ea3dc);
      this.skyMat.uniforms.horizonColor.value.setHex(0xdbeeff);
      this.scene.fog.color.setHex(0x8ec5e8);
      this.ocean.material.color.setHex(0x0a4d78);

      this.runway.id = 'OCULUS INTL';
      this.parkingBays = [
        { id: 'GATE A1', x: 96, z: 22,  radius: 16, aircraftId: 'b747', airportId: 'OCULUS INTL' },
        { id: 'GATE A2', x: 96, z: 72,  radius: 16, aircraftId: 'a320', airportId: 'OCULUS INTL' },
        { id: 'GATE A3', x: 96, z: 122, radius: 16, aircraftId: 'cessna172', airportId: 'OCULUS INTL' },
        { id: 'GATE A4', x: 96, z: 172, radius: 16, airportId: 'OCULUS INTL' },
        { id: 'CARGO 1', x: 96, z: 282, radius: 17, aircraftId: 'b747f', isCargo: true, airportId: 'OCULUS INTL' },
        { id: 'CARGO 2', x: 96, z: 324, radius: 17, isCargo: true, airportId: 'OCULUS INTL' }
      ];
      this.airports = [
        this.runway,
        { id: 'NORTH BAY INTL', x: 520, zStart: -960, zEnd: -1360, width: 44, elevation: 14.0 },
        { id: 'WESTCOAST AIRFIELD', x: -960, zStart: -260, zEnd: -660, width: 42, elevation: 14.0 },
        { id: 'SOUTH HARBOR INTL', x: 740, zStart: 1060, zEnd: 660, width: 44, elevation: 14.0 }
      ];

      // Scenic islands positioned cleanly clear of all 4 airport approaches
      this.islands = [
        { x: -260, z: -980, radius: 290, height: 185 },
        { x: 1120, z: -520, radius: 320, height: 210 },
        { x: -580, z: 460, radius: 310, height: 175 },
        { x: 120, z: 1250, radius: 340, height: 220 },
        { x: -1380, z: -1150, radius: 360, height: 235 },
        { x: 1320, z: 320, radius: 310, height: 195 }
      ];

      this._buildArchipelago('tropical');
      this._buildRunway(); // Main Oculus Intl hub with Glass Terminal, GSE Yard & Cargo Terminal!
      for (let i = 1; i < this.airports.length; i++) {
        this._buildRegionalAirport(this.airports[i]);
      }
      this.commercialGSE = new CommercialGSEManager(this.mapGroup, this.runway.elevation);
      this.commercialAI = new CommercialAITrafficManager(this.mapGroup, this.airports, this.parkingBays, this.commercialGSE);
      this.syncCommercialParkedFleet('b747');
      this._buildClouds(0xffffff);

    } else {
      // TRICK MODE: vibrant sunny stunt archipelago + 14 glowing sky rings!
      this.skyMat.uniforms.topColor.value.setHex(0x0b4b8a);
      this.skyMat.uniforms.midColor.value.setHex(0x38bdf8);
      this.skyMat.uniforms.horizonColor.value.setHex(0xfde68a);
      this.scene.fog.color.setHex(0x9bd0ec);
      this.ocean.material.color.setHex(0x0b638f);

      this.runway.id = 'STUNT FIELD';
      this.airports = [this.runway];
      this.islands = [
        { x: 0, z: -560, radius: 290, height: 150 },
        { x: 520, z: -820, radius: 340, height: 210 },
        { x: -560, z: -640, radius: 310, height: 185 },
        { x: 180, z: -1350, radius: 380, height: 245 },
        { x: -680, z: -1450, radius: 320, height: 195 },
        { x: 860, z: -260, radius: 260, height: 130 },
        { x: -860, z: 180, radius: 300, height: 170 },
        { x: 240, z: 680, radius: 280, height: 145 },
        { x: -340, z: 960, radius: 360, height: 220 },
        { x: 880, z: 840, radius: 330, height: 190 },
        { x: -1250, z: -420, radius: 350, height: 230 },
        { x: 1280, z: -980, radius: 390, height: 255 }
      ];

      this._buildArchipelago('tropical');
      this._buildRunway();
      this._buildSkyRings();
      this._buildClouds(0xffffff);
    }
  }

  _buildOcean() {
    const geo = new THREE.PlaneGeometry(11000, 11000, 48, 48);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.MeshStandardMaterial({
      color: 0x0a4d78,
      roughness: 0.22,
      metalness: 0.35,
      flatShading: true
    });
    this.ocean = new THREE.Mesh(geo, mat);
    this.ocean.position.y = 0;
    this.scene.add(this.ocean);
  }

  getRunwayAt(x, z, margin = 0) {
    for (const r of this.airports) {
      const halfW = r.width * 0.5 + margin;
      const minZ = Math.min(r.zStart, r.zEnd) - margin;
      const maxZ = Math.max(r.zStart, r.zEnd) + margin;
      if (Math.abs(x - r.x) <= halfW && z >= minZ && z <= maxZ) {
        return r;
      }
    }
    return null;
  }

  isOnRunway(x, z, margin = 0) {
    return this.getRunwayAt(x, z, margin) !== null;
  }

  isOnAirfieldSurface(x, z) {
    // True anywhere on any airport runway, regional passenger/cargo aprons, or main hub east taxiways + GSE/passenger/cargo aprons
    if (this.isOnRunway(x, z, 8)) return true;
    if (x >= -28 && x <= 136 && z >= -160 && z <= 362) return true;
    for (let i = 1; i < this.airports.length; i++) {
      const r = this.airports[i];
      const cz = (r.zStart + r.zEnd) * 0.5;
      if (x >= r.x + 12 && x <= r.x + 92 && z >= cz - 140 && z <= cz + 145) return true;
    }
    return false;
  }

  getAirportMarkers() {
    return this.airports.map((r) => ({
      id: r.id || 'RWY 36',
      pos: new THREE.Vector3(r.x, r.elevation + 2, (r.zStart + r.zEnd) * 0.5)
    }));
  }

  getParkingBayAt(x, z) {
    for (const bay of this.parkingBays) {
      // Only open bays (without another parked aircraft occupying them) can be parked in
      if (this.currentMapMode === 'military' && bay.occupiedBy) continue;
      const d = Math.hypot(x - bay.x, z - bay.z);
      if (d <= bay.radius) return bay;
    }
    return null;
  }

  getNearestParkingPosition(x, z) {
    let best = null;
    let bestDist = Infinity;
    for (const bay of this.parkingBays) {
      if (this.currentMapMode === 'military' && bay.occupiedBy) continue;
      const d = Math.hypot(x - bay.x, z - bay.z);
      if (d < bestDist) {
        bestDist = d;
        best = bay;
      }
    }
    if (!best) best = this.parkingBays[0];
    return new THREE.Vector3(best.x, this.runway.elevation + 2, best.z);
  }

  // Rebuilds the parked 3D military fleet in their designated bays (excluding the aircraft the player is currently flying)
  syncMilitaryParkedFleet(activeId, parkedBayId = null) {
    if (this.parkedFleetGroup) {
      this.mapGroup.remove(this.parkedFleetGroup);
      this.parkedFleetGroup = null;
    }
    if (this.currentMapMode !== 'military') return;

    this.parkedFleetGroup = new THREE.Group();
    const militaryIds = ['f22', 'a10', 'b1b', 'b2', 'c130'];

    // Ensure each bay tracks which aircraft is parked there
    this.parkingBays.forEach((bay, idx) => {
      const assigned = militaryIds[idx];
      bay.occupiedBy = assigned === activeId ? null : assigned;
      if (parkedBayId && bay.id === parkedBayId) {
        bay.occupiedBy = null;
      }
    });

    for (const bay of this.parkingBays) {
      // Update bay marshalling light color (green = open spot for player, amber = occupied by parked jet)
      const lightInfo = this.bayLights.find((l) => l.bayId === bay.id);
      if (lightInfo) {
        lightInfo.mat.color.setHex(bay.occupiedBy ? 0xfbbf24 : 0x34d399);
      }

      if (bay.occupiedBy) {
        const built = buildMilitaryAircraftMesh(bay.occupiedBy);
        const jet = built.root;
        // Turn off afterburner flames while parked!
        for (const f of built.flames) f.visible = false;
        jet.position.set(bay.x, this.runway.elevation + 1.8, bay.z);
        jet.rotation.y = Math.PI * 0.5; // Facing West toward taxiway!
        this.parkedFleetGroup.add(jet);
      }
    }

    this.mapGroup.add(this.parkedFleetGroup);
  }

  // Commercial Mode: Parks static display airliners only in unoccupied player gates (leaving live AI gates A4 & CARGO 2 clear!)
  syncCommercialParkedFleet(activeId = 'b747') {
    if (this.parkedFleetGroup) {
      this.mapGroup.remove(this.parkedFleetGroup);
      this.parkedFleetGroup = null;
    }
    if (this.currentMapMode !== 'commercial') return;

    this.parkedFleetGroup = new THREE.Group();
    const playerSlots = [
      { id: 'b747',      x: 96, z: 22 },
      { id: 'a320',      x: 96, z: 72 },
      { id: 'cessna172', x: 96, z: 122 },
      { id: 'b747f',     x: 96, z: 282 }
    ];
    for (const gp of playerSlots) {
      if (gp.id === activeId) continue;
      const built = buildMilitaryAircraftMesh(gp.id);
      const jet = built.root;
      for (const f of built.flames || []) f.visible = false;
      jet.position.set(gp.x, this.runway.elevation + (gp.id === 'cessna172' ? 1.48 : 2.15), gp.z);
      jet.rotation.y = Math.PI * 0.5; // Facing West toward taxiway
      this.parkedFleetGroup.add(jet);
    }
    this.mapGroup.add(this.parkedFleetGroup);
  }

  // Commercial GSE Player Dispatch Wrappers (Pushback Tug / Compact Tug, Fuel Truck, High Loader + Cargo Trucks)
  requestCommercialPushback(physics, aircraftId, onStatus, onComplete) {
    if (this.currentMapMode !== 'commercial' || !this.commercialGSE) return false;
    return this.commercialGSE.requestPushback({
      aircraftId,
      getPos: () => physics.position,
      getYaw: () => physics.yaw,
      targetTaxiX: 56,
      targetHeading: 0, // Aligned North (-Z) on parallel taxiway ready to taxi to RWY 36!
      setTransform: (x, z, yaw) => {
        physics.position.x = x;
        physics.position.z = z;
        physics.yaw = yaw;
        physics.speed = 0;
        physics.throttle = 0;
      },
      onStatus,
      onComplete
    });
  }

  requestCommercialRefuel(physics, aircraftId, onStatus, onComplete) {
    if (this.currentMapMode !== 'commercial' || !this.commercialGSE) return false;
    return this.commercialGSE.requestRefuel({
      aircraftId,
      getPos: () => physics.position,
      getYaw: () => physics.yaw,
      addFuel: (amt) => {
        physics.fuel = Math.min(100, (physics.fuel ?? 100) + amt);
      },
      getFuel: () => physics.fuel ?? 100,
      onStatus,
      onComplete
    });
  }

  requestCommercialCargoUnload(physics, loadUnits, onStatus, onComplete) {
    if (this.currentMapMode !== 'commercial' || !this.commercialGSE) return false;
    return this.commercialGSE.requestCargoUnload({
      getPos: () => physics.position,
      getYaw: () => physics.yaw,
      loadUnits: loadUnits || 2,
      setNoseDoor: (v) => { this._playerGseNoseTarget = v; },
      onStatus,
      onComplete: (ulds) => {
        this._playerGseNoseTarget = 0;
        onComplete?.(ulds);
      }
    });
  }

  getCommercialTrafficAdvisory(airportId, playerPos) {
    if (this.currentMapMode !== 'commercial' || !this.commercialAI) return null;
    return this.commercialAI.getTrafficAdvisory(airportId, playerPos);
  }

  isOnRearmPad(x, z) {
    if (this.currentMapMode !== 'military') return false;
    return Math.hypot(x - this.rearmPad.x, z - this.rearmPad.z) <= this.rearmPad.radius;
  }

  getRearmPadPosition() {
    if (this.currentMapMode !== 'military') return null;
    return new THREE.Vector3(this.rearmPad.x, this.runway.elevation + 2, this.rearmPad.z);
  }

  getBayForAircraft(aircraftId) {
    return this.parkingBays.find((b) => b.aircraftId === aircraftId) || this.parkingBays[0];
  }

  getRunwayCenterPosition() {
    const r = this.runway;
    return new THREE.Vector3(r.x, r.elevation + 2, (r.zStart + r.zEnd) * 0.5);
  }

  _smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  // Deterministic Afghanistan-style arid desert & Hindu Kush mountain heightfield for Military mode
  _getMilitaryTerrainHeight(x, z) {
    const elev = this.runway.elevation;
    if (z < -1050 || Math.abs(x) > 7800 || z > 8200) return 0;

    // 1. Ridged multifractal desert mountains (tall rugged Hindu Kush ridges + deep canyons)
    const n1 = fbm(x * 0.00045 + 4.2, z * 0.00045 - 2.7);
    const ridge1 = 1 - Math.abs(n1 * 2 - 1);
    const n2 = fbm(x * 0.00125 - 7.1, z * 0.00125 + 5.3);
    const ridge2 = 1 - Math.abs(n2 * 2 - 1);
    const dunes = fbm(x * 0.0028 + 1.5, z * 0.0028 + 9.1);

    // Tall outer mountain chains surrounding a dusty valley around OCULUS AFB
    const distFromBase = Math.hypot(x * 0.85, (z - 250) * 0.85);
    const basinFactor = this._smoothstep(480, 2600, distFromBase);
    let h = Math.pow(ridge1, 1.95) * 340 * (0.3 + 0.7 * basinFactor)
      + Math.pow(ridge2, 1.75) * 95 * (0.28 + 0.72 * basinFactor)
      + dunes * 26;

    // Carve gentle dry river valleys (wadis) meandering across the desert
    const wadiWave = Math.abs(Math.sin(x * 0.00095 + Math.cos(z * 0.0007) * 1.4));
    if (wadiWave < 0.16) {
      h *= 0.32 + (wadiWave / 0.16) * 0.68;
    }

    // 2. Smoothly flatten protected operational zones:
    //    a) OCULUS AFB compound, hangars & RWY 36/18 + approach corridors
    const afbDx = Math.max(0, Math.abs(x - 30) - 290);
    const afbDz = Math.max(0, Math.abs(z) - 520);
    let mask = this._smoothstep(0, 280, Math.hypot(afbDx, afbDz));

    //    b) Runway 36 / 18 north-south approach corridor
    const rwyDx = Math.max(0, Math.abs(x) - 115);
    const rwyDz = z < -1050 ? 0 : Math.max(0, Math.max(-1050 - z, z - 850));
    mask = Math.min(mask, this._smoothstep(0, 220, Math.hypot(rwyDx, rwyDz)));

    //    c) Northern Naval Yard Quay & coastal seawall strip
    const quayDx = Math.max(0, Math.abs(x - 40) - 430);
    const quayDz = Math.max(0, Math.abs(z + 960) - 120);
    mask = Math.min(mask, this._smoothstep(0, 220, Math.hypot(quayDx, quayDz)));

    //    d) Taper cleanly down to the seawall at z = -1050
    const coastMask = this._smoothstep(-1050, -760, z);
    mask = Math.min(mask, coastMask);

    //    e) Flatten tactical plateaus around far-flung Strongholds, Bomb Depots & Drop Zones
    const tacticalPads = [
      [-3600, 650], [3950, 420], [-3200, 4350], [2150, -960], [-6100, 3250], [5950, 4950],
      [-5450, 1650], [5350, 2450], [-650, 6850],
      [-4150, 2450], [4450, 3150], [1150, 6450]
    ];
    for (let i = 0; i < tacticalPads.length; i++) {
      const dPad = Math.hypot(x - tacticalPads[i][0], z - tacticalPads[i][1]);
      if (dPad < 290) {
        mask = Math.min(mask, this._smoothstep(95, 290, dPad));
      }
    }

    return elev + h * mask;
  }

  getTerrainHeight(x, z) {
    // Military mode: Afghanistan-style arid desert & mountain terrain south of the Northern Bay (z >= -1050)
    if (this.currentMapMode === 'military') {
      return this._getMilitaryTerrainHeight(x, z);
    }

    // Flat airfield island plateau (covers main hub runway + east taxiways + parking apron)
    const r0 = this.runway;
    if (x >= -46 && x <= 146 && z >= r0.zEnd - 34 && z <= r0.zStart + 34) {
      return r0.elevation;
    }
    // Regional airport plateaus (Commercial mode)
    for (let i = 1; i < this.airports.length; i++) {
      const r = this.airports[i];
      if (Math.abs(x - r.x) <= 58 && z >= r.zEnd - 30 && z <= r.zStart + 30) {
        return r.elevation;
      }
    }
    let maxH = 0;
    for (const isl of this.islands) {
      const dx = x - isl.x;
      const dz = z - isl.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < isl.radius) {
        const falloff = Math.cos((dist / isl.radius) * Math.PI * 0.5);
        const n = fbm(x * 0.0085 + 3.1, z * 0.0085 - 1.7);
        const h = Math.pow(falloff, 1.45) * isl.height * (0.55 + n * 0.85);
        if (h > maxH) maxH = h;
      }
    }
    return maxH;
  }

  _buildArchipelago(theme = 'tropical') {
    const isWar = theme === 'warzone';
    const colorSand = new THREE.Color(isWar ? 0xb8926a : 0xe6d3a3);
    const colorGrass = new THREE.Color(isWar ? 0x8f6b47 : 0x2d7a4f);
    const colorForest = new THREE.Color(isWar ? 0x6b4f3a : 0x1f5c3e);
    const colorRock = new THREE.Color(isWar ? 0x475569 : 0x64748b);
    const colorSnow = new THREE.Color(isWar ? 0x334155 : 0xf1f5f9);

    for (const isl of this.islands) {
      const segs = 28;
      const geo = new THREE.PlaneGeometry(isl.radius * 2.1, isl.radius * 2.1, segs, segs);
      geo.rotateX(-Math.PI / 2);

      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const tmpCol = new THREE.Color();

      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i) + isl.x;
        const vz = pos.getZ(i) + isl.z;
        const dx = vx - isl.x;
        const dz = vz - isl.z;
        const dist = Math.sqrt(dx * dx + dz * dz);

        let h = -4;
        if (dist < isl.radius) {
          const falloff = Math.cos((dist / isl.radius) * Math.PI * 0.5);
          const n = fbm(vx * 0.0085 + 3.1, vz * 0.0085 - 1.7);
          h = Math.pow(falloff, 1.45) * isl.height * (0.55 + n * 0.85) - 3;
        }
        pos.setY(i, h);

        if (h < 7) tmpCol.copy(colorSand);
        else if (h < 48) tmpCol.copy(colorGrass);
        else if (h < 105) tmpCol.copy(colorForest);
        else if (h < 165) tmpCol.copy(colorRock);
        else tmpCol.copy(colorSnow);

        colors[i * 3] = tmpCol.r;
        colors[i * 3 + 1] = tmpCol.g;
        colors[i * 3 + 2] = tmpCol.b;
      }

      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();

      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.05,
        flatShading: true
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(isl.x, 0, isl.z);
      this.mapGroup.add(mesh);
    }
  }

  _getLightGlowTexture() {
    if (this._glowTex) return this._glowTex;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.28, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.65, 'rgba(255,255,255,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this._glowTex = new THREE.CanvasTexture(c);
    return this._glowTex;
  }

  _addGlowingBulb(parent, x, y, z, colorHex, spriteScale = 2.0, flush = false, stakeBaseY = null) {
    // Grounded short dark-steel lamp pedestal stake (or flush asphalt housing) — never floating!
    if (!this._fixtureMetalMat) {
      this._fixtureMetalMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.65 });
    }
    if (flush) {
      const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.08, 8), this._fixtureMetalMat);
      housing.position.set(x, y - 0.03, z);
      parent.add(housing);
    } else if (stakeBaseY !== null) {
      const h = Math.max(0.15, y - stakeBaseY);
      const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, h, 6), this._fixtureMetalMat);
      stake.position.set(x, stakeBaseY + h * 0.5, z);
      parent.add(stake);
    }

    const bulbRadius = flush ? 0.12 : 0.16;
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(bulbRadius, 8, 6),
      new THREE.MeshBasicMaterial({ color: colorHex })
    );
    bulb.position.set(x, y, z);
    parent.add(bulb);

    const spriteMat = new THREE.SpriteMaterial({
      map: this._getLightGlowTexture(),
      color: colorHex,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const halo = new THREE.Sprite(spriteMat);
    halo.position.set(x, y + 0.05, z);
    halo.scale.set(spriteScale, spriteScale, 1);
    parent.add(halo);
    this.nightGlowMeshes.push({ halo, baseScale: spriteScale });
    return { bulb, halo, mat: spriteMat };
  }

  cycleTimePreset() {
    // Jump cleanly between Day (12:00) -> Golden Sunset (18:15) -> Night (22:30)
    if (this.timeOfDay >= 8 && this.timeOfDay < 16.5) {
      this.timeOfDay = 18.2;
      return 'SUNSET';
    }
    if (this.timeOfDay >= 16.5 && this.timeOfDay < 20.5) {
      this.timeOfDay = 22.5;
      return 'NIGHT';
    }
    this.timeOfDay = 12.0;
    return 'DAY';
  }

  getTimeLabel() {
    const h = Math.floor(this.timeOfDay) % 24;
    const m = Math.floor((this.timeOfDay - Math.floor(this.timeOfDay)) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  _updateDayNightCycle(dt, physics, timeSec) {
    this.timeOfDay = (this.timeOfDay + this.cycleSpeed * dt) % 24;

    // Sun angle: 6:00 = sunrise (0), 12:00 = zenith (PI/2), 18:00 = sunset (PI), 24:00 = midnight (-PI/2)
    const sunAngle = ((this.timeOfDay - 6) / 24) * Math.PI * 2;
    const elev = Math.sin(sunAngle); // -1 (midnight) .. +1 (noon)
    const horiz = Math.cos(sunAngle);

    const sunDir = new THREE.Vector3(horiz * 0.65, elev, -0.75).normalize();
    this.skyMat.uniforms.sunDir.value.copy(sunDir);
    this.sunLight.position.copy(sunDir).multiplyScalar(1800);

    // Day factor (0 = full night, 1 = full day) & sunset glow factor
    const dayAmt = THREE.MathUtils.clamp((elev + 0.12) / 0.45, 0, 1);
    const sunsetAmt = Math.max(0, 1 - Math.abs(elev - 0.04) / 0.24);
    const nightAmt = 1 - dayAmt;

    // Sky palette blending (respects Military warzone dusk tint during day, deep starry night at night!)
    const isWar = this.currentMapMode === 'military';
    const dayTop = new THREE.Color(isWar ? 0x1e2d44 : 0x0b4b8a);
    const dayMid = new THREE.Color(isWar ? 0x526278 : 0x4ea3dc);
    const dayHor = new THREE.Color(isWar ? 0xc27849 : 0xdbeeff);

    const sunsetTop = new THREE.Color(0x161c38);
    const sunsetMid = new THREE.Color(0x7c3a58);
    const sunsetHor = new THREE.Color(0xf97316);

    const nightTop = new THREE.Color(0x020617);
    const nightMid = new THREE.Color(0x091529);
    const nightHor = new THREE.Color(0x132642);

    const topC = nightTop.clone().lerp(dayTop, dayAmt).lerp(sunsetTop, sunsetAmt * 0.7);
    const midC = nightMid.clone().lerp(dayMid, dayAmt).lerp(sunsetMid, sunsetAmt * 0.75);
    const horC = nightHor.clone().lerp(dayHor, dayAmt).lerp(sunsetHor, sunsetAmt * 0.85);

    this.skyMat.uniforms.topColor.value.copy(topC);
    this.skyMat.uniforms.midColor.value.copy(midC);
    this.skyMat.uniforms.horizonColor.value.copy(horC);
    this.scene.fog.color.copy(horC);

    // Ocean color darkens realistically at night
    const dayOcean = new THREE.Color(isWar ? 0x132c3d : 0x0a4d78);
    const nightOcean = new THREE.Color(0x030b17);
    this.ocean.material.color.copy(nightOcean).lerp(dayOcean, dayAmt);

    // Dynamic lighting intensities (moonlight floor so runway/terrain stays readable at night!)
    this.sunLight.intensity = 0.35 + dayAmt * 2.25;
    this.sunLight.color.setHex(0x93c5fd).lerp(new THREE.Color(0xfff5dc), dayAmt).lerp(new THREE.Color(0xfb923c), sunsetAmt * 0.7);
    this.hemiLight.intensity = 0.32 + dayAmt * 0.85;
    this.rimLight.intensity = 0.35 + dayAmt * 0.5;

    // Fade stars in smoothly at night
    if (this.starMat) {
      this.starMat.opacity = THREE.MathUtils.clamp((nightAmt - 0.25) / 0.55, 0, 0.92);
    }

    // Boost runway light glow halos subtly at dusk & night without becoming oversized!
    const haloBoost = 0.65 + nightAmt * 0.75;
    for (const g of this.nightGlowMeshes) {
      g.halo.scale.set(g.baseScale * haloBoost, g.baseScale * haloBoost, 1);
      g.halo.material.opacity = 0.35 + nightAmt * 0.55;
    }

    // Animate ALSF-2 "Rabbit" sequenced approach strobes rippling toward Runway 36 threshold!
    if (this.rabbitStrobes.length > 0) {
      const activeIdx = Math.floor(timeSec * 14) % this.rabbitStrobes.length;
      this.rabbitStrobes.forEach((st, idx) => {
        const lit = idx === activeIdx;
        st.halo.scale.setScalar(lit ? 5.2 * haloBoost : 1.0);
        st.halo.material.opacity = lit ? 0.95 : 0.12;
      });
    }

    // Animate REIL synchronized white threshold corner strobes
    if (this.reilStrobes.length > 0) {
      const flash = (timeSec % 0.65) < 0.11;
      for (const st of this.reilStrobes) {
        st.halo.scale.setScalar(flash ? 5.5 * haloBoost : 1.0);
        st.halo.material.opacity = flash ? 0.95 : 0.1;
      }
    }

    // Rotating green/white Airport Control Tower Beacon
    if (this.towerBeacon) {
      this.towerBeacon.rotation.y += dt * 2.8;
    }

    // Dynamic 4-Light PAPI Glide Slope Indicator (2 White + 2 Red = Perfect 3° approach!)
    if (this.papiLights.length === 4 && physics) {
      const tdPos = new THREE.Vector3(this.runway.x, this.runway.elevation, this.runway.zStart - 28);
      const horizDist = Math.max(15, Math.hypot(physics.position.x - tdPos.x, physics.position.z - tdPos.z));
      const altAboveTd = Math.max(0, physics.position.y - tdPos.y);
      const glideDeg = THREE.MathUtils.radToDeg(Math.atan2(altAboveTd, horizDist));
      // Thresholds: <2.5° = 4 Red, 2.5-2.8° = 1W 3R, 2.8-3.4° = 2W 2R (ideal!), 3.4-4.0° = 3W 1R, >4.0° = 4 White
      const thresholds = [2.5, 2.9, 3.5, 4.2];
      this.papiLights.forEach((p, idx) => {
        const isWhite = glideDeg >= thresholds[idx];
        const hex = isWhite ? 0xfefce8 : 0xef4444;
        p.bulb.material.color.setHex(hex);
        p.halo.material.color.setHex(hex);
      });
    }
  }

  _getRunwayTexture() {
    if (this._runwayTex) return this._runwayTex;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 2048;
    const ctx = c.getContext('2d');

    // Weathered dark asphalt base with subtle aggregate grain
    ctx.fillStyle = '#1b2432';
    ctx.fillRect(0, 0, 512, 2048);
    for (let i = 0; i < 4500; i++) {
      const shade = 22 + Math.floor(Math.random() * 24);
      ctx.fillStyle = `rgba(${shade},${shade + 6},${shade + 14},0.35)`;
      ctx.fillRect(Math.random() * 512, Math.random() * 2048, 3, 5);
    }

    // Realistic rubber tire skid marks in both touchdown zones!
    const drawSkids = (yStart, yEnd) => {
      for (let i = 0; i < 24; i++) {
        const x = 185 + Math.random() * 142;
        const y = yStart + Math.random() * (yEnd - yStart);
        const h = 45 + Math.random() * 110;
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, 'rgba(5, 8, 14, 0)');
        grad.addColorStop(0.35, 'rgba(5, 8, 14, 0.55)');
        grad.addColorStop(1, 'rgba(5, 8, 14, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, 4 + Math.random() * 6, h);
      }
    };
    drawSkids(1420, 1820); // Runway 36 South TDZ (primary landing zone)
    drawSkids(220, 560);   // Runway 18 North TDZ

    ctx.fillStyle = '#f1f5f9';

    // Continuous white side edge stripes
    ctx.fillRect(24, 16, 10, 2016);
    ctx.fillRect(478, 16, 10, 2016);

    // Threshold piano keys (8 bars at both ends)
    for (const ty of [34, 1916]) {
      for (const kx of [62, 96, 130, 164, 326, 360, 394, 428]) {
        ctx.fillRect(kx, ty, 20, 96);
      }
    }

    // Authentic Runway Designation Numbers: "36" at South end (bottom), "18" at North end (top, inverted)
    ctx.font = '900 104px Consolas, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('36', 256, 1820);

    ctx.save();
    ctx.translate(256, 228);
    ctx.rotate(Math.PI);
    ctx.fillText('18', 0, 0);
    ctx.restore();

    // Bold Aiming Point Markers (paired wide white rectangles)
    for (const ay of [460, 1500]) {
      ctx.fillRect(108, ay, 48, 118);
      ctx.fillRect(356, ay, 48, 118);
    }

    // Touchdown Zone (TDZ) distance bars
    for (const y of [340, 640, 1360, 1680]) {
      for (const bx of [112, 132, 368, 388]) {
        ctx.fillRect(bx, y, 12, 54);
      }
    }

    // Dashed centerline down middle of runway
    for (let y = 310; y <= 1710; y += 92) {
      ctx.fillRect(249, y, 14, 52);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this._runwayTex = tex;
    return tex;
  }

  _getCorrugatedTexture(baseHex = '#334155', ribHex = 'rgba(15,23,42,0.28)') {
    const key = `corr_${baseHex}`;
    if (!this._corrCache) this._corrCache = new Map();
    if (this._corrCache.has(key)) return this._corrCache.get(key);

    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    // Vertical corrugated metal ribs + horizontal structural seam
    ctx.fillStyle = ribHex;
    for (let x = 0; x < 256; x += 12) {
      ctx.fillRect(x, 0, 4, 256);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let x = 4; x < 256; x += 12) {
      ctx.fillRect(x, 0, 2, 256);
    }
    ctx.fillStyle = 'rgba(15,23,42,0.35)';
    ctx.fillRect(0, 124, 256, 5);

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    this._corrCache.set(key, tex);
    return tex;
  }

  _buildRunway() {
    const r = this.runway;
    const len = Math.abs(r.zStart - r.zEnd);
    const centerZ = (r.zStart + r.zEnd) * 0.5;
    const group = new THREE.Group();

    // Expanded island foundation / seawall deck (covers runway + east taxiway, GSE parking & cargo apron)
    const isComm = this.currentMapMode === 'commercial';
    const deckWidth = isComm ? 210 : 192;
    const deckCenterX = isComm ? 58 : 50;
    const deckLen = isComm ? (len + 152) : (len + 72);
    const deckCenterZ = isComm ? (centerZ + 38) : centerZ;
    const baseGeo = new THREE.BoxGeometry(deckWidth, r.elevation + 6, deckLen);
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x3f6e52,
      roughness: 0.9,
      metalness: 0.05
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.set(deckCenterX, (r.elevation - 6) * 0.5, deckCenterZ);
    group.add(baseMesh);

    // Concrete seawall rim
    const rimGeo = new THREE.BoxGeometry(deckWidth + 6, 4, deckLen + 6);
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.8 });
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.position.set(deckCenterX, 2, deckCenterZ);
    group.add(rimMesh);

    // Realistic ICAO/FAA Textured Asphalt Runway Surface (with numbers 36/18, TDZ bars & tire skids!)
    const stripGeo = new THREE.BoxGeometry(r.width, 0.4, len);
    const sideAsphalt = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
    const topRunwayMat = new THREE.MeshStandardMaterial({
      map: this._getRunwayTexture(),
      roughness: 0.84,
      metalness: 0.06
    });
    const stripMesh = new THREE.Mesh(stripGeo, [
      sideAsphalt, sideAsphalt, topRunwayMat, sideAsphalt, sideAsphalt, sideAsphalt
    ]);
    stripMesh.position.set(r.x, r.elevation - 0.12, centerZ);
    group.add(stripMesh);

    // -----------------------------------------
    // TAXIWAYS & EAST PARKING APRON
    // -----------------------------------------
    const taxiMat = new THREE.MeshStandardMaterial({
      color: 0x263449,
      roughness: 0.88,
      metalness: 0.05
    });
    const apronMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.85,
      metalness: 0.06
    });
    const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const blueLightMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    // Parallel taxiway running North-South at x = 56 with black-outlined yellow centerline + double edge lines
    const parallelTaxi = new THREE.Mesh(new THREE.BoxGeometry(18, 0.36, 300), taxiMat);
    parallelTaxi.position.set(56, r.elevation - 0.14, 52);
    group.add(parallelTaxi);

    const blackOutlineMat = new THREE.MeshBasicMaterial({ color: 0x0b1120 });
    const pOutline = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 290).rotateX(-Math.PI / 2), blackOutlineMat);
    pOutline.position.set(56, r.elevation + 0.08, 52);
    group.add(pOutline);

    const pLine = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 290).rotateX(-Math.PI / 2), yellowLineMat);
    pLine.position.set(56, r.elevation + 0.095, 52);
    group.add(pLine);

    // Yellow taxiway edge stripes
    for (const ex of [47.8, 64.2]) {
      const eLine = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 290).rotateX(-Math.PI / 2), yellowLineMat);
      eLine.position.set(ex, r.elevation + 0.09, 52);
      group.add(eLine);
    }

    // Three connector taxiways with realistic Hold-Short bars & red/white illuminated runway signs!
    const connectorZs = [-85, 40, 190];
    const connLineGeo = new THREE.PlaneGeometry(36, 0.6).rotateX(-Math.PI / 2);
    const connOutGeo = new THREE.PlaneGeometry(36, 1.25).rotateX(-Math.PI / 2);
    const holdBarGeo = new THREE.PlaneGeometry(0.65, 16.5).rotateX(-Math.PI / 2);
    const holdDashGeo = new THREE.PlaneGeometry(0.65, 3.2).rotateX(-Math.PI / 2);
    const taxiBulbGeo = new THREE.SphereGeometry(0.42, 6, 6);
    const signRedMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 });

    for (const cz of connectorZs) {
      const conn = new THREE.Mesh(new THREE.BoxGeometry(38, 0.36, 18), taxiMat);
      conn.position.set(39, r.elevation - 0.14, cz);
      group.add(conn);

      const cOut = new THREE.Mesh(connOutGeo, blackOutlineMat);
      cOut.position.set(39, r.elevation + 0.08, cz);
      group.add(cOut);

      const cLine = new THREE.Mesh(connLineGeo, yellowLineMat);
      cLine.position.set(39, r.elevation + 0.095, cz);
      group.add(cLine);

      // Authentic FAA Runway Hold-Short Pattern (2 solid lines + 2 dashed lines at x ≈ 26)
      for (const hx of [27.6, 26.5]) {
        const hb = new THREE.Mesh(holdBarGeo, yellowLineMat);
        hb.position.set(hx, r.elevation + 0.1, cz);
        group.add(hb);
      }
      for (const hx of [25.2, 24.1]) {
        for (const dz of [-5.5, 0, 5.5]) {
          const hd = new THREE.Mesh(holdDashGeo, yellowLineMat);
          hd.position.set(hx, r.elevation + 0.1, cz + dz);
          group.add(hd);
        }
      }

      // Red illuminated Runway Hold-Short Sign Box beside connector entrance
      const signBox = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 3.6), signRedMat);
      signBox.position.set(27.5, r.elevation + 1.1, cz - 11);
      group.add(signBox);

      // Blue taxiway edge lights mounted on short ground stakes along connector
      for (const lx of [28, 42]) {
        for (const lz of [cz - 9.5, cz + 9.5]) {
          this._addGlowingBulb(group, lx, r.elevation + 0.42, lz, 0x38bdf8, 1.4, false, r.elevation);
        }
      }
    }

    // Blue lights mounted on ground stakes along parallel taxiway
    for (let z = -90; z <= 190; z += 28) {
      this._addGlowingBulb(group, 46.5, r.elevation + 0.42, z, 0x38bdf8, 1.4, false, r.elevation);
    }

    // Plane Parking Apron (x = 65 to 118, z = -30 to 195 — fits all 5 military aircraft bays!)
    const apron = new THREE.Mesh(new THREE.BoxGeometry(56, 0.38, 226), apronMat);
    apron.position.set(92, r.elevation - 0.13, 81);
    group.add(apron);

    // Painted Yellow Parking Bays (BAY 1 through BAY 5)
    this.bayLights = [];
    const leadInGeo = new THREE.PlaneGeometry(36, 0.7);
    leadInGeo.rotateX(-Math.PI / 2);
    const stopBarGeo = new THREE.PlaneGeometry(0.9, 10);
    stopBarGeo.rotateX(-Math.PI / 2);
    const boxSideGeo = new THREE.PlaneGeometry(24, 0.45);
    boxSideGeo.rotateX(-Math.PI / 2);

    this.parkingBays.forEach((bay) => {
      const bz = bay.z;
      const leadIn = new THREE.Mesh(leadInGeo, yellowLineMat);
      leadIn.position.set(78, r.elevation + 0.1, bz);
      group.add(leadIn);

      const stopBar = new THREE.Mesh(stopBarGeo, yellowLineMat);
      stopBar.position.set(103, r.elevation + 0.1, bz);
      group.add(stopBar);

      for (const side of [-16, 16]) {
        const bSide = new THREE.Mesh(boxSideGeo, yellowLineMat);
        bSide.position.set(96, r.elevation + 0.1, bz + side);
        group.add(bSide);
      }

      const postMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
      this.bayLights.push({ bayId: bay.id, mat: postMat });
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });
      for (const side of [-6, 6]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.8, 6), poleMat);
        pole.position.set(108, r.elevation + 0.4, bz + side);
        group.add(pole);
        const post = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), postMat);
        post.position.set(108, r.elevation + 0.85, bz + side);
        group.add(post);
      }
    });

    // Open-Front Military Hangars with Corrugated Steel Walls, Steel I-Beams, Hazard Framing & Obstruction Lights!
    if (this.currentMapMode === 'military') {
      const buildOpenHangar = (cx, cz, depthX, widthZ, heightY, roofHex = '#64748b') => {
        const hGroup = new THREE.Group();
        const wallMat = new THREE.MeshStandardMaterial({ map: this._getCorrugatedTexture('#334155'), roughness: 0.72, metalness: 0.25 });
        const roofMat = new THREE.MeshStandardMaterial({ map: this._getCorrugatedTexture(roofHex), roughness: 0.52, metalness: 0.35 });
        const steelBeamMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.75 });
        const hazardMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45 });
        const lampMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

        // Back wall (East side) + exterior structural buttresses
        const backWall = new THREE.Mesh(new THREE.BoxGeometry(1.8, heightY, widthZ), wallMat);
        backWall.position.set(cx + depthX * 0.5, r.elevation + heightY * 0.5, cz);
        hGroup.add(backWall);

        // North & South corrugated side walls with steel columns + yellow door jamb safety pillars
        for (const sz of [-widthZ * 0.5, widthZ * 0.5]) {
          const sideWall = new THREE.Mesh(new THREE.BoxGeometry(depthX, heightY, 1.8), wallMat);
          sideWall.position.set(cx, r.elevation + heightY * 0.5, cz + sz);
          hGroup.add(sideWall);

          // Front steel portal I-beam column + yellow safety bollard stripe
          const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.2, heightY + 0.6, 2.2), steelBeamMat);
          pillar.position.set(cx - depthX * 0.5, r.elevation + heightY * 0.5, cz + sz);
          hGroup.add(pillar);

          const haz = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.2, 2.35), hazardMat);
          haz.position.set(cx - depthX * 0.5, r.elevation + 1.1, cz + sz);
          hGroup.add(haz);
        }

        // Front overhead steel header truss across open hangar mouth
        const header = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.8, widthZ + 2.2), steelBeamMat);
        header.position.set(cx - depthX * 0.5, r.elevation + heightY - 0.6, cz);
        hGroup.add(header);

        // Vaulted corrugated steel hangar roof + red rooftop obstruction lights
        const roof = new THREE.Mesh(
          new THREE.CylinderGeometry(widthZ * 0.5, widthZ * 0.5, depthX, 18, 1, false, 0, Math.PI),
          roofMat
        );
        roof.rotation.z = Math.PI / 2;
        roof.rotation.y = Math.PI / 2;
        roof.scale.set(1, 0.35, 1);
        roof.position.set(cx, r.elevation + heightY, cz);
        hGroup.add(roof);

        this._addGlowingBulb(hGroup, cx - depthX * 0.45, r.elevation + heightY + widthZ * 0.175 + 0.6, cz, 0xef4444, 4.2);

        // Interior overhead hangar light strips
        for (const lz of [-widthZ * 0.22, widthZ * 0.22]) {
          const lamp = new THREE.Mesh(new THREE.BoxGeometry(depthX * 0.65, 0.35, 1.4), lampMat);
          lamp.position.set(cx, r.elevation + heightY - 0.5, cz + lz);
          hGroup.add(lamp);
        }

        group.add(hGroup);
      };

      // 1. Shared Small Fighter Hangar (houses F-22 at z=6 and A-10 at z=33 together!)
      buildOpenHangar(98, 19.5, 34, 54, 11.5, '#64748b');

      // 2. Individual Bomber Hangar A (SR-71 Blackbird at z=82)
      buildOpenHangar(99, 82, 36, 30, 12.0, '#475569');

      // 3. Individual Bomber Hangar B (B-2 Spirit extra-wide flying-wing hangar at z=132)
      buildOpenHangar(99, 132, 36, 36, 12.5, '#475569');

      // 4. Cargo Ramp (C-130 at z=180) intentionally stays outside on the open apron!
    }

    // Military Airbase Perimeter Security Fence, Concrete Hesco Walls, Watchtowers & Main Gatehouse!
    if (this.currentMapMode === 'military') {
      const baseFort = new THREE.Group();
      const hescoMat = new THREE.MeshStandardMaterial({ map: this._getCorrugatedTexture('#8c7b65', 'rgba(45,38,28,0.28)'), roughness: 0.9 });
      const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.7 });
      const wireMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.85, transparent: true, opacity: 0.55 });
      const oliveMat = new THREE.MeshStandardMaterial({ color: 0x3f4f3c, roughness: 0.7, metalness: 0.25 });
      const gateRedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

      const minX = -46, maxX = 152, minZ = -182, maxZ = 304;
      const sideLen = maxZ - minZ;
      const midZ = (minZ + maxZ) * 0.5;

      // West & East perimeter Hesco concrete base walls + tall chain-link security fences + top wire rails
      for (const fx of [minX, maxX]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.4, sideLen), hescoMat);
        wall.position.set(fx, r.elevation + 1.2, midZ);
        baseFort.add(wall);

        // Semi-transparent security fence mesh panel above Hesco wall
        const meshPanel = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.2, sideLen), wireMat);
        meshPanel.position.set(fx, r.elevation + 4.0, midZ);
        baseFort.add(meshPanel);

        // Top barbed-wire security rail
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, sideLen), postMat);
        topRail.position.set(fx, r.elevation + 5.7, midZ);
        baseFort.add(topRail);

        // Vertical steel fence posts every 24m
        for (let fz = minZ; fz <= maxZ; fz += 24) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 5.8, 6), postMat);
          post.position.set(fx, r.elevation + 2.9, fz);
          baseFort.add(post);
        }
      }

      // North & South perimeter Hesco/fence segments (open cleanly across the Runway 36 approach corridor x = -30..+30!)
      for (const fz of [minZ, maxZ]) {
        for (const [x0, x1] of [[minX, -32], [32, maxX]]) {
          const segW = x1 - x0;
          const cx = (x0 + x1) * 0.5;
          const wall = new THREE.Mesh(new THREE.BoxGeometry(segW, 2.4, 2.2), hescoMat);
          wall.position.set(cx, r.elevation + 1.2, fz);
          baseFort.add(wall);

          const meshPanel = new THREE.Mesh(new THREE.BoxGeometry(segW, 3.2, 0.18), wireMat);
          meshPanel.position.set(cx, r.elevation + 4.0, fz);
          baseFort.add(meshPanel);

          const topRail = new THREE.Mesh(new THREE.BoxGeometry(segW, 0.35, 0.55), postMat);
          topRail.position.set(cx, r.elevation + 5.7, fz);
          baseFort.add(topRail);
        }
      }

      // 6 Elevated Fortified Guard Watchtowers around the Airbase Perimeter
      const towerCoords = [
        [minX, minZ], [maxX, minZ], [minX, maxZ], [maxX, maxZ],
        [minX, 60], [maxX, 60]
      ];
      for (const [tx, tz] of towerCoords) {
        const legs = new THREE.Mesh(new THREE.BoxGeometry(3.8, 9.5, 3.8), postMat);
        legs.position.set(tx, r.elevation + 4.75, tz);
        const booth = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.6, 5.6), oliveMat);
        booth.position.set(tx, r.elevation + 10.6, tz);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(4.6, 2.0, 4), postMat);
        roof.rotation.y = Math.PI / 4;
        roof.position.set(tx, r.elevation + 13.4, tz);
        baseFort.add(legs, booth, roof);
        this._addGlowingBulb(baseFort, tx, r.elevation + 14.5, tz, 0xfef08a, 2.2, false);
      }

      // Main Fortified Base Gatehouse & Supply Road Checkpoint (East-North perimeter)
      const gx = maxX + 1;
      const gz = -125;
      const gateBunkerL = new THREE.Mesh(new THREE.BoxGeometry(7, 5, 7), hescoMat);
      gateBunkerL.position.set(gx, r.elevation + 2.5, gz - 10);
      const gateBunkerR = gateBunkerL.clone();
      gateBunkerR.position.z = gz + 10;
      const gateGantry = new THREE.Mesh(new THREE.BoxGeometry(4, 1.8, 24), postMat);
      gateGantry.position.set(gx, r.elevation + 7.2, gz);
      const gateArm = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 14), gateRedMat);
      gateArm.position.set(gx, r.elevation + 1.6, gz);
      baseFort.add(gateBunkerL, gateBunkerR, gateGantry, gateArm);

      // Base Perimeter Tall Apron Floodlight Masts (illuminating the military flight line!)
      for (const lz of [-65, 20, 105, 185]) {
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.35, 18, 6), postMat);
        mast.position.set(144, r.elevation + 9, lz);
        const head = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.4, 3.6), postMat);
        head.position.set(143, r.elevation + 18, lz);
        baseFort.add(mast, head);
        this._addGlowingBulb(baseFort, 142.2, r.elevation + 17.6, lz, 0xfefce8, 3.2, false);
      }

      // Concrete Jet Blast Deflectors behind the West Runway shoulder
      for (const bz of [-40, 60, 160]) {
        const defl = new THREE.Mesh(new THREE.BoxGeometry(3.5, 4.2, 18), hescoMat);
        defl.position.set(-34, r.elevation + 2.1, bz);
        defl.rotation.z = -0.25;
        baseFort.add(defl);
      }

      group.add(baseFort);
    }

    // Military Ordnance & Refueling Warehouse + Designated Rearm Pad (North Apron, z = -68)
    if (this.currentMapMode === 'military') {
      const rp = this.rearmPad;
      const rearmApron = new THREE.Mesh(new THREE.BoxGeometry(58, 0.38, 52), apronMat);
      rearmApron.position.set(90, r.elevation - 0.13, rp.z);
      group.add(rearmApron);

      // Lead-in yellow taxi line from North Connector / Parallel Taxiway
      const rearmLine = new THREE.Mesh(new THREE.PlaneGeometry(36, 0.75), yellowLineMat);
      rearmLine.rotation.x = -Math.PI / 2;
      rearmLine.position.set(74, r.elevation + 0.1, rp.z);
      group.add(rearmLine);

      // Glowing orange/amber Rearm & Refuel Pad box outline
      const orangeMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
      const padFront = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 24), orangeMat);
      padFront.rotation.x = -Math.PI / 2;
      padFront.position.set(rp.x + 12, r.elevation + 0.11, rp.z);
      const padBack = padFront.clone();
      padBack.position.x = rp.x - 12;
      const padSideL = new THREE.Mesh(new THREE.PlaneGeometry(24, 0.9), orangeMat);
      padSideL.rotation.x = -Math.PI / 2;
      padSideL.position.set(rp.x, r.elevation + 0.11, rp.z - 12);
      const padSideR = padSideL.clone();
      padSideR.position.z = rp.z + 12;
      group.add(padFront, padBack, padSideL, padSideR);

      // 4 compact grounded orange corner beacons
      for (const [bx, bz] of [[-12, -12], [12, -12], [-12, 12], [12, 12]]) {
        this._addGlowingBulb(group, rp.x + bx, r.elevation + 0.55, rp.z + bz, 0xf97316, 1.8, false, r.elevation);
      }

      // Ordnance & Fuel Warehouse building directly behind the pad (x = 128, z = -68)
      const whMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.75 });
      const whRoofMat = new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.65 });
      const wh = new THREE.Mesh(new THREE.BoxGeometry(24, 13, 38), whMat);
      wh.position.set(128, r.elevation + 6.5, rp.z);
      group.add(wh);

      const whStripe = new THREE.Mesh(new THREE.BoxGeometry(24.5, 2.0, 38.5), whRoofMat);
      whStripe.position.set(128, r.elevation + 11.5, rp.z);
      group.add(whStripe);

      // Twin aviation fuel tanks next to warehouse
      const tankMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.35 });
      for (const tz of [rp.z - 28, rp.z - 40]) {
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 9, 14), tankMat);
        tank.position.set(126, r.elevation + 4.5, tz);
        group.add(tank);
      }

      this.colliders.push({
        name: 'ORDNANCE WAREHOUSE',
        box: new THREE.Box3(
          new THREE.Vector3(115, r.elevation, rp.z - 20),
          new THREE.Vector3(141, r.elevation + 14, rp.z + 20)
        )
      });
    }

    // Skip redundant basic white markings (now painted at high-res directly onto the runway CanvasTexture!)

    // -----------------------------------------
    // REALISTIC GROUNDED ICAO / FAA RUNWAY LIGHTING SYSTEM
    // -----------------------------------------
    // 1. High-Intensity Runway Edge Lights (HIRL) on short ground stakes — White -> Amber on final 1/3
    for (let z = r.zEnd; z <= r.zStart; z += 24) {
      const isCautionZone = z < r.zEnd + len * 0.34;
      const edgeHex = isCautionZone ? 0xfbbf24 : 0xfef9c3;
      for (const sx of [-r.width * 0.5 - 1.6, r.width * 0.5 + 1.6]) {
        this._addGlowingBulb(group, r.x + sx, r.elevation + 0.44, z, edgeHex, 2.0, false, r.elevation);
      }
    }

    // 2. Flush-Embedded Runway Centerline Lights (sit directly in the asphalt!)
    for (let z = r.zEnd + 20; z <= r.zStart - 20; z += 32) {
      const cHex = z < r.zEnd + 75 ? 0xef4444 : 0xe0f2fe;
      this._addGlowingBulb(group, r.x, r.elevation + 0.14, z, cHex, 1.35, true);
    }

    // 3. Flush Green Threshold Light Bar (South) & Red Runway-End Bar (North)
    for (let kx = -18; kx <= 18; kx += 4.5) {
      this._addGlowingBulb(group, r.x + kx, r.elevation + 0.16, r.zStart + 1, 0x22c55e, 2.0, true);
      this._addGlowingBulb(group, r.x + kx, r.elevation + 0.16, r.zEnd - 1, 0xef4444, 2.0, true);
    }

    // 4. REIL (Runway End Identifier Lights) — Grounded corner threshold strobes
    this.reilStrobes = [];
    for (const sx of [-r.width * 0.5 - 6, r.width * 0.5 + 6]) {
      this.reilStrobes.push(this._addGlowingBulb(group, r.x + sx, r.elevation + 0.55, r.zStart + 3, 0xffffff, 2.6, false, r.elevation));
    }

    // 5. ALSF-2 Approach Lighting System + Sequenced "Rabbit" Strobes on grounded stakes
    this.rabbitStrobes = [];
    for (let i = 7; i >= 0; i--) {
      const az = r.zStart + 24 + i * 22;
      for (const ax of [-8, 0, 8]) {
        this._addGlowingBulb(group, r.x + ax, r.elevation + 0.42, az, 0xfef3c7, 1.7, false, r.elevation);
      }
      this.rabbitStrobes.push(this._addGlowingBulb(group, r.x, r.elevation + 0.55, az, 0xffffff, 2.8, false, r.elevation));
    }

    // 6. Live 4-Light PAPI Boxes bolted to ground on left of South Touchdown Zone
    this.papiLights = [];
    const papiBoxMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.6 });
    for (let i = 0; i < 4; i++) {
      const px = r.x - r.width * 0.5 - 6 - i * 3.0;
      const pz = r.zStart - 28;
      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 0.9), papiBoxMat);
      housing.position.set(px, r.elevation + 0.28, pz);
      group.add(housing);
      const papi = this._addGlowingBulb(group, px, r.elevation + 0.48, pz + 0.45, i < 2 ? 0xfefce8 : 0xef4444, 2.3, false);
      this.papiLights.push(papi);
    }

    // Detailed Architectural Air Traffic Control Tower (flared concrete shaft, catwalk balcony, angled glass cab & antennas!)
    const towerMat = new THREE.MeshStandardMaterial({ map: this._getCorrugatedTexture('#cbd5e1', 'rgba(71,85,105,0.16)'), roughness: 0.45 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.08, metalness: 0.92, transparent: true, opacity: 0.78 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.5 });

    // Concrete base building at foot of tower
    const towerBase = new THREE.Mesh(new THREE.BoxGeometry(16, 7, 16), towerMat);
    towerBase.position.set(130, r.elevation + 3.5, -12);
    group.add(towerBase);

    // Tapered octagonal concrete tower shaft
    const towerShaft = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.4, 20, 8), towerMat);
    towerShaft.position.set(130, r.elevation + 15, -12);
    group.add(towerShaft);

    // Exterior catwalk observation deck with safety railing ring
    const catwalk = new THREE.Mesh(new THREE.CylinderGeometry(8.4, 7.6, 1.1, 8), darkMat);
    catwalk.position.set(130, r.elevation + 24.4, -12);
    group.add(catwalk);

    // Angled trapezoidal tinted glass control cab + interior glowing green radar console
    const towerCab = new THREE.Mesh(new THREE.CylinderGeometry(7.6, 5.8, 5.2, 8), glassMat);
    towerCab.position.set(130, r.elevation + 27.5, -12);
    group.add(towerCab);

    const interiorGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 3.8, 2.2, 8),
      new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.55 })
    );
    interiorGlow.position.set(130, r.elevation + 26.8, -12);
    group.add(interiorGlow);

    // Overhanging roof slab + comms mast + rotating radar dish + alternating green/white beacon
    const towerRoof = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.2, 1.3, 8), darkMat);
    towerRoof.position.set(130, r.elevation + 30.6, -12);
    group.add(towerRoof);

    const radome = new THREE.Mesh(new THREE.SphereGeometry(2.1, 14, 10), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }));
    radome.position.set(133, r.elevation + 32.5, -14);
    group.add(radome);

    this.radarDish = new THREE.Mesh(new THREE.BoxGeometry(6.5, 1.2, 0.6), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    this.radarDish.position.set(130, r.elevation + 32.8, -12);
    group.add(this.radarDish);

    this.towerBeacon = new THREE.Group();
    this.towerBeacon.position.set(130, r.elevation + 35.2, -12);
    this._addGlowingBulb(this.towerBeacon, 1.4, 0, 0, 0x22c55e, 11);
    this._addGlowingBulb(this.towerBeacon, -1.4, 0, 0, 0xffffff, 11);
    group.add(this.towerBeacon);

    this.colliders.push({
      name: 'CONTROL TOWER',
      box: new THREE.Box3(
        new THREE.Vector3(122, r.elevation, -20),
        new THREE.Vector3(138, r.elevation + 33, -4)
      )
    });

    // Commercial Mode: Modern International Passenger Terminal with 4 Telescoping Glass-Walled Jet Bridges!
    // Trick Mode: Twin Aerobatic Hangars (Military uses dedicated fortified hangars)
    if (this.currentMapMode === 'commercial') {
      const termWallMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.34, metalness: 0.16 });
      const termRoofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.35 });
      const termGlassMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8, roughness: 0.08, metalness: 0.85, transparent: true, opacity: 0.72
      });
      const concourseGlowMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.55 });
      const bridgeWallMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.38, metalness: 0.25 });
      const bridgeCanopyMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.82 });
      const steelColMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.6 });
      const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 });

      // Main 2-story Glass Concourse Terminal Building (x = 134, z = -4 .. +202)
      const termBody = new THREE.Mesh(new THREE.BoxGeometry(24, 14, 206), termWallMat);
      termBody.position.set(134, r.elevation + 7, 98);
      group.add(termBody);

      // Overhanging modern airport roof canopy
      const termRoof = new THREE.Mesh(new THREE.BoxGeometry(29, 1.4, 212), termRoofMat);
      termRoof.position.set(132.5, r.elevation + 14.4, 98);
      group.add(termRoof);

      // Floor-to-ceiling panoramic glass concourse facade + warm interior terminal glow
      const facadeGlass = new THREE.Mesh(new THREE.BoxGeometry(0.4, 9.5, 198), termGlassMat);
      facadeGlass.position.set(121.8, r.elevation + 7.2, 98);
      group.add(facadeGlass);

      const interiorLight = new THREE.Mesh(new THREE.PlaneGeometry(194, 7.5), concourseGlowMat);
      interiorLight.rotation.y = -Math.PI / 2;
      interiorLight.position.set(122.1, r.elevation + 7.2, 98);
      group.add(interiorLight);

      this.colliders.push({
        name: 'OCULUS INTL TERMINAL',
        box: new THREE.Box3(
          new THREE.Vector3(120, r.elevation, -6),
          new THREE.Vector3(147, r.elevation + 16, 204)
        )
      });

      const makeGateSign = (label) => {
        const c = document.createElement('canvas');
        c.width = 256; c.height = 80;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 256, 80);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 6;
        ctx.strokeRect(4, 4, 248, 72);
        ctx.fillStyle = '#facc15';
        ctx.font = 'bold 42px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 128, 42);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        return new THREE.MeshBasicMaterial({ map: tex });
      };

      // Build 4 Realistic Telescoping Glass-Walled Jet Bridges connecting Terminal -> Parked Airliners!
      const gateList = [
        { id: 'GATE A1', z: 22 },
        { id: 'GATE A2', z: 72 },
        { id: 'GATE A3', z: 122 },
        { id: 'GATE A4', z: 172 }
      ];
      for (const gate of gateList) {
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 2.2), makeGateSign(gate.id));
        sign.rotation.y = -Math.PI / 2;
        sign.position.set(121.4, r.elevation + 12.2, gate.z);
        group.add(sign);

        // 1. Terminal Rotunda Pivot Column (offset North of gate centerline so bridge clears wing!)
        const rotX = 120.2;
        const rotZ = gate.z - 12.5;
        const bridgeY = r.elevation + 4.35;

        const rotunda = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 3.6, 16), bridgeWallMat);
        rotunda.position.set(rotX, bridgeY, rotZ);
        const rotCol = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 3.2, 12), steelColMat);
        rotCol.position.set(rotX, r.elevation + 1.6, rotZ);
        group.add(rotunda, rotCol);

        // 2. Telescoping Glass-Walled Boarding Tunnel reaching diagonally to the aircraft's forward L1 door!
        const dockX = 92.6;
        const dockZ = gate.z - 3.6;
        const pStart = new THREE.Vector3(rotX, bridgeY, rotZ);
        const pEnd = new THREE.Vector3(dockX, bridgeY, dockZ);
        const tunnelLen = pStart.distanceTo(pEnd);
        const tunnelMid = pStart.clone().add(pEnd).multiplyScalar(0.5);

        const tunnelGroup = new THREE.Group();
        tunnelGroup.position.copy(tunnelMid);
        tunnelGroup.lookAt(pEnd);

        const floorSlab = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.45, tunnelLen), bridgeWallMat);
        floorSlab.position.y = -1.25;
        const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.45, tunnelLen), bridgeWallMat);
        roofSlab.position.y = 1.25;
        const glassL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.1, tunnelLen - 0.6), termGlassMat);
        glassL.position.x = -1.32;
        const glassR = glassL.clone();
        glassR.position.x = 1.32;
        tunnelGroup.add(floorSlab, roofSlab, glassL, glassR);

        for (let tz = -tunnelLen * 0.42; tz <= tunnelLen * 0.42; tz += 3.8) {
          const rib = new THREE.Mesh(new THREE.BoxGeometry(2.96, 2.75, 0.22), bridgeWallMat);
          rib.position.z = tz;
          tunnelGroup.add(rib);
        }
        group.add(tunnelGroup);

        // 3. Steerable Dual-Wheel Bogie Drive Column supporting the outer bridge head
        const bogieX = THREE.MathUtils.lerp(rotX, dockX, 0.84);
        const bogieZ = THREE.MathUtils.lerp(rotZ, dockZ, 0.84);
        const driveLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 3.3, 10), steelColMat);
        driveLeg.position.set(bogieX, r.elevation + 1.65, bogieZ);
        const axle = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.45, 0.55), steelColMat);
        axle.position.set(bogieX, r.elevation + 0.55, bogieZ);
        group.add(driveLeg, axle);
        for (const wx of [-1.4, 1.4]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.45, 14), tireMat);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(bogieX + wx, r.elevation + 0.55, bogieZ);
          group.add(wheel);
        }

        // 4. Rotatable Docking Cab + Corrugated Dark Rubber Accordion Canopy pressing onto aircraft fuselage!
        const cab = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 2.95, 14), bridgeWallMat);
        cab.position.set(dockX, bridgeY, dockZ);
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.65, 2.1), bridgeCanopyMat);
        canopy.position.set(dockX, bridgeY, dockZ + 1.55);
        group.add(cab, canopy);

        // Yellow safety envelope painted beneath the jet bridge swing zone
        const safeZone = new THREE.Mesh(
          new THREE.PlaneGeometry(tunnelLen * 0.85, 4.2).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.24 })
        );
        safeZone.position.set(tunnelMid.x, r.elevation + 0.08, tunnelMid.z);
        safeZone.rotation.y = Math.atan2(pEnd.x - pStart.x, pEnd.z - pStart.z) + Math.PI / 2;
        group.add(safeZone);
      }

      // ---------------------------------------------------------------------
      // DEDICATED GSE SERVICE ROADWAYS NEXT TO TAXIWAY + GSE PARKING AREA
      // GSE Parking sits directly BETWEEN the Main Terminal (z=202) and Cargo Area (z=258),
      // with a direct paved throat onto the GSE Service Road (x=69.5)!
      // ---------------------------------------------------------------------
      const gseRoadMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.88, metalness: 0.05 });
      const whiteLineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
      const redZipMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

      // Main North-South GSE Service Road running right next to parallel taxiway (x = 69.5, z = -18..348)
      const gseRoadLen = 368;
      const gseRoadCenterZ = 165;
      const gseRoad = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.39, gseRoadLen), gseRoadMat);
      gseRoad.position.set(69.5, r.elevation - 0.125, gseRoadCenterZ);
      group.add(gseRoad);

      // Solid white edge lines along GSE Service Road + red/white zipper apron border next to taxiway
      for (const rx of [66.8, 72.2]) {
        const edge = new THREE.Mesh(new THREE.PlaneGeometry(0.24, gseRoadLen - 4).rotateX(-Math.PI / 2), whiteLineMat);
        edge.position.set(rx, r.elevation + 0.105, gseRoadCenterZ);
        group.add(edge);
      }
      for (let dz = -14; dz <= 344; dz += 6.5) {
        const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 3.2).rotateX(-Math.PI / 2), whiteLineMat);
        dash.position.set(69.5, r.elevation + 0.108, dz);
        group.add(dash);
        const zip = new THREE.Mesh(
          new THREE.PlaneGeometry(0.36, 2.8).rotateX(-Math.PI / 2),
          Math.floor(dz / 6.5) % 2 === 0 ? redZipMat : whiteLineMat
        );
        zip.position.set(66.1, r.elevation + 0.105, dz);
        group.add(zip);
      }

      // Dedicated GSE Parking & Staging Yard (x = 72.5..138, z = 205..255) — between Terminal & Cargo!
      const gseYard = new THREE.Mesh(new THREE.BoxGeometry(66, 0.38, 50), apronMat);
      gseYard.position.set(105.5, r.elevation - 0.13, 230);
      group.add(gseYard);

      // Direct GSE road entry throat + east-west internal lane inside GSE Parking Yard
      const gseThroat = new THREE.Mesh(new THREE.BoxGeometry(58, 0.39, 8.0), gseRoadMat);
      gseThroat.position.set(101.5, r.elevation - 0.125, 230);
      group.add(gseThroat);
      for (let gx = 76; gx <= 128; gx += 6.5) {
        const gDash = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.22).rotateX(-Math.PI / 2), whiteLineMat);
        gDash.position.set(gx, r.elevation + 0.108, 230);
        group.add(gDash);
      }

      // Painted GSE Parking Stalls (4 north row stalls at z = 216, 4 south row stalls at z = 244)
      for (const rowZ of [216, 244]) {
        for (let sx = 82; sx <= 124; sx += 10.5) {
          const divider = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 12.5).rotateX(-Math.PI / 2), yellowLineMat);
          divider.position.set(sx - 5.25, r.elevation + 0.105, rowZ);
          group.add(divider);
        }
        const backLine = new THREE.Mesh(new THREE.PlaneGeometry(44, 0.32).rotateX(-Math.PI / 2), yellowLineMat);
        backLine.position.set(99, r.elevation + 0.105, rowZ + (rowZ < 230 ? -6.2 : 6.2));
        group.add(backLine);
      }

      // Glowing "GSE PARKING" Sign facing the GSE Service Road
      const gseSign = new THREE.Mesh(new THREE.PlaneGeometry(10.5, 2.4), makeGateSign('GSE PARKING'));
      gseSign.rotation.y = -Math.PI / 2;
      gseSign.position.set(134.5, r.elevation + 5.2, 230);
      const gsePostL = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 5.2, 8), steelColMat);
      gsePostL.position.set(134.8, r.elevation + 2.6, 226.2);
      const gsePostR = gsePostL.clone();
      gsePostR.position.z = 233.8;
      group.add(gseSign, gsePostL, gsePostR);

      // Cargo Warehouse Service Road Spur (loops from GSE Road x=69.5 to Warehouse Loading Dock Lane x=116!)
      const whSpurN = new THREE.Mesh(new THREE.BoxGeometry(49, 0.39, 5.4), gseRoadMat);
      whSpurN.position.set(94, r.elevation - 0.125, 258);
      const whSpurS = new THREE.Mesh(new THREE.BoxGeometry(49, 0.39, 5.4), gseRoadMat);
      whSpurS.position.set(94, r.elevation - 0.125, 346);
      const whDockLane = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.39, 92), gseRoadMat);
      whDockLane.position.set(116.5, r.elevation - 0.125, 302);
      group.add(whSpurN, whSpurS, whDockLane);

      // ---------------------------------------------------------------------
      // DEDICATED CARGO PARKING AREA — TO THE LEFT OF MAIN TERMINAL (SOUTH, z = 258..354)
      // Separated from Main Terminal by the Dedicated GSE Parking Area!
      // ---------------------------------------------------------------------
      const cargoApron = new THREE.Mesh(new THREE.BoxGeometry(62, 0.38, 96), apronMat);
      cargoApron.position.set(95, r.elevation - 0.13, 303);
      group.add(cargoApron);

      // Extended Parallel Taxiway South + South Cargo Connector Taxiway straight from RWY 36!
      const southTaxi = new THREE.Mesh(new THREE.BoxGeometry(18, 0.36, 156), taxiMat);
      southTaxi.position.set(56, r.elevation - 0.14, 272);
      const southLine = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 150).rotateX(-Math.PI / 2), yellowLineMat);
      southLine.position.set(56, r.elevation + 0.095, 272);
      const southConn = new THREE.Mesh(new THREE.BoxGeometry(38, 0.36, 18), taxiMat);
      southConn.position.set(39, r.elevation - 0.14, 266);
      const southConnLine = new THREE.Mesh(new THREE.PlaneGeometry(36, 0.6).rotateX(-Math.PI / 2), yellowLineMat);
      southConnLine.position.set(39, r.elevation + 0.095, 266);
      group.add(southTaxi, southLine, southConn, southConnLine);

      // Cargo Warehouse & Air-Freight Loading Dock (x = 134, z = 303)
      const cargoWallMat = new THREE.MeshStandardMaterial({ map: this._getCorrugatedTexture('#475569'), roughness: 0.72, metalness: 0.25 });
      const cargoOrangeTrim = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45, metalness: 0.2 });
      const dockDoorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
      const uldMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.38, metalness: 0.55 });
      const crateMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.72 });

      const cargoWh = new THREE.Mesh(new THREE.BoxGeometry(22, 11.5, 76), cargoWallMat);
      cargoWh.position.set(134, r.elevation + 5.75, 303);
      const cargoTrim = new THREE.Mesh(new THREE.BoxGeometry(22.6, 1.8, 76.6), cargoOrangeTrim);
      cargoTrim.position.set(134, r.elevation + 10.8, 303);
      group.add(cargoWh, cargoTrim);

      // 4 Roll-up Air-Freight Loading Dock Warehouse Bays facing the Cargo Warehouse Service Lane
      for (const [idx, dz] of [276, 294, 312, 330].entries()) {
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5.2, 7.2), dockDoorMat);
        door.position.set(122.9, r.elevation + 2.6, dz);
        const bayLbl = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.5), makeGateSign(`BAY ${idx + 1}`));
        bayLbl.rotation.y = -Math.PI / 2;
        bayLbl.position.set(122.5, r.elevation + 6.4, dz);
        group.add(door, bayLbl);
      }

      // Glowing "CARGO TERMINAL" Roof Sign + "CARGO 1" / "CARGO 2" Bay Signs
      const cargoHeader = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 3.0), makeGateSign('CARGO TERMINAL'));
      cargoHeader.rotation.y = -Math.PI / 2;
      cargoHeader.position.set(122.4, r.elevation + 10.6, 303);
      group.add(cargoHeader);

      const orangeStripeMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
      for (const cb of [{ id: 'CARGO 1', z: 282 }, { id: 'CARGO 2', z: 324 }]) {
        const bSign = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 2.2), makeGateSign(cb.id));
        bSign.rotation.y = -Math.PI / 2;
        bSign.position.set(122.4, r.elevation + 8.3, cb.z);
        group.add(bSign);

        // Orange cargo parking bay outline + yellow center lead-in + amber corner beacons
        const cLead = new THREE.Mesh(new THREE.PlaneGeometry(34, 0.7).rotateX(-Math.PI / 2), yellowLineMat);
        cLead.position.set(78, r.elevation + 0.10, cb.z);
        const cStop = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 11).rotateX(-Math.PI / 2), orangeStripeMat);
        cStop.position.set(103, r.elevation + 0.10, cb.z);
        group.add(cLead, cStop);
        for (const dz of [-17, 17]) {
          const sideEdge = new THREE.Mesh(new THREE.PlaneGeometry(28, 0.55).rotateX(-Math.PI / 2), orangeStripeMat);
          sideEdge.position.set(96, r.elevation + 0.10, cb.z + dz);
          group.add(sideEdge);
        }
        for (const dz of [-14, 14]) {
          this._addGlowingBulb(group, 110, r.elevation + 0.55, cb.z + dz, 0xf97316, 1.8, false, r.elevation);
        }
      }

      // Stacked ULD Air-Freight Containers & Crates staged neatly beside the Cargo Warehouse dock (leaving dock lane clear!)
      for (let i = 0; i < 4; i++) {
        const uld = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.9, 2.6), i % 2 === 0 ? uldMat : crateMat);
        uld.position.set(120.8, r.elevation + 0.95, 267 + i * 24);
        group.add(uld);
      }

      this.colliders.push({
        name: 'OCULUS INTL CARGO TERMINAL',
        box: new THREE.Box3(
          new THREE.Vector3(122, r.elevation, 264),
          new THREE.Vector3(146, r.elevation + 13, 342)
        )
      });
    } else if (this.currentMapMode !== 'military') {
      for (const hz of [42, 102]) {
        const hangar = new THREE.Mesh(new THREE.BoxGeometry(22, 11, 36), darkMat);
        hangar.position.set(132, r.elevation + 5.5, hz);
        group.add(hangar);

        const hangarRoof = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 36, 12, 1, false, 0, Math.PI), towerMat);
        hangarRoof.rotation.z = Math.PI / 2;
        hangarRoof.rotation.y = Math.PI / 2;
        hangarRoof.position.set(132, r.elevation + 11, hz);
        group.add(hangarRoof);

        this.colliders.push({
          name: 'HANGAR',
          box: new THREE.Box3(
            new THREE.Vector3(120, r.elevation, hz - 19),
            new THREE.Vector3(144, r.elevation + 22, hz + 19)
          )
        });
      }
    }

    // Dedicated Off-Taxiway Tow Tug Parking Spot (x = 74, z = -34, connected to parallel taxiway by a yellow spur!)
    const tugPad = new THREE.Mesh(new THREE.BoxGeometry(16, 0.36, 12), apronMat);
    tugPad.position.set(74, r.elevation - 0.14, -34);
    group.add(tugPad);

    const tugSpur = new THREE.Mesh(new THREE.PlaneGeometry(18, 0.55).rotateX(-Math.PI / 2), yellowLineMat);
    tugSpur.position.set(65, r.elevation + 0.095, -34);
    group.add(tugSpur);

    // Yellow painted stall box around the off-taxiway Tug Parking Spot
    for (const tz of [-39, -29]) {
      const sideLine = new THREE.Mesh(new THREE.PlaneGeometry(12, 0.35).rotateX(-Math.PI / 2), yellowLineMat);
      sideLine.position.set(74, r.elevation + 0.1, tz);
      group.add(sideLine);
    }
    const backLine = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 10).rotateX(-Math.PI / 2), yellowLineMat);
    backLine.position.set(80, r.elevation + 0.1, -34);
    group.add(backLine);

    // AI Aircraft Tow Tractor parked neatly in its dedicated off-taxiway Tug Spot!
    this.towTug = this._createTowTugMesh();
    this.towState.standbyPos.set(74, r.elevation, -34);
    this.towState.tugPos.copy(this.towState.standbyPos);
    this.towState.tugYaw = Math.PI * 0.5; // Facing West toward the yellow taxiway
    this.towTug.mesh.position.copy(this.towState.tugPos);
    this.towTug.mesh.rotation.y = this.towState.tugYaw;
    this.towTug.towbar.visible = false;
    this.mapGroup.add(this.towTug.mesh);

    this.mapGroup.add(group);
  }

  _getHazardChevronTexture() {
    if (this._chevronTex) return this._chevronTex;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#0f172a';
    for (let x = -64; x < 320; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 64);
      ctx.lineTo(x + 16, 64);
      ctx.lineTo(x + 36, 0);
      ctx.lineTo(x + 20, 0);
      ctx.closePath();
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    this._chevronTex = tex;
    return tex;
  }

  _createTowTugMesh() {
    // Realistic low-profile airport/military pushback tractor (TLD / Harlan style)
    const tug = new THREE.Group();
    const bodyYellow = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.34, metalness: 0.32 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.6 });
    const tireRubber = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.92 });
    const hubYellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4, metalness: 0.45 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.92, transparent: true, opacity: 0.82 });
    const hazardMat = new THREE.MeshStandardMaterial({ map: this._getHazardChevronTexture(), roughness: 0.45 });
    const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfefce8 });
    const taillightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });

    // 1. Wide, low-slung heavy steel ballast deck chassis
    const mainChassis = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.82, 4.4), bodyYellow);
    mainChassis.position.set(0, 0.78, 0);
    tug.add(mainChassis);

    // Sloped low-profile front & rear engine hoods (classic airport tug wedge ends!)
    const frontHood = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.58, 1.35), bodyYellow);
    frontHood.position.set(0, 0.68, -2.55);
    frontHood.rotation.x = 0.22;
    tug.add(frontHood);

    const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.62, 1.35), bodyYellow);
    rearDeck.position.set(0, 0.7, 2.55);
    rearDeck.rotation.x = -0.18;
    tug.add(rearDeck);

    // Engine radiator intake grille on front nose + rear exhaust vent
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.36, 0.14), darkSteel);
    grille.position.set(0, 0.65, -3.18);
    tug.add(grille);

    // Heavy black & yellow diagonal chevron safety bumpers (front & rear)
    for (const bz of [-3.22, 3.22]) {
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.98, 0.36, 0.28), hazardMat);
      bumper.position.set(0, 0.42, bz);
      tug.add(bumper);
    }

    // 2. Low-profile panoramic operator cab with angled windshield & roof rack
    const cabFrame = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.05, 2.15), darkSteel);
    cabFrame.position.set(0, 1.62, -0.35);
    tug.add(cabFrame);

    const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.76, 1.85), glassMat);
    cabGlass.position.set(0, 1.66, -0.35);
    tug.add(cabGlass);

    const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.16, 2.25), bodyYellow);
    cabRoof.position.set(0, 2.2, -0.35);
    tug.add(cabRoof);

    // Side safety handrails along rear deck
    for (const sx of [-1.32, 1.32]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.1, 6), darkSteel);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(sx, 1.42, 1.85);
      tug.add(rail);
    }

    // 3. LED Headlights (front), Red Taillights (rear) & Rotating Amber Roof Beacon
    for (const lx of [-0.95, 0.95]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.12), headlightMat);
      hl.position.set(lx, 0.76, -3.18);
      tug.add(hl);

      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.12), taillightMat);
      tl.position.set(lx, 0.76, 3.18);
      tug.add(tl);
    }

    const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.18, 10), darkSteel);
    beaconBase.position.set(0, 2.34, -0.35);
    tug.add(beaconBase);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), beaconMat);
    beacon.position.set(0, 2.52, -0.35);
    tug.add(beacon);

    // 4. Heavy wide-tread industrial airport tires with steering front knuckles & rolling hubs
    const tireGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.56, 18);
    tireGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.59, 12);
    hubGeo.rotateZ(Math.PI / 2);
    const lugGeo = new THREE.BoxGeometry(0.62, 0.14, 0.14);

    const wheels = [];
    const frontSteerPivots = [];
    for (const [wx, wz, isFront] of [[-1.46, -1.7, true], [1.46, -1.7, true], [-1.46, 1.7, false], [1.46, 1.7, false]]) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wx, 0.62, wz);
      const rollGroup = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireRubber);
      const hub = new THREE.Mesh(hubGeo, hubYellow);
      const lug = new THREE.Mesh(lugGeo, darkSteel);
      lug.position.y = 0.22;
      rollGroup.add(tire, hub, lug);
      steerPivot.add(rollGroup);
      tug.add(steerPivot);
      wheels.push(rollGroup);
      if (isFront) frontSteerPivots.push(steerPivot);
    }

    // 5. Realistic articulated yellow airport towbar pivoted at rear hitch pin (z = 3.2)
    const towbar = new THREE.Group();
    towbar.position.set(0, 0, 3.2);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 5.0, 10), bodyYellow);
    pole.rotation.x = Math.PI / 2;
    pole.position.set(0, 0.58, 2.5);
    towbar.add(pole);

    // Hitch clevis jaws at tip (attaches to aircraft nose gear)
    const clevis = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.24, 0.45), darkSteel);
    clevis.position.set(0, 0.58, 5.0);
    towbar.add(clevis);

    // Small twin transport wheels on the towbar
    const casterGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.14, 10);
    casterGeo.rotateZ(Math.PI / 2);
    for (const cx of [-0.36, 0.36]) {
      const cw = new THREE.Mesh(casterGeo, tireRubber);
      cw.position.set(cx, 0.32, 2.2);
      towbar.add(cw);
    }
    tug.add(towbar);

    return { mesh: tug, beacon, towbar, wheels, frontSteerPivots };
  }

  _lerpAngle(a, b, t) {
    let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    return a + diff * t;
  }

  _angleDiff(a, b) {
    return ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  }

  _spinTugWheels(signedDist, steerAngle = 0) {
    if (!this.towTug) return;
    const dAngle = -signedDist / 0.62;
    for (const w of this.towTug.wheels || []) {
      w.rotation.x += dAngle;
    }
    const clampedSteer = THREE.MathUtils.clamp(steerAngle, -0.52, 0.52);
    for (const p of this.towTug.frontSteerPivots || []) {
      p.rotation.y = THREE.MathUtils.lerp(p.rotation.y, clampedSteer, 0.25);
    }
  }

  _aimTowbarAtNose(noseX, noseZ) {
    if (!this.towTug) return;
    const st = this.towState;
    const rearSin = Math.sin(st.tugYaw);
    const rearCos = Math.cos(st.tugYaw);
    // Hitch pin world position (local z = +3.2)
    const hitchX = st.tugPos.x + rearSin * 3.2;
    const hitchZ = st.tugPos.z + rearCos * 3.2;
    const dx = noseX - hitchX;
    const dz = noseZ - hitchZ;
    const worldAngle = Math.atan2(dx, dz);
    const localAngle = THREE.MathUtils.clamp(this._angleDiff(st.tugYaw, worldAngle), -0.9, 0.9);
    this.towTug.towbar.rotation.y = localAngle;
  }

  canPushBackToBay(physics, aircraftId) {
    if (!physics || !physics.onGround || physics.speed > 14 || this.towState.active) return null;
    if (physics.position.x < 42 || physics.position.x > 76) return null;
    const bay = this.getBayForAircraft(aircraftId);
    if (!bay) return null;
    if (Math.abs(physics.position.z - bay.z) <= 58) {
      return bay;
    }
    return null;
  }

  startTowToTaxiway(physics, onComplete) {
    if (!this.towTug || !physics.onGround) return false;
    const elev = this.runway.elevation;
    const taxiCenterX = 56; // yellow parallel taxiway centerline
    const bayZ = physics.position.z;
    const hookX = Math.max(this.towState.targetTaxiX + 2, physics.position.x - 10.8);

    this.towState.active = true;
    this.towState.mode = 'OUT';
    this.towState.phase = 'APPROACH';
    this.towState.speed = 0;
    this.towState.pauseTimer = 0;
    this.towState.targetBay = null;
    this.towState.onComplete = onComplete;
    // 1) Drive forward West out of Tug Stall onto yellow taxiway (x=56)
    // 2) Drive forward South down yellow taxiway to bayZ
    // 3) Pull slightly West to straighten cab facing West, then REVERSE slowly East along bay yellow line to nose gear!
    this.towState.waypoints = [
      { pos: new THREE.Vector3(taxiCenterX, elev, this.towState.tugPos.z), reverse: false, maxSpeed: 9.5 },
      { pos: new THREE.Vector3(taxiCenterX, elev, bayZ), reverse: false, maxSpeed: 10.5 },
      { pos: new THREE.Vector3(taxiCenterX - 3.5, elev, bayZ), reverse: false, maxSpeed: 5.5 },
      { pos: new THREE.Vector3(hookX, elev, bayZ), reverse: true, maxSpeed: 4.5 }
    ];
    return true;
  }

  startPushBackToBay(physics, aircraftId, onComplete) {
    if (!this.towTug || !physics.onGround) return false;
    const bay = this.getBayForAircraft(aircraftId);
    if (!bay) return false;
    const elev = this.runway.elevation;
    const taxiCenterX = 56;

    this.towState.active = true;
    this.towState.mode = 'IN';
    this.towState.phase = 'APPROACH';
    this.towState.subPhase = 'ALIGN';
    this.towState.speed = 0;
    this.towState.pauseTimer = 0;
    this.towState.targetBay = bay;
    this.towState.onComplete = onComplete;

    // Approach aircraft's actual nose gear along yellow taxiway, then reverse gently into hookup position
    const fwdX = -Math.sin(physics.yaw);
    const fwdZ = -Math.cos(physics.yaw);
    const hookX = physics.position.x + fwdX * 10.8;
    const hookZ = physics.position.z + fwdZ * 10.8;
    const preHookX = physics.position.x + fwdX * 16.0;
    const preHookZ = physics.position.z + fwdZ * 16.0;

    this.towState.waypoints = [
      { pos: new THREE.Vector3(taxiCenterX, elev, this.towState.tugPos.z), reverse: false, maxSpeed: 9.5 },
      { pos: new THREE.Vector3(taxiCenterX, elev, preHookZ), reverse: false, maxSpeed: 10.5 },
      { pos: new THREE.Vector3(preHookX, elev, preHookZ), reverse: false, maxSpeed: 6.0 },
      { pos: new THREE.Vector3(hookX, elev, hookZ), reverse: true, maxSpeed: 3.8 }
    ];
    return true;
  }

  _advanceTugWaypoints(dt, defaultSpeed) {
    const st = this.towState;
    if (st.waypoints.length === 0) return true;
    const wp = st.waypoints[0];
    const target = wp.pos || wp;
    const isReverse = !!wp.reverse;
    const maxSpd = wp.maxSpeed || defaultSpeed;

    const dx = target.x - st.tugPos.x;
    const dz = target.z - st.tugPos.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 0.75) {
      st.tugPos.x = target.x;
      st.tugPos.z = target.z;
      st.waypoints.shift();
      // Gently decelerate when transitioning between forward & reverse gears
      if (st.waypoints.length === 0 || !!st.waypoints[0].reverse !== isReverse) {
        st.speed *= 0.2;
      }
      return st.waypoints.length === 0;
    }

    // Travel heading; when reversing, cab faces opposite the travel direction!
    const travelYaw = Math.atan2(-dx, -dz);
    const desiredYaw = isReverse ? (travelYaw + Math.PI) : travelYaw;
    const yawErr = this._angleDiff(st.tugYaw, desiredYaw);

    // Smooth Ackermann steering rate + slow down around tight turns & before stops
    const turnRate = isReverse ? 2.1 : 2.6;
    const maxTurn = turnRate * dt;
    st.tugYaw += THREE.MathUtils.clamp(yawErr, -maxTurn, maxTurn);

    const turnFactor = Math.max(0.28, 1 - Math.abs(yawErr) * 0.65);
    const isFinalOrGearSwitch = st.waypoints.length === 1 || !!st.waypoints[1]?.reverse !== isReverse;
    const brakeFactor = isFinalOrGearSwitch ? Math.min(1, Math.max(0.22, dist / 7.5)) : 1;
    const targetSpd = maxSpd * turnFactor * brakeFactor;

    const accel = targetSpd > st.speed ? 4.8 : 7.5;
    st.speed += Math.sign(targetSpd - st.speed) * Math.min(Math.abs(targetSpd - st.speed), accel * dt);

    const step = Math.min(dist, st.speed * dt);
    st.tugPos.x += (dx / dist) * step;
    st.tugPos.z += (dz / dist) * step;

    this._spinTugWheels(isReverse ? -step : step, yawErr * (isReverse ? -0.9 : 0.9));
    return false;
  }

  _queueTugReturnToStall(elev) {
    const st = this.towState;
    st.phase = 'RETURN';
    st.speed = 0;
    // Follow yellow lines: West to parallel taxiway (x=56) -> North to z=-34 -> pull slightly West -> REVERSE East into Tug Stall facing West!
    st.waypoints = [
      { pos: new THREE.Vector3(56, elev, st.tugPos.z), reverse: false, maxSpeed: 8.5 },
      { pos: new THREE.Vector3(56, elev, st.standbyPos.z), reverse: false, maxSpeed: 10.0 },
      { pos: new THREE.Vector3(52, elev, st.standbyPos.z), reverse: false, maxSpeed: 5.0 },
      { pos: st.standbyPos.clone(), reverse: true, maxSpeed: 4.2 }
    ];
  }

  _updateTowTug(dt, physics, timeSec) {
    if (!this.towTug) return;

    // Pulse rooftop amber beacon when active
    const blink = this.towState.active ? (Math.sin(timeSec * 16) > 0 ? 1.3 : 0.4) : 0.7;
    this.towTug.beacon.scale.setScalar(blink);

    if (!this.towState.active || !physics) return;
    const st = this.towState;
    const elev = this.runway.elevation;

    if (st.phase === 'APPROACH') {
      const arrived = this._advanceTugWaypoints(dt, 10);
      if (arrived) {
        st.speed = 0;
        st.pauseTimer = 0.85; // Realistic ground-crew towbar hookup pause!
        st.phase = 'HOOKING';
      }
    } else if (st.phase === 'HOOKING') {
      // Smoothly align tug cab with aircraft nose & lock towbar clevis
      const desiredYaw = physics.yaw;
      st.tugYaw = this._lerpAngle(st.tugYaw, desiredYaw, 1 - Math.exp(-6 * dt));
      const noseX = physics.position.x - Math.sin(physics.yaw) * 2.6;
      const noseZ = physics.position.z - Math.cos(physics.yaw) * 2.6;
      this.towTug.towbar.visible = true;
      this._aimTowbarAtNose(noseX, noseZ);
      this._spinTugWheels(0, 0);

      st.pauseTimer -= dt;
      if (st.pauseTimer <= 0) {
        st.phase = 'TOWING';
        st.speed = 0;
      }
    } else if (st.phase === 'TOWING') {
      physics.speed = 0;
      physics.throttle = 0;
      physics.roll = 0;
      physics.pitch = 0;

      if (st.mode === 'IN' && st.targetBay) {
        // REALISTIC PUSHBACK INTO HANGAR / BAY (Ackermann curved steering — NEVER slides sideways!)
        const bay = st.targetBay;
        const alignX = 66; // Staging point on the bay's yellow lead-in line

        if (st.subPhase === 'ALIGN') {
          const dx = alignX - physics.position.x;
          const dz = bay.z - physics.position.z;
          const distToAlign = Math.hypot(dx, dz);
          const yawToWest = this._angleDiff(physics.yaw, Math.PI * 0.5);

          if (distToAlign < 1.2 && Math.abs(yawToWest) < 0.06) {
            physics.position.z = bay.z;
            physics.yaw = Math.PI * 0.5;
            st.subPhase = 'PUSH';
            st.speed *= 0.4;
          } else {
            // Drive smoothly along aircraft's own heading (forward or reverse) while steering toward the lead-in line!
            const maxAlignSpd = 5.2;
            const brake = Math.min(1, Math.max(0.32, distToAlign / 8));
            const targetSpd = maxAlignSpd * brake;
            st.speed += (targetSpd - st.speed) * Math.min(1, 4.5 * dt);

            const fwdX = -Math.sin(physics.yaw);
            const fwdZ = -Math.cos(physics.yaw);
            const dot = dx * fwdX + dz * fwdZ;
            const pushDir = dot >= 0 ? 1 : -1; // +1 forward pull, -1 reverse push

            const moveYaw = Math.atan2(-dx, -dz);
            const desiredAcYaw = distToAlign > 3.5
              ? (pushDir > 0 ? moveYaw : moveYaw + Math.PI)
              : Math.PI * 0.5;
            const err = this._angleDiff(physics.yaw, desiredAcYaw);
            const steerRate = THREE.MathUtils.clamp(err * 1.4, -0.85, 0.85);
            physics.yaw += steerRate * dt;

            const step = Math.min(distToAlign, st.speed * dt);
            const nfX = -Math.sin(physics.yaw);
            const nfZ = -Math.cos(physics.yaw);
            physics.position.x += nfX * pushDir * step;
            physics.position.z += nfZ * pushDir * step;

            // Position tug ahead of aircraft nose & articulate towbar naturally
            const noseX = physics.position.x + nfX * 2.6;
            const noseZ = physics.position.z + nfZ * 2.6;
            const targetTugX = physics.position.x + nfX * 10.8;
            const targetTugZ = physics.position.z + nfZ * 10.8;
            st.tugPos.x = THREE.MathUtils.lerp(st.tugPos.x, targetTugX, 1 - Math.exp(-8 * dt));
            st.tugPos.z = THREE.MathUtils.lerp(st.tugPos.z, targetTugZ, 1 - Math.exp(-8 * dt));
            st.tugYaw = this._lerpAngle(st.tugYaw, physics.yaw + steerRate * 0.35, 1 - Math.exp(-7 * dt));
            this._aimTowbarAtNose(noseX, noseZ);
            this._spinTugWheels(pushDir * step, steerRate * 0.5);
          }
        } else {
          // Sub-phase PUSH: Straight tail-first pushback East along bay's yellow lead-in line!
          const remX = bay.x - physics.position.x;
          if (remX > 0.35) {
            const targetSpd = 5.4 * Math.min(1, Math.max(0.2, remX / 8.0));
            st.speed += (targetSpd - st.speed) * Math.min(1, 4.0 * dt);
            const step = Math.min(remX, st.speed * dt);

            physics.position.x += step;
            physics.position.z = THREE.MathUtils.lerp(physics.position.z, bay.z, 1 - Math.exp(-5 * dt));
            physics.yaw = this._lerpAngle(physics.yaw, Math.PI * 0.5, 1 - Math.exp(-5 * dt));

            st.tugPos.set(physics.position.x - 10.8, elev, physics.position.z);
            st.tugYaw = Math.PI * 0.5;
            this._aimTowbarAtNose(physics.position.x - 2.6, physics.position.z);
            this._spinTugWheels(-step, 0); // Reversing East!
          } else {
            physics.position.set(bay.x, elev + physics.gearHeight, bay.z);
            physics.yaw = Math.PI * 0.5;
            physics.parkedBay = bay.id;
            st.speed = 0;
            st.pauseTimer = 0.75; // Realistic towbar disconnect pause!
            st.phase = 'UNHOOKING';
          }
        }
      } else {
        // PULLING AIRCRAFT OUT OF HANGAR (forward West at realistic tow speed, braking smoothly at x = 70!)
        physics.parkedBay = null;
        const remX = physics.position.x - st.targetTaxiX;

        if (remX > 0.35) {
          const targetSpd = 6.2 * Math.min(1, Math.max(0.2, remX / 9.0));
          st.speed += (targetSpd - st.speed) * Math.min(1, 3.8 * dt);
          const step = Math.min(remX, st.speed * dt);

          physics.position.x -= step;
          physics.yaw = this._lerpAngle(physics.yaw, Math.PI * 0.5, 1 - Math.exp(-4 * dt));
          st.tugPos.set(physics.position.x - 10.8, elev, physics.position.z);
          st.tugYaw = Math.PI * 0.5;
          this._aimTowbarAtNose(physics.position.x - 2.6, physics.position.z);
          this._spinTugWheels(step, 0); // Driving forward West!
        } else {
          physics.position.x = st.targetTaxiX;
          physics.yaw = Math.PI * 0.5;
          st.speed = 0;
          st.pauseTimer = 0.75; // Realistic towbar disconnect pause!
          st.phase = 'UNHOOKING';
        }
      }
    } else if (st.phase === 'UNHOOKING') {
      this._spinTugWheels(0, 0);
      st.pauseTimer -= dt;
      if (st.pauseTimer <= 0) {
        this.towTug.towbar.visible = false;
        this.towTug.towbar.rotation.y = 0;
        const cb = st.onComplete;
        const bay = st.targetBay;
        st.onComplete = null;
        this._queueTugReturnToStall(elev);
        cb?.(bay);
      }
    } else if (st.phase === 'RETURN') {
      const arrived = this._advanceTugWaypoints(dt, 9.5);
      if (arrived) {
        st.tugPos.copy(st.standbyPos);
        st.tugYaw = Math.PI * 0.5; // Reversed cleanly into stall, facing West ready for next call!
        st.speed = 0;
        this._spinTugWheels(0, 0);
        st.phase = 'IDLE';
        st.active = false;
      }
    }

    this.towTug.mesh.position.copy(st.tugPos);
    this.towTug.mesh.rotation.y = st.tugYaw;
  }

  // Regional Island Airport (for Commercial Mode's 4-airport network)
  _buildRegionalAirport(r) {
    const len = Math.abs(r.zStart - r.zEnd);
    const centerZ = (r.zStart + r.zEnd) * 0.5;
    const group = new THREE.Group();

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(196, r.elevation + 6, len + 112),
      new THREE.MeshStandardMaterial({ color: 0x3f6e52, roughness: 0.9 })
    );
    base.position.set(r.x + 36, (r.elevation - 6) * 0.5, centerZ + 18);
    group.add(base);

    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(r.width, 0.4, len),
      [
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 }),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 }),
        new THREE.MeshStandardMaterial({ map: this._getRunwayTexture(), roughness: 0.84, metalness: 0.06 }),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 }),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 }),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 })
      ]
    );
    strip.position.set(r.x, r.elevation - 0.12, centerZ);
    group.add(strip);

    // Regional airport grounded compact runway edge & threshold lights
    for (let z = r.zEnd; z <= r.zStart; z += 36) {
      const hex = Math.abs(z - r.zStart) < 20 ? 0x22c55e : (Math.abs(z - r.zEnd) < 20 ? 0xef4444 : 0xfef08a);
      for (const sx of [-r.width * 0.5 - 1.5, r.width * 0.5 + 1.5]) {
        this._addGlowingBulb(group, r.x + sx, r.elevation + 0.42, z, hex, 1.9, false, r.elevation);
      }
    }

    // Modern airport terminal, parallel taxiway, GSE road & control tower (conservative expansion)
    const termMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.85 });
    const regTaxiMat = new THREE.MeshStandardMaterial({ color: 0x263449, roughness: 0.88, metalness: 0.05 });
    const regGseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.88, metalness: 0.05 });
    const apronMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85, metalness: 0.06 });
    const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const whiteLineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

    // Parallel taxiway at r.x + 38 + 3 connectors to runway
    const pTaxi = new THREE.Mesh(new THREE.BoxGeometry(14, 0.36, 260), regTaxiMat);
    pTaxi.position.set(r.x + 38, r.elevation - 0.14, centerZ + 12);
    const pTaxiLine = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 252).rotateX(-Math.PI / 2), yellowLineMat);
    pTaxiLine.position.set(r.x + 38, r.elevation + 0.09, centerZ + 12);
    group.add(pTaxi, pTaxiLine);
    for (const dz of [-92, 0, 108]) {
      const conn = new THREE.Mesh(new THREE.BoxGeometry(28, 0.36, 14), regTaxiMat);
      conn.position.set(r.x + 24, r.elevation - 0.14, centerZ + dz);
      const connL = new THREE.Mesh(new THREE.PlaneGeometry(26, 0.55).rotateX(-Math.PI / 2), yellowLineMat);
      connL.position.set(r.x + 24, r.elevation + 0.09, centerZ + dz);
      group.add(conn, connL);
    }

    // Dedicated GSE Service Road next to regional parallel taxiway (r.x + 48)
    const regGseRoad = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.38, 224), regGseMat);
    regGseRoad.position.set(r.x + 48, r.elevation - 0.125, centerZ + 18);
    group.add(regGseRoad);
    for (let dz = -86; dz <= 122; dz += 7.5) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 3.2).rotateX(-Math.PI / 2), whiteLineMat);
      dash.position.set(r.x + 48, r.elevation + 0.102, centerZ + dz);
      group.add(dash);
    }

    // Passenger apron & 2 gates
    const paxApron = new THREE.Mesh(new THREE.BoxGeometry(36, 0.36, 92), apronMat);
    paxApron.position.set(r.x + 68, r.elevation - 0.13, centerZ - 14);
    group.add(paxApron);
    for (const [gi, gz] of [centerZ - 36, centerZ + 8].entries()) {
      const lead = new THREE.Mesh(new THREE.PlaneGeometry(28, 0.55).rotateX(-Math.PI / 2), yellowLineMat);
      lead.position.set(r.x + 56, r.elevation + 0.095, gz);
      group.add(lead);
      this.parkingBays.push({
        id: `${r.id} GATE ${gi + 1}`,
        x: r.x + 68,
        z: gz,
        radius: 16,
        airportId: r.id
      });
    }

    const terminal = new THREE.Mesh(new THREE.BoxGeometry(18, 9, 76), termMat);
    terminal.position.set(r.x + 95, r.elevation + 4.5, centerZ - 14);
    group.add(terminal);

    const termGlass = new THREE.Mesh(new THREE.BoxGeometry(18.4, 4, 70), glassMat);
    termGlass.position.set(r.x + 95, r.elevation + 5.5, centerZ - 14);
    group.add(termGlass);

    const tower = new THREE.Mesh(new THREE.BoxGeometry(7, 22, 7), termMat);
    tower.position.set(r.x + 95, r.elevation + 11, centerZ - 64);
    group.add(tower);

    const cab = new THREE.Mesh(new THREE.CylinderGeometry(6, 4.5, 4.5, 8), glassMat);
    cab.position.set(r.x + 95, r.elevation + 24, centerZ - 64);
    group.add(cab);

    this.colliders.push({
      name: `${r.id} TERMINAL`,
      box: new THREE.Box3(
        new THREE.Vector3(r.x + 85, r.elevation, centerZ - 54),
        new THREE.Vector3(r.x + 105, r.elevation + 11, centerZ + 26)
      )
    });

    // Regional GSE Staging Pad between Terminal & Cargo Area
    const regGsePad = new THREE.Mesh(new THREE.BoxGeometry(34, 0.36, 26), apronMat);
    regGsePad.position.set(r.x + 68, r.elevation - 0.13, centerZ + 46);
    group.add(regGsePad);

    // Dedicated Cargo Parking Area at EVERY Regional Airport (to the left/South of Main Terminal!)
    const cargoZ = centerZ + 90;
    const orangeLineMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    const cargoWallMat = new THREE.MeshStandardMaterial({ map: this._getCorrugatedTexture('#475569'), roughness: 0.72 });
    const cargoTrimMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45 });
    const uldMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.38, metalness: 0.55 });
    const crateMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.72 });

    const regCargoApron = new THREE.Mesh(new THREE.BoxGeometry(38, 0.36, 52), apronMat);
    regCargoApron.position.set(r.x + 68, r.elevation - 0.12, cargoZ);
    const regLeadLine = new THREE.Mesh(new THREE.PlaneGeometry(34, 0.65).rotateX(-Math.PI / 2), yellowLineMat);
    regLeadLine.position.set(r.x + 56, r.elevation + 0.09, cargoZ);
    const regStopBar = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 11).rotateX(-Math.PI / 2), orangeLineMat);
    regStopBar.position.set(r.x + 76, r.elevation + 0.09, cargoZ);
    group.add(regCargoApron, regLeadLine, regStopBar);

    for (const dz of [-16, 16]) {
      const sideEdge = new THREE.Mesh(new THREE.PlaneGeometry(26, 0.55).rotateX(-Math.PI / 2), orangeLineMat);
      sideEdge.position.set(r.x + 68, r.elevation + 0.09, cargoZ + dz);
      group.add(sideEdge);
      this._addGlowingBulb(group, r.x + 80, r.elevation + 0.52, cargoZ + dz * 0.85, 0xf97316, 1.8, false, r.elevation);
    }

    // Regional Cargo Warehouse & Loading Dock behind the Cargo Bay
    const regWh = new THREE.Mesh(new THREE.BoxGeometry(16, 9.5, 40), cargoWallMat);
    regWh.position.set(r.x + 95, r.elevation + 4.75, cargoZ);
    const regTrim = new THREE.Mesh(new THREE.BoxGeometry(16.5, 1.5, 40.5), cargoTrimMat);
    regTrim.position.set(r.x + 95, r.elevation + 8.9, cargoZ);
    group.add(regWh, regTrim);

    // Glowing "CARGO" sign facing the runway
    const cSignCanvas = document.createElement('canvas');
    cSignCanvas.width = 256; cSignCanvas.height = 80;
    const cCtx = cSignCanvas.getContext('2d');
    cCtx.fillStyle = '#0f172a'; cCtx.fillRect(0, 0, 256, 80);
    cCtx.strokeStyle = '#f97316'; cCtx.lineWidth = 6; cCtx.strokeRect(4, 4, 248, 72);
    cCtx.fillStyle = '#facc15'; cCtx.font = 'bold 42px Consolas, monospace';
    cCtx.textAlign = 'center'; cCtx.textBaseline = 'middle';
    cCtx.fillText('CARGO', 128, 42);
    const cSignTex = new THREE.CanvasTexture(cSignCanvas);
    cSignTex.colorSpace = THREE.SRGBColorSpace;
    const cSign = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 2.6), new THREE.MeshBasicMaterial({ map: cSignTex }));
    cSign.rotation.y = -Math.PI / 2;
    cSign.position.set(r.x + 86.8, r.elevation + 8.5, cargoZ);
    group.add(cSign);

    for (let i = 0; i < 3; i++) {
      const uld = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.9, 2.6), i % 2 === 0 ? uldMat : crateMat);
      uld.position.set(r.x + 84.5, r.elevation + 0.95, cargoZ - 11 + i * 11);
      group.add(uld);
    }

    this.parkingBays.push({
      id: `${r.id} CARGO`,
      x: r.x + 68,
      z: cargoZ,
      radius: 17,
      isCargo: true,
      airportId: r.id
    });

    this.colliders.push({
      name: `${r.id} CARGO WAREHOUSE`,
      box: new THREE.Box3(
        new THREE.Vector3(r.x + 86, r.elevation, cargoZ - 21),
        new THREE.Vector3(r.x + 104, r.elevation + 11, cargoZ + 21)
      )
    });

    this.mapGroup.add(group);
  }

  // Commercial Mode: 6 Live AI Airliners arriving, departing & cruising between the 4 airports!
  _buildCommercialTraffic() {
    const routes = [
      { from: this.airports[0], to: this.airports[1], alt: 165, speed: 68, t: 0.12 },
      { from: this.airports[1], to: this.airports[2], alt: 195, speed: 74, t: 0.45 },
      { from: this.airports[2], to: this.airports[0], alt: 150, speed: 66, t: 0.78 },
      { from: this.airports[0], to: this.airports[3], alt: 175, speed: 70, t: 0.28 },
      { from: this.airports[3], to: this.airports[1], alt: 230, speed: 82, t: 0.62 },
      { from: this.airports[2], to: this.airports[3], alt: 210, speed: 76, t: 0.88 }
    ];

    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.35 });
    const blueMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.3, metalness: 0.4 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.45 });

    for (const rt of routes) {
      const jet = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 13, 12), whiteMat);
      body.rotation.x = Math.PI / 2;
      jet.add(body);

      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.8, 12), whiteMat);
      nose.rotation.x = -Math.PI / 2;
      nose.position.z = -7.9;
      jet.add(nose);

      const wings = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.22, 2.4), wingMat);
      wings.position.set(0, -0.2, 0.4);
      jet.add(wings);

      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3.4, 2.2), blueMat);
      tail.position.set(0, 1.9, 5.6);
      jet.add(tail);

      // Wingtip nav strobes
      const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.35, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      strobe.position.set(0, 3.6, 5.6);
      jet.add(strobe);

      this.mapGroup.add(jet);
      this.aiTraffic.push({ mesh: jet, ...rt, progress: rt.t });
    }
  }

  // Military Mode: Afghanistan-style arid desert & Hindu Kush mountain terrain + Northern Bay & Naval Yard!
  _buildMilitaryMainlandAndBay() {
    const elev = this.runway.elevation;
    const group = new THREE.Group();

    // Sculpted high-resolution Afghanistan desert terrain (z from -1050 south to +8200, x from -7800 to +7800)
    const landW = 15600;
    const landLen = 9250;
    const landCenterZ = (-1050 + 8200) * 0.5;

    // Solid bedrock skirt beneath the terrain so coastlines & edges never show gaps
    const skirtGeo = new THREE.BoxGeometry(landW, elev + 6, landLen);
    const skirtMat = new THREE.MeshStandardMaterial({ color: 0x7a6248, roughness: 0.96, metalness: 0.02 });
    const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    skirtMesh.position.set(0, (elev - 6) * 0.5 - 0.35, landCenterZ);
    group.add(skirtMesh);

    const segX = 180;
    const segZ = 130;
    const terrainGeo = new THREE.PlaneGeometry(landW, landLen, segX, segZ);
    terrainGeo.rotateX(-Math.PI / 2);

    const pos = terrainGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cSand = new THREE.Color(0xc4a47a);      // Warm dusty Afghan desert floor
    const cWadi = new THREE.Color(0xd7be98);      // Pale windblown sand & dry wadis
    const cClay = new THREE.Color(0x9d7752);      // Sun-baked ochre/terracotta foothills
    const cRock = new THREE.Color(0x6b5a4b);      // Rugged dark sandstone/slate ridges
    const cPeak = new THREE.Color(0xb8afa3);      // High arid limestone/granite mountain peaks
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wz = pos.getZ(i) + landCenterZ;
      const wy = this._getMilitaryTerrainHeight(wx, wz) - 0.16;
      pos.setY(i, wy);

      // Compute approximate local slope for realistic rock stratification
      const hDx = this._getMilitaryTerrainHeight(wx + 24, wz) - this._getMilitaryTerrainHeight(wx - 24, wz);
      const hDz = this._getMilitaryTerrainHeight(wx, wz + 24) - this._getMilitaryTerrainHeight(wx, wz - 24);
      const slope = Math.min(1, Math.hypot(hDx, hDz) / 36);
      const relH = Math.max(0, wy - elev);
      const patch = fbm(wx * 0.0022 + 3.7, wz * 0.0022 - 1.9);

      if (relH < 8) {
        tmpCol.copy(cSand).lerp(cWadi, patch * 0.55);
      } else if (relH < 55) {
        const t = (relH - 8) / 47;
        tmpCol.copy(cSand).lerp(cClay, t * 0.85 + patch * 0.15);
      } else if (relH < 155) {
        const t = (relH - 55) / 100;
        tmpCol.copy(cClay).lerp(cRock, t * 0.8 + slope * 0.35);
      } else {
        const t = Math.min(1, (relH - 155) / 95);
        tmpCol.copy(cRock).lerp(cPeak, t * 0.78);
      }

      // Exposed rock on steeper canyon/mountain faces
      if (slope > 0.25) {
        tmpCol.lerp(cRock, Math.min(0.75, (slope - 0.25) * 1.1));
      }

      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }

    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();

    const landMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.03
    });
    const landMesh = new THREE.Mesh(terrainGeo, landMat);
    landMesh.position.set(0, 0, landCenterZ);
    group.add(landMesh);

    // Scattered arid desert rock outcrops & sandstone boulders for low-altitude scale
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x7c6752, roughness: 0.92, flatShading: true });
    const rockSpecs = [];
    for (let i = 0; i < 160; i++) {
      const ang = i * 2.39996; // Golden angle distribution
      const dist = 480 + (i / 160) * 6800;
      const rx = Math.cos(ang) * dist;
      const rz = Math.sin(ang) * dist + 1800;
      if (rz < -920 || rz > 7600 || Math.abs(rx) > 7200) continue;
      if (Math.abs(rx - 30) < 340 && Math.abs(rz) < 600) continue; // Keep AFB & approaches clear
      const ry = this._getMilitaryTerrainHeight(rx, rz);
      rockSpecs.push({ x: rx, y: ry, z: rz, s: 7 + (i % 7) * 3.2, sy: 0.45 + (i % 4) * 0.16, rot: i * 1.1 });
    }
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockSpecs.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < rockSpecs.length; i++) {
      const rs = rockSpecs[i];
      dummy.position.set(rs.x, rs.y + rs.s * rs.sy * 0.35, rs.z);
      dummy.scale.set(rs.s, rs.s * rs.sy, rs.s * 0.85);
      dummy.rotation.set(0, rs.rot, 0);
      dummy.updateMatrix();
      rockInst.setMatrixAt(i, dummy.matrix);
    }
    rockInst.instanceMatrix.needsUpdate = true;
    group.add(rockInst);

    // Concrete coastline seawall along the Northern Bay edge (z = -1050)
    const seawallMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 });
    const seawall = new THREE.Mesh(new THREE.BoxGeometry(15600, elev + 2, 16), seawallMat);
    seawall.position.set(0, elev * 0.5 - 0.5, -1050);
    group.add(seawall);

    // Tactical dirt supply road from airbase north to Naval Yard
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x6f5a42, roughness: 0.95 });
    const mainRoad = new THREE.Mesh(new THREE.PlaneGeometry(20, 920), roadMat);
    mainRoad.rotation.x = -Math.PI / 2;
    mainRoad.position.set(160, elev - 0.04, -580);
    group.add(mainRoad);

    // -----------------------------------------
    // NAVAL YARD AT THE NORTHERN BAY (z ≈ -1050 to -1460)
    // -----------------------------------------
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 });
    const craneMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.45 });
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.55 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.45, metalness: 0.35 });

    // Paved Naval Yard Quay Apron
    const quay = new THREE.Mesh(new THREE.BoxGeometry(720, 0.5, 160), concreteMat);
    quay.position.set(40, elev - 0.1, -980);
    group.add(quay);

    // 3 Long Naval Piers jutting north into the Bay
    for (const px of [-180, 40, 260]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(28, 7, 260), concreteMat);
      pier.position.set(px, 3.5, -1180);
      group.add(pier);

      // Shipyard Gantry Crane on each pier
      const craneLegs = new THREE.Mesh(new THREE.BoxGeometry(16, 26, 10), craneMat);
      craneLegs.position.set(px, 19, -1120);
      group.add(craneLegs);

      const craneBoom = new THREE.Mesh(new THREE.BoxGeometry(6, 4.5, 42), craneMat);
      craneBoom.position.set(px, 33, -1135);
      group.add(craneBoom);

      this.colliders.push({
        name: 'NAVAL YARD CRANE',
        box: new THREE.Box3(
          new THREE.Vector3(px - 9, 6, -1158),
          new THREE.Vector3(px + 9, 36, -1108)
        )
      });
    }

    // Naval Yard Warehouses & Fuel Storage Tanks along quay
    for (const wx of [-220, -110, 190]) {
      const wh = new THREE.Mesh(new THREE.BoxGeometry(52, 16, 34), hullMat);
      wh.position.set(wx, elev + 8, -960);
      group.add(wh);
      this.colliders.push({
        name: 'NAVAL WAREHOUSE',
        box: new THREE.Box3(
          new THREE.Vector3(wx - 27, elev, -978),
          new THREE.Vector3(wx + 27, elev + 17, -942)
        )
      });
    }
    for (const tx of [280, 325, 370]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 14, 16), tankMat);
      tank.position.set(tx, elev + 7, -965);
      group.add(tank);
    }

    // Docked Aircraft Carrier moored beside Center Pier (x = -35, z = -1230)
    const carrier = new THREE.Group();
    const cHull = new THREE.Mesh(new THREE.BoxGeometry(36, 13, 195), hullMat);
    cHull.position.y = 5.5;
    carrier.add(cHull);
    const cDeck = new THREE.Mesh(new THREE.BoxGeometry(48, 1.5, 205), deckMat);
    cDeck.position.y = 12.5;
    carrier.add(cDeck);
    const cStripe = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 185), new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
    cStripe.rotation.x = -Math.PI / 2;
    cStripe.position.set(-4, 13.35, 0);
    carrier.add(cStripe);
    const cIsland = new THREE.Mesh(new THREE.BoxGeometry(9, 18, 28), hullMat);
    cIsland.position.set(17, 21.5, -18);
    carrier.add(cIsland);
    carrier.position.set(-38, 0, -1240);
    group.add(carrier);
    this.colliders.push({
      name: 'AIRCRAFT CARRIER',
      box: new THREE.Box3(
        new THREE.Vector3(-64, 0, -1345),
        new THREE.Vector3(-12, 31, -1135)
      )
    });

    // Two Naval Destroyers moored & anchored in the Bay
    for (const [dx, dz, ry] of [[150, -1250, 0], [-290, -1360, 0.35]]) {
      const ship = new THREE.Group();
      const sHull = new THREE.Mesh(new THREE.BoxGeometry(16, 8, 96), hullMat);
      sHull.position.y = 3.5;
      ship.add(sHull);
      const sBow = new THREE.Mesh(new THREE.ConeGeometry(8.5, 24, 4), hullMat);
      sBow.rotation.x = -Math.PI / 2;
      sBow.rotation.y = Math.PI / 4;
      sBow.position.set(0, 3.5, -58);
      ship.add(sBow);
      const sBridge = new THREE.Mesh(new THREE.BoxGeometry(11, 13, 24), concreteMat);
      sBridge.position.set(0, 12.5, -8);
      ship.add(sBridge);
      const sMast = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.2, 16, 8), concreteMat);
      sMast.position.set(0, 24, -10);
      ship.add(sMast);
      ship.position.set(dx, 0, dz);
      ship.rotation.y = ry;
      group.add(ship);
      this.colliders.push({
        name: 'NAVAL DESTROYER',
        box: new THREE.Box3(
          new THREE.Vector3(dx - 12, 0, dz - 58),
          new THREE.Vector3(dx + 12, 28, dz + 50)
        )
      });
    }

    this.mapGroup.add(group);
  }

  // Military Mode: Far-flung, heavily defended SAM Strongholds across a 15.6km Afghanistan desert theater!
  _buildWarzoneElements() {
    const sites = [
      { id: 'ALPHA STRONGHOLD', x: -3600, z: 650, engageRadius: 860 },
      { id: 'BRAVO STRONGHOLD', x: 3950, z: 420, engageRadius: 880 },
      { id: 'CHARLIE STRONGHOLD', x: -3200, z: 4350, engageRadius: 900 },
      { id: 'NAVAL SAM NORTH', x: 2150, z: -960, engageRadius: 820 },
      { id: 'DELTA STRONGHOLD', x: -6100, z: 3250, engageRadius: 940 },
      { id: 'ECHO STRONGHOLD', x: 5950, z: 4950, engageRadius: 950 }
    ];

    const wallMat = new THREE.MeshStandardMaterial({ map: this._getCorrugatedTexture('#64748b', 'rgba(30,41,59,0.32)'), roughness: 0.88 });
    const bunkerMat = new THREE.MeshStandardMaterial({ map: this._getCorrugatedTexture('#334155', 'rgba(15,23,42,0.35)'), roughness: 0.8 });
    const oliveSteel = new THREE.MeshStandardMaterial({ color: 0x3f4f3c, roughness: 0.65, metalness: 0.35 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.7 });
    const radarMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38, metalness: 0.55 });
    const craterMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });

    for (const s of sites) {
      const groundY = this.getTerrainHeight(s.x, s.z);
      const compound = new THREE.Group();

      // Reinforced Hesco/Blast Concrete Perimeter Walls + 4 Corner Guard Watchtowers
      const wallF = new THREE.Mesh(new THREE.BoxGeometry(38, 4.2, 2.8), wallMat);
      wallF.position.set(0, 2.1, -18);
      const wallB = wallF.clone();
      wallB.position.z = 18;
      const wallL = new THREE.Mesh(new THREE.BoxGeometry(2.8, 4.2, 38), wallMat);
      wallL.position.set(-18, 2.1, 0);
      const wallR = wallL.clone();
      wallR.position.x = 18;
      compound.add(wallF, wallB, wallL, wallR);

      for (const [wx, wz] of [[-17, -17], [17, -17], [-17, 17], [17, 17]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(3.4, 8.5, 3.4), darkMetal);
        leg.position.set(wx, 4.25, wz);
        const booth = new THREE.Mesh(new THREE.BoxGeometry(5.2, 3.4, 5.2), oliveSteel);
        booth.position.set(wx, 9.5, wz);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(4.2, 1.8, 4), darkMetal);
        roof.rotation.y = Math.PI / 4;
        roof.position.set(wx, 12.1, wz);
        compound.add(leg, booth, roof);
      }

      // Sloped Reinforced Concrete Command Bunker + Blast Door + Sandbag Parapet
      const bunker = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 12.0, 7.2, 4), bunkerMat.clone());
      bunker.rotation.y = Math.PI / 4;
      bunker.position.set(-2, 3.6, 0);
      compound.add(bunker);

      const blastDoor = new THREE.Mesh(new THREE.BoxGeometry(4.2, 4.0, 1.2), darkMetal);
      blastDoor.position.set(-2, 2.0, 8.6);
      compound.add(blastDoor);

      // Steel Lattice Radar Mast + Spinning Curved Phased-Array Radar Dish
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.35, 9.5, 6), darkMetal);
      mast.position.set(-2, 11.5, 0);
      compound.add(mast);

      const dish = new THREE.Group();
      dish.position.set(-2, 16.5, 0);
      const dishPanel = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 3.6, 12, 1, true, -0.7, 1.4), radarMat);
      dishPanel.rotation.y = Math.PI;
      dish.add(dishPanel);
      const dishStrobe = new THREE.Mesh(new THREE.SphereGeometry(0.6, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff2222 }));
      dishStrobe.position.y = 2.4;
      dish.add(dishStrobe);
      compound.add(dish);

      // Mobile Quad-Tube SAM TEL (Transporter-Erector-Launcher) Vehicle!
      const launcher = new THREE.Group();
      launcher.position.set(10.5, 0, -5);
      const truck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.4, 11.5), oliveSteel);
      truck.position.y = 1.8;
      launcher.add(truck);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(4.0, 2.2, 3.2), darkMetal);
      cab.position.set(0, 3.0, -4.0);
      launcher.add(cab);

      // 4 Angled Cylindrical SAM Missile Canisters
      const tubeGeo = new THREE.CylinderGeometry(0.55, 0.55, 7.6, 10);
      tubeGeo.rotateX(Math.PI / 2);
      const rack = new THREE.Group();
      rack.position.set(0, 4.8, 1.8);
      rack.rotation.x = 0.52;
      for (const [tx, ty] of [[-0.85, 0.65], [0.85, 0.65], [-0.85, -0.65], [0.85, -0.65]]) {
        const tube = new THREE.Mesh(tubeGeo, oliveSteel);
        tube.position.set(tx, ty, 0);
        rack.add(tube);
      }
      launcher.add(rack);
      compound.add(launcher);

      // Glowing fire burn pit
      const fire = new THREE.Mesh(new THREE.SphereGeometry(2.8, 8, 6), craterMat);
      fire.position.set(-10, 1.4, 9);
      compound.add(fire);

      // Subtle red tactical ground ring marking the stronghold's SAM shooting radius
      const radRing = new THREE.Mesh(
        new THREE.RingGeometry(s.engageRadius - 4, s.engageRadius, 48),
        new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.22 })
      );
      radRing.rotation.x = -Math.PI / 2;
      radRing.position.y = 0.28;
      compound.add(radRing);

      compound.position.set(s.x, groundY, s.z);
      this.mapGroup.add(compound);

      this.colliders.push({
        name: s.id,
        box: new THREE.Box3(
          new THREE.Vector3(s.x - 18, groundY, s.z - 18),
          new THREE.Vector3(s.x + 18, groundY + 12, s.z + 18)
        )
      });

      this.samSites.push({
        id: s.id,
        x: s.x,
        y: groundY + 8,
        z: s.z,
        hp: 4,
        engageRadius: s.engageRadius,
        destroyed: false,
        bunker,
        dish,
        launcher,
        radRing,
        fireTimer: Math.random() * 1.2,
        missileCooldown: 1.8 + Math.random() * 1.4
      });
    }

    // -----------------------------------------
    // BOMBER MISSION TARGETS: 3 Far-Flung Strategic Depots Deep Behind SAM Belts
    // -----------------------------------------
    const depotSpecs = [
      { id: 'WEST FUEL DEPOT', x: -5450, z: 1650 },
      { id: 'EAST MUNITIONS PLANT', x: 5350, z: 2450 },
      { id: 'SOUTH COMMAND BUNKER', x: -650, z: 6850 }
    ];
    const depotMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.75 });
    const depotRoofMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 });

    for (const d of depotSpecs) {
      const gy = this.getTerrainHeight(d.x, d.z);
      const g = new THREE.Group();
      const mainB = new THREE.Mesh(new THREE.BoxGeometry(44, 14, 34), depotMat.clone());
      mainB.position.y = 7;
      g.add(mainB);
      const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(36, 1.2, 6), depotRoofMat);
      roofStripe.position.y = 14.5;
      g.add(roofStripe);
      g.position.set(d.x, gy, d.z);
      this.mapGroup.add(g);

      this.bombTargets.push({
        id: d.id,
        x: d.x,
        y: gy + 7,
        z: d.z,
        destroyed: false,
        mesh: g,
        mainB,
        roofStripe
      });
    }

    // -----------------------------------------
    // CARGO MISSION TARGETS: 3 Deep-Mountain Allied Troop Drop Zones (Green Smoke!)
    // -----------------------------------------
    const dzSpecs = [
      { id: 'DZ ALPHA (WEST CANYON)', x: -4150, z: 2450 },
      { id: 'DZ BRAVO (EAST RIDGE)', x: 4450, z: 3150 },
      { id: 'DZ CHARLIE (FAR SOUTH VALLEY)', x: 1150, z: 6450 }
    ];
    const tentMat = new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.85 });

    for (const dz of dzSpecs) {
      const gy = this.getTerrainHeight(dz.x, dz.z);
      const g = new THREE.Group();
      // Glowing green drop-zone landing circle
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(48, 54, 32),
        new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.35;
      g.add(ring);

      // Allied troop tents
      for (const [tx, tz] of [[-14, -10], [14, -8], [0, 14]]) {
        const tent = new THREE.Mesh(new THREE.ConeGeometry(6.5, 6, 4), tentMat);
        tent.position.set(tx, 3, tz);
        tent.rotation.y = Math.PI / 4;
        g.add(tent);
      }

      // Tall green smoke flare beacon
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(1.4, 2.2, 42, 8),
        new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.35 })
      );
      beacon.position.y = 21;
      g.add(beacon);

      g.position.set(dz.x, gy, dz.z);
      this.mapGroup.add(g);

      this.dropZones.push({
        id: dz.id,
        x: dz.x,
        y: gy + 2,
        z: dz.z,
        radius: 105,
        supplied: false,
        ring,
        beacon
      });
    }

    // Combat AI patrol fighters orbiting over the Naval Bay
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.65 });
    for (let i = 0; i < 4; i++) {
      const fighter = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.75, 9, 10), darkMat);
      body.rotation.x = Math.PI / 2;
      fighter.add(body);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.16, 2.5), darkMat);
      fighter.add(wing);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.35, 3.0, 8), new THREE.MeshBasicMaterial({ color: 0xf97316 }));
      flame.rotation.x = Math.PI / 2;
      flame.position.z = 5.8;
      fighter.add(flame);

      this.mapGroup.add(fighter);
      this.aiTraffic.push({
        mesh: fighter,
        isPatrol: true,
        cx: (i % 2 === 0 ? 1 : -1) * 320,
        cz: -1050 - i * 140,
        radius: 360 + i * 70,
        alt: 220 + i * 45,
        angle: i * 1.57,
        angSpeed: (i % 2 === 0 ? 1 : -1) * 0.24
      });
    }
  }

  _launchSAMMissile(site, targetPos) {
    const mGroup = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.32, 4.4, 8),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35 })
    );
    body.rotation.x = Math.PI / 2;
    mGroup.add(body);

    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 1.1, 8),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35 })
    );
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = -2.7;
    mGroup.add(nose);

    const plume = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 3.2, 8),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
    );
    plume.rotation.x = Math.PI / 2;
    plume.position.z = 3.8;
    mGroup.add(plume);

    const startPos = new THREE.Vector3(site.x + 11, site.y + 4, site.z - 6);
    mGroup.position.copy(startPos);
    const dir = targetPos.clone().sub(startPos).normalize();
    mGroup.lookAt(startPos.clone().add(dir));

    this.bayDoorTimer = 2.4;
    this.mapGroup.add(mGroup);
    this.missiles.push({
      mesh: mGroup,
      vel: dir.multiplyScalar(225),
      speed: 225,
      life: 9.5,
      divertedFlare: null,
      smokeTimer: 0,
      sourceName: site.id
    });
  }

  _spawnAirBurst(pos) {
    const burst = new THREE.Group();
    const flash = new THREE.Mesh(
      new THREE.DodecahedronGeometry(3.2, 1),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 })
    );
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 3.4, 20),
      new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    burst.add(flash, ring);
    burst.position.copy(pos);
    this.mapGroup.add(burst);
    this.airBursts.push({ group: burst, flash, ring, life: 0.85, maxLife: 0.85 });
  }

  divertMissilesToFlares() {
    if (this.missiles.length === 0 || this.flares.length === 0) return 0;
    let diverted = 0;
    for (const m of this.missiles) {
      if (!m.divertedFlare) {
        // Lock missile onto the closest active countermeasure flare!
        let best = null;
        let bestDist = Infinity;
        for (const f of this.flares) {
          const d = m.mesh.position.distanceTo(f.mesh.position);
          if (d < bestDist) {
            bestDist = d;
            best = f;
          }
        }
        if (best) {
          m.divertedFlare = best;
          diverted++;
        }
      }
    }
    return diverted;
  }

  // Player fires homing Air-to-Ground Missile (AGM) at currently locked stronghold!
  firePlayerMissile(physics) {
    if (this.currentMapMode !== 'military' || !this.lockedStrongpost || this.lockedStrongpost.destroyed) {
      return null;
    }
    const target = this.lockedStrongpost;
    const mGroup = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.28, 3.8, 8),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3 })
    );
    body.rotation.x = Math.PI / 2;
    mGroup.add(body);

    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.9, 8),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3 })
    );
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = -2.35;
    mGroup.add(nose);

    const plume = new THREE.Mesh(
      new THREE.ConeGeometry(0.34, 2.8, 8),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    plume.rotation.x = Math.PI / 2;
    plume.position.z = 3.2;
    mGroup.add(plume);

    const fwd = physics.getForward();
    const startPos = physics.position.clone().addScaledVector(fwd, 5.5).add(new THREE.Vector3(0, -1.2, 0));
    mGroup.position.copy(startPos);
    const speed = Math.max(295, physics.speed + 130);
    const vel = fwd.clone().multiplyScalar(speed);
    mGroup.lookAt(startPos.clone().add(vel));

    this.bayDoorTimer = 2.4;
    this.mapGroup.add(mGroup);
    this.playerMissiles.push({
      mesh: mGroup,
      vel,
      speed,
      targetSite: target,
      life: 10.0,
      smokeTimer: 0
    });
    return target;
  }

  getActiveMissiles() {
    return this.missiles;
  }

  getPlayerMissiles() {
    return this.playerMissiles;
  }

  getLockedStrongpost() {
    return this.lockedStrongpost;
  }

  getStrongpostMarkers() {
    if (this.currentMapMode !== 'military') return [];
    return this.samSites
      .filter((s) => !s.destroyed)
      .map((s) => ({
        id: s.id,
        pos: new THREE.Vector3(s.x, s.y + 6, s.z),
        isLocked: this.lockedStrongpost === s,
        engageRadius: s.engageRadius
      }));
  }

  // FIGHTER GUN: Fires rapid high-velocity cannon tracer burst forward
  fireCannonBurst(physics) {
    const fwd = physics.getForward();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(physics.getQuaternion());
    const tracerGeo = new THREE.BoxGeometry(0.28, 0.28, 5.5);
    const tracerMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

    for (let i = 0; i < 3; i++) {
      const mesh = new THREE.Mesh(tracerGeo, tracerMat);
      const spreadX = (Math.random() - 0.5) * 1.4;
      const startPos = physics.position.clone()
        .addScaledVector(fwd, 7 + i * 5.5)
        .addScaledVector(right, spreadX)
        .add(new THREE.Vector3(0, -0.7, 0));
      mesh.position.copy(startPos);
      const vel = fwd.clone().multiplyScalar(physics.speed + 440);
      mesh.lookAt(startPos.clone().add(vel));
      this.mapGroup.add(mesh);
      this.cannonRounds.push({ mesh, vel, life: 2.2 });
    }
  }

  // BOMBER PAYLOAD: Drops heavy air-to-surface gravity bomb from bomb bay
  dropBomb(physics) {
    this.bayDoorTimer = 2.6;
    const bombGroup = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.55, 3.6, 10),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.65 })
    );
    body.rotation.x = Math.PI / 2;
    bombGroup.add(body);

    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.45, 1.1, 10),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4 })
    );
    tip.rotation.x = -Math.PI / 2;
    tip.position.z = -2.3;
    bombGroup.add(tip);

    const startPos = physics.position.clone().add(new THREE.Vector3(0, -2.0, 0));
    bombGroup.position.copy(startPos);
    const vel = physics.getForward().clone().multiplyScalar(physics.speed);
    this.mapGroup.add(bombGroup);
    this.bombs.push({ mesh: bombGroup, vel, life: 14.0 });
  }

  // Computes predicted ground impact point for Bomber HUD CCIP sight
  getBombImpactPoint(physics) {
    const groundY = this.runway.elevation;
    const h = physics.position.y - groundY;
    if (h <= 2) return null;
    const vel = physics.getForward().clone().multiplyScalar(physics.speed);
    const g = 34; // matches bomb gravity below
    // Solve 0.5*g*t^2 - vy*t - h = 0
    const vy = vel.y;
    const disc = vy * vy + 2 * g * h;
    if (disc < 0) return null;
    const t = (vy + Math.sqrt(disc)) / g;
    return new THREE.Vector3(
      physics.position.x + vel.x * t,
      groundY + 0.5,
      physics.position.z + vel.z * t
    );
  }

  // CARGO PAYLOAD: Drops parachute supply pallet out of rear cargo ramp!
  dropSupplyPallet(physics) {
    const g = new THREE.Group();
    // Wooden cargo crate
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 2.2, 3.2),
      new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.85 })
    );
    g.add(crate);

    // Parachute canopy above crate
    const chute = new THREE.Mesh(
      new THREE.SphereGeometry(4.4, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, side: THREE.DoubleSide, roughness: 0.7 })
    );
    chute.position.y = 5.5;
    g.add(chute);

    const fwd = physics.getForward();
    const startPos = physics.position.clone().addScaledVector(fwd, -7).add(new THREE.Vector3(0, -2.5, 0));
    g.position.copy(startPos);
    const vel = fwd.clone().multiplyScalar(physics.speed * 0.55);
    this.mapGroup.add(g);
    this.supplyPallets.push({ mesh: g, vel, life: 24.0, landed: false });
  }

  getBombTargetMarkers() {
    if (this.currentMapMode !== 'military') return [];
    return this.bombTargets
      .filter((b) => !b.destroyed)
      .map((b) => ({ id: b.id, pos: new THREE.Vector3(b.x, b.y + 8, b.z) }));
  }

  getDropZoneMarkers() {
    if (this.currentMapMode !== 'military') return [];
    return this.dropZones
      .filter((dz) => !dz.supplied)
      .map((dz) => ({ id: dz.id, pos: new THREE.Vector3(dz.x, dz.y + 12, dz.z) }));
  }

  getMissionStatus(militaryClass) {
    if (this.currentMapMode !== 'military') return null;
    if (militaryClass === 'bomber') {
      const done = this.bombTargets.filter((b) => b.destroyed).length;
      return {
        title: 'BOMBER MISSION · STRATEGIC STRIKE',
        detail: `Bomb Enemy Depots (${done}/${this.bombTargets.length})`,
        complete: done === this.bombTargets.length
      };
    }
    if (militaryClass === 'cargo') {
      const done = this.dropZones.filter((d) => d.supplied).length;
      return {
        title: 'CARGO MISSION · TROOP RESUPPLY',
        detail: `Airdrop Pallets to Troop DZs (${done}/${this.dropZones.length})`,
        complete: done === this.dropZones.length
      };
    }
    const done = this.samSites.filter((s) => s.destroyed).length;
    return {
      title: 'FIGHTER MISSION · SEAD STRIKE',
      detail: `Destroy SAM Strongholds (${done}/${this.samSites.length})`,
      complete: done === this.samSites.length
    };
  }

  getRadarData() {
    return {
      strongholds: this.samSites.map((s) => ({
        id: s.id,
        x: s.x,
        z: s.z,
        radius: s.engageRadius,
        destroyed: s.destroyed,
        isLocked: this.lockedStrongpost === s
      })),
      bombTargets: this.bombTargets.map((b) => ({ x: b.x, z: b.z, destroyed: b.destroyed })),
      dropZones: this.dropZones.map((d) => ({ x: d.x, z: d.z, supplied: d.supplied })),
      enemyMissiles: this.missiles.map((m) => ({
        x: m.mesh.position.x,
        z: m.mesh.position.z,
        diverted: !!m.divertedFlare
      })),
      playerMissiles: this.playerMissiles.map((m) => ({
        x: m.mesh.position.x,
        z: m.mesh.position.z
      })),
      otherPlanes: this.currentMapMode === 'commercial' && this.commercialAI
        ? this.commercialAI.getRadarContacts()
        : this.aiTraffic.map((ai) => ({
            x: ai.mesh.position.x,
            z: ai.mesh.position.z,
            isPatrol: !!ai.isPatrol
          })),
      airports: this.airports.map((a) => ({
        id: a.id,
        x: a.x,
        z: (a.zStart + a.zEnd) * 0.5
      }))
    };
  }

  _updateMapDynamics(dt, physics, allowCombat, onMissileEvent) {
    // 1. Update Commercial AI Airliners & Military Patrol Fighters
    for (const ai of this.aiTraffic) {
      if (ai.isPatrol) {
        ai.angle += ai.angSpeed * dt;
        const nx = ai.cx + Math.cos(ai.angle) * ai.radius;
        const nz = ai.cz + Math.sin(ai.angle) * ai.radius;
        const lookX = ai.cx + Math.cos(ai.angle + Math.sign(ai.angSpeed) * 0.1) * ai.radius;
        const lookZ = ai.cz + Math.sin(ai.angle + Math.sign(ai.angSpeed) * 0.1) * ai.radius;
        ai.mesh.position.set(nx, ai.alt, nz);
        ai.mesh.lookAt(lookX, ai.alt, lookZ);
      } else {
        // Commercial airliner climbing out -> cruising -> descending onto destination runway!
        const p0 = new THREE.Vector3(ai.from.x, ai.from.elevation + 2, (ai.from.zStart + ai.from.zEnd) * 0.5);
        const p1 = new THREE.Vector3(ai.to.x, ai.to.elevation + 2, (ai.to.zStart + ai.to.zEnd) * 0.5);
        const dist = Math.max(100, p0.distanceTo(p1));
        ai.progress += (ai.speed * dt) / dist;
        if (ai.progress >= 1) {
          ai.progress = 0;
          const tmp = ai.from;
          ai.from = ai.to;
          ai.to = tmp;
        }
        const t = ai.progress;
        const arc = Math.sin(t * Math.PI); // Smooth takeoff climb & landing glide slope!
        const pos = new THREE.Vector3().lerpVectors(p0, p1, t);
        pos.y = THREE.MathUtils.lerp(ai.from.elevation + 3, ai.alt, Math.pow(arc, 0.65));

        const tNext = Math.min(1, t + 0.02);
        const arcNext = Math.sin(tNext * Math.PI);
        const nextPos = new THREE.Vector3().lerpVectors(p0, p1, tNext);
        nextPos.y = THREE.MathUtils.lerp(ai.from.elevation + 3, ai.alt, Math.pow(arcNext, 0.65));

        ai.mesh.position.copy(pos);
        ai.mesh.lookAt(nextPos);
      }
    }

    // 2. Update Military Warzone AAA Tracers & Rising Smoke Plumes
    if (this.currentMapMode === 'military') {
      const tracerGeo = new THREE.BoxGeometry(0.45, 0.45, 7.5);
      const tracerMat = new THREE.MeshBasicMaterial({ color: 0xff5522 });
      const smokeGeo = new THREE.DodecahedronGeometry(3.2, 0);

      // Auto-acquire lock on nearest active stronghold inside forward cone (< 1450m)
      this.lockedStrongpost = null;
      if (allowCombat && physics && !physics.onGround && !physics.crashed) {
        const fwd = physics.getForward();
        let bestScore = Infinity;
        for (const s of this.samSites) {
          if (s.destroyed) continue;
          const toSite = new THREE.Vector3(s.x - physics.position.x, s.y - physics.position.y, s.z - physics.position.z);
          const dist = toSite.length();
          if (dist < 1650) {
            const dot = fwd.dot(toSite.normalize());
            if (dot > 0.45) { // within ~63° forward targeting cone
              const score = dist * (1.4 - dot);
              if (score < bestScore) {
                bestScore = score;
                this.lockedStrongpost = s;
              }
            }
          }
        }
      }

      for (const s of this.samSites) {
        if (s.destroyed) continue;
        s.dish.rotation.y += dt * 2.2;
        s.fireTimer -= dt;
        s.missileCooldown -= dt;

        // Launch homing SAM missile ONLY when airborne player enters stronghold's engageRadius!
        if (allowCombat && physics && !physics.onGround && !physics.crashed && s.missileCooldown <= 0 && this.missiles.length < 2) {
          const distToPlayer = Math.hypot(physics.position.x - s.x, physics.position.z - s.z);
          if (distToPlayer <= s.engageRadius && distToPlayer > 75 && physics.position.y > this.runway.elevation + 18) {
            s.missileCooldown = 7.5 + Math.random() * 2.5;
            this._launchSAMMissile(s, physics.position);
            onMissileEvent?.('launch', { source: s.id });
          }
        }

        if (s.fireTimer <= 0) {
          s.fireTimer = 0.7 + Math.random() * 1.4;
          // Fire glowing AAA tracer streak upward into sky
          if (this.warzoneTracers.length < 32) {
            const tr = new THREE.Mesh(tracerGeo, tracerMat);
            tr.position.set(s.x, s.y + 4, s.z);
            const vel = new THREE.Vector3(
              (Math.random() - 0.5) * 140,
              180 + Math.random() * 90,
              (Math.random() - 0.5) * 140
            );
            tr.lookAt(tr.position.clone().add(vel));
            this.mapGroup.add(tr);
            this.warzoneTracers.push({ mesh: tr, vel, life: 2.2 });
          }

          // Rising dark battlefield smoke puff
          if (this.warzoneSmoke.length < 48) {
            const sMat = new THREE.MeshBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.55 });
            const puff = new THREE.Mesh(smokeGeo, sMat);
            puff.position.set(s.x + 14, s.y + 2, s.z - 10);
            this.mapGroup.add(puff);
            this.warzoneSmoke.push({ mesh: puff, mat: sMat, life: 4.5, maxLife: 4.5 });
          }
        }
      }

      for (let i = this.warzoneTracers.length - 1; i >= 0; i--) {
        const tr = this.warzoneTracers[i];
        tr.life -= dt;
        if (tr.life <= 0) {
          this.mapGroup.remove(tr.mesh);
          this.warzoneTracers.splice(i, 1);
          continue;
        }
        tr.mesh.position.addScaledVector(tr.vel, dt);
      }

      for (let i = this.warzoneSmoke.length - 1; i >= 0; i--) {
        const sm = this.warzoneSmoke[i];
        sm.life -= dt;
        if (sm.life <= 0) {
          this.mapGroup.remove(sm.mesh);
          sm.mat.dispose();
          this.warzoneSmoke.splice(i, 1);
          continue;
        }
        sm.mesh.position.y += dt * 14;
        sm.mesh.position.x += dt * 4;
        sm.mesh.scale.addScalar(dt * 0.55);
        sm.mat.opacity = (sm.life / sm.maxLife) * 0.52;
      }

      // 3. Update Active Homing SAM Missiles
      const mSmokeGeo = new THREE.DodecahedronGeometry(0.85, 0);
      for (let i = this.missiles.length - 1; i >= 0; i--) {
        const m = this.missiles[i];
        m.life -= dt;
        if (m.life <= 0) {
          this._spawnAirBurst(m.mesh.position);
          this.mapGroup.remove(m.mesh);
          this.missiles.splice(i, 1);
          continue;
        }

        // If a flare is nearby & active, automatically pull missile off target toward the flare!
        if (!m.divertedFlare && this.flares.length > 0) {
          for (const f of this.flares) {
            if (m.mesh.position.distanceTo(f.mesh.position) < 160) {
              m.divertedFlare = f;
              break;
            }
          }
        }

        // Determine guidance target (decoy flare vs player aircraft)
        const targetPos = m.divertedFlare
          ? m.divertedFlare.mesh.position
          : (physics ? physics.position : null);

        if (targetPos) {
          const desiredDir = targetPos.clone().sub(m.mesh.position).normalize();
          const currentDir = m.vel.clone().normalize();
          const turnAgility = m.divertedFlare ? 7.5 : 3.2;
          currentDir.lerp(desiredDir, 1 - Math.exp(-turnAgility * dt)).normalize();
          m.vel.copy(currentDir).multiplyScalar(m.speed);
        }

        m.mesh.position.addScaledVector(m.vel, dt);
        m.mesh.lookAt(m.mesh.position.clone().add(m.vel));

        // Missile smoke trail
        m.smokeTimer += dt;
        if (m.smokeTimer >= 0.045 && this.flareSmoke.length < 220) {
          m.smokeTimer = 0;
          const sMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.5 });
          const puff = new THREE.Mesh(mSmokeGeo, sMat);
          puff.position.copy(m.mesh.position);
          this.scene.add(puff);
          this.flareSmoke.push({ mesh: puff, mat: sMat, life: 1.1, maxLife: 1.1 });
        }

        // Check mid-air detonation on decoy flare!
        if (m.divertedFlare) {
          const dFlare = m.mesh.position.distanceTo(m.divertedFlare.mesh.position);
          if (dFlare < 12 || m.divertedFlare.life <= 0.1) {
            this._spawnAirBurst(m.mesh.position);
            this.mapGroup.remove(m.mesh);
            this.missiles.splice(i, 1);
            onMissileEvent?.('decoyed', { source: m.sourceName });
            continue;
          }
        } else if (physics && !physics.crashed) {
          // Check direct hit on player aircraft!
          const dPlayer = m.mesh.position.distanceTo(physics.position);
          if (dPlayer < 9.5) {
            this._spawnAirBurst(m.mesh.position);
            this.mapGroup.remove(m.mesh);
            this.missiles.splice(i, 1);
            onMissileEvent?.('hit', { source: m.sourceName });
            continue;
          }
        }
      }

      // 4. Update Player Air-to-Ground Missiles (AGM) homing on locked strongholds!
      for (let i = this.playerMissiles.length - 1; i >= 0; i--) {
        const pm = this.playerMissiles[i];
        pm.life -= dt;
        if (pm.life <= 0) {
          this._spawnAirBurst(pm.mesh.position);
          this.mapGroup.remove(pm.mesh);
          this.playerMissiles.splice(i, 1);
          continue;
        }

        const tSite = pm.targetSite;
        if (tSite) {
          const targetPt = new THREE.Vector3(tSite.x, tSite.y, tSite.z);
          const desired = targetPt.clone().sub(pm.mesh.position).normalize();
          const cur = pm.vel.clone().normalize();
          cur.lerp(desired, 1 - Math.exp(-5.5 * dt)).normalize();
          pm.vel.copy(cur).multiplyScalar(pm.speed);
        }

        pm.mesh.position.addScaledVector(pm.vel, dt);
        pm.mesh.lookAt(pm.mesh.position.clone().add(pm.vel));

        pm.smokeTimer += dt;
        if (pm.smokeTimer >= 0.04 && this.flareSmoke.length < 220) {
          pm.smokeTimer = 0;
          const sMat = new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.55 });
          const puff = new THREE.Mesh(mSmokeGeo, sMat);
          puff.position.copy(pm.mesh.position);
          this.scene.add(puff);
          this.flareSmoke.push({ mesh: puff, mat: sMat, life: 0.9, maxLife: 0.9 });
        }

        if (tSite && !tSite.destroyed) {
          const dHit = Math.hypot(
            pm.mesh.position.x - tSite.x,
            pm.mesh.position.y - tSite.y,
            pm.mesh.position.z - tSite.z
          );
          if (dHit < 22) {
            tSite.destroyed = true;
            tSite.dish.visible = false;
            tSite.launcher.visible = false;
            tSite.radRing.visible = false;
            tSite.bunker.material.color.setHex(0x111827);
            this._spawnAirBurst(new THREE.Vector3(tSite.x, tSite.y + 4, tSite.z));
            this.mapGroup.remove(pm.mesh);
            this.playerMissiles.splice(i, 1);
            const remaining = this.samSites.filter((s) => !s.destroyed).length;
            onMissileEvent?.('stronghold-destroyed', { id: tSite.id, remaining });
            continue;
          }
        }
      }

      // 5. Update Fighter Cannon Rounds
      for (let i = this.cannonRounds.length - 1; i >= 0; i--) {
        const cr = this.cannonRounds[i];
        cr.life -= dt;
        cr.mesh.position.addScaledVector(cr.vel, dt);
        const gy = this.getTerrainHeight(cr.mesh.position.x, cr.mesh.position.z);
        let hit = false;
        for (const s of this.samSites) {
          if (s.destroyed) continue;
          if (Math.hypot(cr.mesh.position.x - s.x, cr.mesh.position.z - s.z) < 22 && cr.mesh.position.y < s.y + 16) {
            s.hp = (s.hp ?? 3) - 1;
            hit = true;
            if (s.hp <= 0) {
              s.destroyed = true;
              s.dish.visible = false;
              s.launcher.visible = false;
              s.radRing.visible = false;
              s.bunker.material.color.setHex(0x111827);
              this._spawnAirBurst(new THREE.Vector3(s.x, s.y + 4, s.z));
              const remaining = this.samSites.filter((x) => !x.destroyed).length;
              onMissileEvent?.('stronghold-destroyed', { id: s.id, remaining });
            } else {
              this._spawnAirBurst(cr.mesh.position);
            }
            break;
          }
        }
        if (hit || cr.life <= 0 || cr.mesh.position.y <= gy) {
          this.mapGroup.remove(cr.mesh);
          this.cannonRounds.splice(i, 1);
        }
      }

      // 6. Update Bomber Air-to-Surface Gravity Bombs
      for (let i = this.bombs.length - 1; i >= 0; i--) {
        const b = this.bombs[i];
        b.life -= dt;
        b.vel.y -= 34 * dt;
        b.mesh.position.addScaledVector(b.vel, dt);
        b.mesh.lookAt(b.mesh.position.clone().add(b.vel));

        const gy = this.getTerrainHeight(b.mesh.position.x, b.mesh.position.z);
        if (b.mesh.position.y <= gy + 1.5 || b.life <= 0) {
          const hitPos = b.mesh.position.clone();
          this._spawnAirBurst(hitPos);
          this.mapGroup.remove(b.mesh);
          this.bombs.splice(i, 1);

          // Check blast radius (68m) against Strategic Bomb Depots AND SAM Strongholds!
          let hitDepot = false;
          for (const d of this.bombTargets) {
            if (!d.destroyed && Math.hypot(hitPos.x - d.x, hitPos.z - d.z) < 68) {
              d.destroyed = true;
              d.mainB.material.color.setHex(0x111827);
              d.roofStripe.visible = false;
              this._spawnAirBurst(new THREE.Vector3(d.x, d.y + 6, d.z));
              const remaining = this.bombTargets.filter((x) => !x.destroyed).length;
              onMissileEvent?.('depot-destroyed', { id: d.id, remaining });
              hitDepot = true;
            }
          }
          for (const s of this.samSites) {
            if (!s.destroyed && Math.hypot(hitPos.x - s.x, hitPos.z - s.z) < 60) {
              s.destroyed = true;
              s.dish.visible = false;
              s.launcher.visible = false;
              s.radRing.visible = false;
              s.bunker.material.color.setHex(0x111827);
              const remaining = this.samSites.filter((x) => !x.destroyed).length;
              onMissileEvent?.('stronghold-destroyed', { id: s.id, remaining });
            }
          }
          if (!hitDepot) {
            onMissileEvent?.('bomb-impact');
          }
        }
      }

      // 7. Update Cargo Parachute Supply Pallets
      for (let i = this.supplyPallets.length - 1; i >= 0; i--) {
        const p = this.supplyPallets[i];
        p.life -= dt;
        const gy = this.getTerrainHeight(p.mesh.position.x, p.mesh.position.z);

        if (!p.landed) {
          // Gentle parachute terminal descent + air drag
          p.vel.x *= Math.max(0, 1 - dt * 1.4);
          p.vel.z *= Math.max(0, 1 - dt * 1.4);
          p.vel.y = Math.max(-13, p.vel.y - 18 * dt);
          p.mesh.position.addScaledVector(p.vel, dt);

          if (p.mesh.position.y <= gy + 1.1) {
            p.mesh.position.y = gy + 1.1;
            p.landed = true;
            p.life = Math.min(p.life, 6.0);
            // Check if pallet landed inside a Friendly Troop Drop Zone!
            for (const dz of this.dropZones) {
              if (!dz.supplied && Math.hypot(p.mesh.position.x - dz.x, p.mesh.position.z - dz.z) <= dz.radius) {
                dz.supplied = true;
                dz.ring.material.color.setHex(0x38bdf8);
                dz.beacon.material.color.setHex(0x38bdf8);
                const remaining = this.dropZones.filter((x) => !x.supplied).length;
                onMissileEvent?.('troops-supplied', { id: dz.id, remaining });
              }
            }
          }
        }
        if (p.life <= 0) {
          this.mapGroup.remove(p.mesh);
          this.supplyPallets.splice(i, 1);
        }
      }

      // 8. Animate Mid-Air Missile Explosion Bursts
      for (let i = this.airBursts.length - 1; i >= 0; i--) {
        const b = this.airBursts[i];
        b.life -= dt;
        if (b.life <= 0) {
          this.mapGroup.remove(b.group);
          this.airBursts.splice(i, 1);
          continue;
        }
        const ratio = b.life / b.maxLife;
        b.flash.scale.addScalar(dt * 12);
        b.flash.material.opacity = ratio;
        b.ring.scale.addScalar(dt * 22);
        b.ring.material.opacity = ratio * 0.9;
        b.ring.lookAt(this.camera.position);
      }
    }
  }

  deployFlareSalvo(physics) {
    const q = physics.getQuaternion();
    const fwd = physics.getForward();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const up = physics.getUp();
    const baseVel = fwd.clone().multiplyScalar(physics.speed * 0.72);

    const coreGeo = new THREE.SphereGeometry(0.65, 8, 6);
    const haloGeo = new THREE.SphereGeometry(1.75, 8, 6);

    // Launch 8 countermeasure flares (4 pairs fanning left/right/down)
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const spread = 14 + Math.floor(i / 2) * 5 + Math.random() * 4;

      const group = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.75
      });
      group.add(new THREE.Mesh(coreGeo, coreMat));
      group.add(new THREE.Mesh(haloGeo, haloMat));

      const spawnPos = physics.position.clone()
        .addScaledVector(fwd, -3.0 - Math.floor(i / 2) * 1.4)
        .addScaledVector(right, side * 1.4)
        .addScaledVector(up, -0.8);
      group.position.copy(spawnPos);

      const vel = baseVel.clone()
        .addScaledVector(right, side * spread)
        .addScaledVector(up, -6 - Math.random() * 6);

      this.scene.add(group);
      this.flares.push({
        mesh: group,
        haloMat,
        vel,
        life: 3.4 + Math.random() * 0.7,
        maxLife: 4.1,
        smokeTimer: 0
      });
    }
  }

  _updateFlares(dt) {
    const smokeGeo = new THREE.DodecahedronGeometry(0.9, 0);

    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.scene.remove(f.mesh);
        this.flares.splice(i, 1);
        continue;
      }

      f.mesh.position.addScaledVector(f.vel, dt);
      f.vel.y -= 13.5 * dt; // Gravity arc
      f.vel.multiplyScalar(1 - Math.min(0.6, dt * 0.55)); // Air drag

      const flicker = 0.75 + Math.random() * 0.45;
      f.mesh.scale.setScalar(flicker * Math.min(1, f.life * 1.2));
      f.haloMat.opacity = Math.min(0.85, (f.life / f.maxLife) * 1.1);

      // Spawn lingering smoke trail puffs
      f.smokeTimer += dt;
      if (f.smokeTimer >= 0.075 && this.flareSmoke.length < 180) {
        f.smokeTimer = 0;
        const sMat = new THREE.MeshBasicMaterial({
          color: 0xe2e8f0,
          transparent: true,
          opacity: 0.48
        });
        const puff = new THREE.Mesh(smokeGeo, sMat);
        puff.position.copy(f.mesh.position);
        this.scene.add(puff);
        this.flareSmoke.push({ mesh: puff, mat: sMat, life: 1.4, maxLife: 1.4 });
      }
    }

    for (let i = this.flareSmoke.length - 1; i >= 0; i--) {
      const s = this.flareSmoke[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        s.mat.dispose();
        this.flareSmoke.splice(i, 1);
        continue;
      }
      s.mesh.scale.addScalar(dt * 1.8);
      s.mat.opacity = (s.life / s.maxLife) * 0.42;
    }
  }

  checkObjectCollision(pos, radius = 3.2) {
    const sphere = new THREE.Sphere(pos, radius);
    for (const col of this.colliders) {
      if (col.box.intersectsSphere(sphere)) {
        return col.name;
      }
    }
    return null;
  }

  triggerExplosion(pos) {
    this.clearExplosion();
    this.explosionActive = true;
    this.explosionPos.copy(pos);
    this.explosionTime = 0;
    this.aircraft.visible = false;
    this.trailLineLeft.visible = false;
    this.trailLineRight.visible = false;

    // Expanding shockwave ring
    const ringGeo = new THREE.RingGeometry(1.5, 3.2, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9
    });
    const shockwave = new THREE.Mesh(ringGeo, ringMat);
    shockwave.position.copy(pos);
    shockwave.rotation.x = -Math.PI / 2;
    this.scene.add(shockwave);
    this.explosionParticles.push({ mesh: shockwave, isShockwave: true, life: 1.0, maxLife: 1.0 });

    // Fireball, smoke & debris chunks
    const sphereGeo = new THREE.DodecahedronGeometry(1, 1);
    const debrisGeo = new THREE.BoxGeometry(0.9, 0.4, 1.4);
    const colors = [0xffffff, 0xfef08a, 0xf97316, 0xef4444, 0x334155];

    for (let i = 0; i < 48; i++) {
      const isDebris = i >= 34;
      const col = colors[isDebris ? 4 : Math.floor(Math.random() * 4)];
      const mat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.95
      });
      const mesh = new THREE.Mesh(isDebris ? debrisGeo : sphereGeo, mat);
      mesh.position.copy(pos);
      const scale = isDebris ? (0.8 + Math.random() * 1.1) : (1.8 + Math.random() * 3.8);
      mesh.scale.setScalar(scale);

      // Random outward burst velocity
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const spd = (isDebris ? 36 : 16) + Math.random() * 42;
      const vel = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * spd,
        Math.abs(Math.cos(phi)) * spd * 0.95 + 6,
        Math.sin(phi) * Math.sin(theta) * spd
      );

      this.scene.add(mesh);
      this.explosionParticles.push({
        mesh,
        vel,
        isDebris,
        rotSpeed: (Math.random() - 0.5) * 9,
        life: 1.2 + Math.random() * 0.85,
        maxLife: 2.05
      });
    }
  }

  clearExplosion() {
    for (const p of this.explosionParticles) {
      this.scene.remove(p.mesh);
      p.mesh.geometry?.dispose?.();
      p.mesh.material?.dispose?.();
    }
    this.explosionParticles = [];
    this.explosionActive = false;
    this.explosionTime = 0;
    if (this.aircraft) {
      this.aircraft.visible = this.cameraMode === 'chase';
    }
  }

  _createStaticWingmanJet() {
    const jet = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.55 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.45 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.78, 8.8, 10), bodyMat);
    body.rotation.x = Math.PI / 2;
    jet.add(body);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.42, 3.2, 10), darkMat);
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = -6.0;
    jet.add(nose);

    const wings = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.16, 2.6), bodyMat);
    wings.position.set(0, 0.05, 0.8);
    jet.add(wings);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.9, 1.8), accentMat);
    tail.position.set(0, 1.0, 3.4);
    jet.add(tail);

    return jet;
  }

  _buildClouds(tintHex = 0xffffff) {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: tintHex,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.85,
      flatShading: true
    });

    const puffGeo = new THREE.DodecahedronGeometry(1, 1);

    for (let i = 0; i < 65; i++) {
      const group = new THREE.Group();
      const puffs = 3 + Math.floor(hash2D(i, 1.7) * 4);
      for (let p = 0; p < puffs; p++) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        const sx = 18 + hash2D(i * 7 + p, 2.1) * 30;
        const sy = 10 + hash2D(i * 7 + p, 3.3) * 14;
        const sz = 16 + hash2D(i * 7 + p, 4.9) * 26;
        m.scale.set(sx, sy, sz);
        m.position.set(
          (hash2D(i * 11 + p, 5.1) - 0.5) * 55,
          (hash2D(i * 11 + p, 6.2) - 0.5) * 12,
          (hash2D(i * 11 + p, 7.3) - 0.5) * 35
        );
        group.add(m);
      }
      group.position.set(
        (hash2D(i, 9.1) - 0.5) * 4400,
        240 + hash2D(i, 10.4) * 360,
        (hash2D(i, 11.7) - 0.5) * 4400
      );
      this.mapGroup.add(group);
      this.clouds.push(group);
    }
  }

  _buildAircraft(aircraftId = 'f22') {
    this.setAircraftModel(aircraftId);
  }

  setAircraftModel(aircraftId) {
    if (this.aircraft) {
      this.scene.remove(this.aircraft);
    }
    const built = buildMilitaryAircraftMesh(aircraftId);
    this.aircraft = built.root;
    this.activeAircraftId = aircraftId;
    this.flames = built.flames;
    this.flameMat = built.flameMat;
    this.propellers = built.propellers;
    this.landingGearGroup = built.landingGearGroup;
    this.leftWingtip = built.leftWingtip;
    this.rightWingtip = built.rightWingtip;
    this.aircraftControls = built.controls || null;
    this.aircraftSwingWings = built.swingWings || null;
    this.flapAnim = 0;
    this.bayDoorTimer = 0;
    this.bayDoorAnim = 0;
    this.aircraft.visible = this.cameraMode === 'chase';
    this.scene.add(this.aircraft);
    this.resetTrails();
  }

  _buildContrails() {
    const makeTrail = () => {
      const geo = new THREE.BufferGeometry();
      const positions = new Float32Array(this.maxTrailLength * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.45
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      this.scene.add(line);
      return line;
    };

    this.trailLineLeft = makeTrail();
    this.trailLineRight = makeTrail();
  }

  _buildSkyRings() {
    // Scenic looping course of 14 glowing sky rings starting just north of the runway
    const courseCoords = [
      [0, 85, -280],
      [90, 145, -560],
      [280, 195, -820],
      [420, 235, -1080],
      [160, 260, -1380],
      [-210, 220, -1480],
      [-540, 190, -1220],
      [-680, 165, -820],
      [-480, 145, -420],
      [-580, 160, 40],
      [-320, 185, 440],
      [60, 170, 620],
      [380, 155, 410],
      [140, 110, 320]
    ];

    const torusGeo = new THREE.TorusGeometry(22, 1.5, 12, 32);

    courseCoords.forEach((c, idx) => {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xd97706,
        emissiveIntensity: 0.65,
        roughness: 0.25,
        metalness: 0.7
      });
      const mesh = new THREE.Mesh(torusGeo, mat);
      mesh.position.set(c[0], c[1], c[2]);

      // Face the next ring
      const next = courseCoords[(idx + 1) % courseCoords.length];
      mesh.lookAt(next[0], next[1], next[2]);

      this.mapGroup.add(mesh);
      this.rings.push({ mesh, passed: false });
    });

    this._highlightActiveRing();
  }

  _highlightActiveRing() {
    if (this.rings.length === 0) return;
    this.rings.forEach((r, i) => {
      const isActive = i === this.activeRingIndex;
      r.mesh.material.color.setHex(isActive ? 0x38bdf8 : 0xfbbf24);
      r.mesh.material.emissive.setHex(isActive ? 0x0284c7 : 0x92400e);
      r.mesh.material.emissiveIntensity = isActive ? 1.15 : 0.35;
      r.mesh.scale.setScalar(isActive ? 1.18 : 0.92);
    });
  }

  getActiveRingPosition() {
    if (this.rings.length === 0) return null;
    return this.rings[this.activeRingIndex].mesh.position;
  }

  checkRingCollision(planePos) {
    if (this.rings.length === 0) return false;
    const active = this.rings[this.activeRingIndex];
    const dist = planePos.distanceTo(active.mesh.position);
    if (dist < 28) {
      this.activeRingIndex = (this.activeRingIndex + 1) % this.rings.length;
      this._highlightActiveRing();
      return true;
    }
    return false;
  }

  resetTrails() {
    this.trailPointsLeft = [];
    this.trailPointsRight = [];
  }

  toggleCameraMode(physics = null) {
    const order = ['chase', 'cockpit', 'freecam'];
    const nextIdx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.cameraMode = order[nextIdx];
    this.aircraft.visible = this.cameraMode !== 'cockpit';

    if (this.cameraMode === 'freecam') {
      // Seed Free Cam cleanly around the aircraft's current position with zero jump!
      const anchor = physics ? physics.position.clone() : this._camLook.clone();
      const offset = this.camera.position.clone().sub(anchor);
      const dist = THREE.MathUtils.clamp(offset.length(), 14, 90);
      const yaw = Math.atan2(offset.x, offset.z);
      const pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(offset.y / Math.max(1, offset.length()), -0.9, 0.9)), 0.08, 1.35);
      this.freeCam = {
        target: anchor.clone(),
        yaw,
        pitch,
        dist: Math.max(dist, 28)
      };
    }
    return this.cameraMode;
  }

  orbitFreeCam(dx, dy) {
    if (this.cameraMode !== 'freecam' || !this.freeCam) return;
    this.freeCam.yaw -= dx * 0.0055;
    this.freeCam.pitch = THREE.MathUtils.clamp(this.freeCam.pitch + dy * 0.0045, -0.15, 1.48);
  }

  panFreeCam(dx, dy) {
    if (this.cameraMode !== 'freecam' || !this.freeCam) return;
    const fc = this.freeCam;
    const panScale = fc.dist * 0.0018;
    // Right vector & horizontal forward vector relative to camera yaw
    const rightX = Math.cos(fc.yaw);
    const rightZ = -Math.sin(fc.yaw);
    const fwdX = -Math.sin(fc.yaw);
    const fwdZ = -Math.cos(fc.yaw);
    fc.target.x += (-dx * rightX + dy * fwdX) * panScale;
    fc.target.z += (-dx * rightZ + dy * fwdZ) * panScale;
    fc.target.y = Math.max(this.runway.elevation + 1.5, fc.target.y);
  }

  zoomFreeCam(deltaY) {
    if (this.cameraMode !== 'freecam' || !this.freeCam) return;
    const factor = 1 + Math.sign(deltaY) * Math.min(0.22, Math.abs(deltaY) * 0.0012);
    this.freeCam.dist = THREE.MathUtils.clamp(this.freeCam.dist * factor, 7, 380);
  }

  // =========================================================================
  // REALISTIC COMMERCIAL 747 GROUND OPERATIONS:
  //   1. 'cargo-unload' (Boeing 747-400F): Opens Nose Cargo Door -> Main-Deck
  //      Scissor-Lift High-Loader + Flatbed Cargo Truck drive up -> Bridge lifts
  //      flush to nose sill -> 4 ULD Air-Freight Containers roll out of the nose,
  //      lower on the rear scissor elevator & load onto the Flatbed Truck -> Depart!
  //   2. 'pax-disembark' (Boeing 747-400): Motorized Passenger Airstairs Truck
  //      docks to Port L1 Door + Airport Apron Shuttle Bus pulls up & opens sliding
  //      doors -> 16 animated 3D passengers with rolling luggage descend the stairs
  //      step-by-step & board the Shuttle Bus -> Depart!
  // =========================================================================
  cancelCommercialGroundOps() {
    if (this.groundOpsGroup) {
      this.scene.remove(this.groundOpsGroup);
      this.groundOpsGroup = null;
    }
    this.groundOps = null;
  }

  isCommercialGroundOpsActive() {
    return !!this.groundOps;
  }

  startCommercialGroundOps(type, physics, onStatus = null, onComplete = null) {
    this.cancelCommercialGroundOps();
    const anchor = new THREE.Group();
    anchor.position.set(physics.position.x, this.runway.elevation, physics.position.z);
    anchor.rotation.y = physics.yaw;
    this.scene.add(anchor);
    this.groundOpsGroup = anchor;

    const yellowGseMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42, metalness: 0.25 });
    const whiteCabMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.34, metalness: 0.18 });
    const blueStripeMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.22 });
    const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.55 });
    const rollerMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.72 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.85 });
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    const uldSilverMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.38, metalness: 0.55 });
    const uldOrangeMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.65 });
    const strapMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

    const makeWheel = (r = 0.42, w = 0.26) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 14), tireMat);
      m.rotation.z = Math.PI / 2;
      return m;
    };

    const beacons = [];

    if (type === 'cargo-unload') {
      // 1. MAIN-DECK SCISSOR-LIFT CARGO HIGH-LOADER
      const highLoader = new THREE.Group();
      const baseChassis = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.55, 6.8), yellowGseMat);
      baseChassis.position.set(0, 0.52, 0);
      highLoader.add(baseChassis);
      for (const [wx, wz] of [[-1.35, -2.4], [1.35, -2.4], [-1.35, 2.4], [1.35, 2.4]]) {
        const wh = makeWheel(0.42, 0.28);
        wh.position.set(wx, 0.42, wz);
        highLoader.add(wh);
      }
      // Side operator control cab + flashing amber GSE beacon
      const opCab = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.35, 1.4), whiteCabMat);
      opCab.position.set(1.55, 1.25, 1.8);
      const opGlass = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.55, 0.9), glassMat);
      opGlass.position.set(1.55, 1.55, 1.8);
      const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.22, 10), beaconMat);
      b1.position.set(1.55, 2.04, 1.8);
      beacons.push(b1);
      highLoader.add(opCab, opGlass, b1);

      // Front Hydraulic Roller Bridge (elevates flush to 747-400F nose sill at y = 2.00!)
      const frontBridge = new THREE.Group();
      const fbDeck = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.22, 3.6), rollerMat);
      const fbRailL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.35, 3.6), yellowGseMat);
      fbRailL.position.set(-1.32, 0.16, 0);
      const fbRailR = fbRailL.clone();
      fbRailR.position.x = 1.32;
      frontBridge.add(fbDeck, fbRailL, fbRailR);
      frontBridge.position.set(0, 0.95, 1.65);
      highLoader.add(frontBridge);

      // Rear Vertical Scissor Elevator Platform (lowers each ULD from y = 2.00 down to truck bed y = 1.05!)
      const rearElevator = new THREE.Group();
      const reDeck = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.22, 3.1), rollerMat);
      const reRailL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.35, 3.1), yellowGseMat);
      reRailL.position.set(-1.32, 0.16, 0);
      const reRailR = reRailL.clone();
      reRailR.position.x = 1.32;
      rearElevator.add(reDeck, reRailL, reRailR);
      rearElevator.position.set(0, 0.95, -1.75);
      highLoader.add(rearElevator);

      // Hydraulic Scissor Lift Struts (scale dynamically with bridge/elevator height!)
      const frontScissors = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, 0.18), darkSteelMat);
      frontScissors.position.set(0, 0.85, 1.65);
      const rearScissors = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, 0.18), darkSteelMat);
      rearScissors.position.set(0, 0.85, -1.75);
      highLoader.add(frontScissors, rearScissors);

      highLoader.position.set(0, 0, -28.0);
      anchor.add(highLoader);

      // 2. HEAVY AIRPORT FLATBED CARGO TRANSFER TRUCK (receives all 4 ULD pallets!)
      const cargoTruck = new THREE.Group();
      // Tractor cab at front (-Z of truck, facing away from nose so flatbed backs straight up to High-Loader!)
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.45, 2.15, 2.3), whiteCabMat);
      cab.position.set(0, 1.55, -4.6);
      const cabStripe = new THREE.Mesh(new THREE.BoxGeometry(2.50, 0.36, 2.34), blueStripeMat);
      cabStripe.position.set(0, 1.15, -4.6);
      const cabWin = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.78, 0.12), glassMat);
      cabWin.position.set(0, 1.95, -5.74);
      const b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.22, 10), beaconMat);
      b2.position.set(0, 2.74, -4.6);
      beacons.push(b2);
      // Long flatbed roller trailer (+Z toward High-Loader!)
      const bed = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.28, 7.6), darkSteelMat);
      bed.position.set(0, 0.92, 0.2);
      const bedRollers = new THREE.Mesh(new THREE.BoxGeometry(2.40, 0.08, 7.4), rollerMat);
      bedRollers.position.set(0, 1.08, 0.2);
      cargoTruck.add(cab, cabStripe, cabWin, b2, bed, bedRollers);
      for (const [wx, wz] of [[-1.25, -4.6], [1.25, -4.6], [-1.25, -1.2], [1.25, -1.2], [-1.25, 2.8], [1.25, 2.8]]) {
        const wh = makeWheel(0.46, 0.30);
        wh.position.set(wx, 0.46, wz);
        cargoTruck.add(wh);
      }
      cargoTruck.position.set(0, 0, -37.0);
      anchor.add(cargoTruck);

      // 3. FOUR HEAVY ULD AIR-FREIGHT CONTAINERS (roll out of 747-400F Nose -> High-Loader -> Flatbed Truck!)
      const ulds = [];
      for (let k = 0; k < 4; k++) {
        const uld = new THREE.Group();
        const isOrange = k % 2 === 1;
        const box = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.38, 1.55), isOrange ? uldOrangeMat : uldSilverMat);
        box.position.y = 0.69;
        const strap = new THREE.Mesh(new THREE.BoxGeometry(1.79, 1.42, 0.10), strapMat);
        strap.position.y = 0.69;
        uld.add(box, strap);
        uld.visible = false;
        anchor.add(uld);
        ulds.push({ mesh: uld, attachedToTruck: false, slotZ: -2.55 + k * 1.72 });
      }

      this.groundOps = {
        type,
        t: 0,
        lastPhase: '',
        beacons,
        highLoader,
        frontBridge,
        rearElevator,
        frontScissors,
        rearScissors,
        cargoTruck,
        ulds,
        onStatus,
        onComplete
      };
      onStatus?.('🚛 RAMP OPS: Opening 747-400F Nose Cargo Door — High-Loader approaching...');
      return true;
    }

    if (type === 'pax-disembark') {
      // 1. SELF-PROPELLED MOTORIZED AIRPORT PASSENGER AIRSTAIRS TRUCK (docks flush to Port L1 Door!)
      const airstairs = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.55, 2.1), whiteCabMat);
      base.position.set(-2.9, 0.55, 0);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(5.64, 0.22, 2.14), blueStripeMat);
      stripe.position.set(-2.9, 0.62, 0);
      const driverCab = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.15, 1.85), whiteCabMat);
      driverCab.position.set(-4.95, 1.25, 0);
      const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.55, 1.65), glassMat);
      cabGlass.position.set(-5.68, 1.42, 0);
      const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.22, 10), beaconMat);
      b1.position.set(-4.95, 1.94, 0);
      beacons.push(b1);
      airstairs.add(base, stripe, driverCab, cabGlass, b1);

      for (const [wx, wz] of [[-5.0, -0.95], [-5.0, 0.95], [-1.2, -0.95], [-1.2, 0.95]]) {
        const wh = makeWheel(0.38, 0.26);
        wh.rotation.y = Math.PI / 2;
        wh.position.set(wx, 0.38, wz);
        airstairs.add(wh);
      }

      // Upper rubber-bumpered landing canopy docking flush against 747-400 Port L1 Door (x = 0, y = 2.02!)
      const landing = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.16, 1.75), darkSteelMat);
      landing.position.set(-0.65, 2.02, 0);
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.05, 1.78), tireMat);
      bumper.position.set(-0.04, 2.95, 0);
      airstairs.add(landing, bumper);

      // 12 Realistic Stepped Aluminum Stairs descending from L1 Landing (-1.25, y=2.00) -> Tarmac (-5.8, y=0.14)!
      for (let s = 0; s < 12; s++) {
        const f = s / 11;
        const step = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 1.50), rollerMat);
        step.position.set(THREE.MathUtils.lerp(-1.35, -5.75, f), THREE.MathUtils.lerp(1.94, 0.18, f), 0);
        airstairs.add(step);
      }
      // Twin enclosed side stringers + safety-yellow handrails flanking the airstairs
      for (const sz of [-0.82, 0.82]) {
        const sideWall = new THREE.Mesh(new THREE.BoxGeometry(4.95, 0.95, 0.10), whiteCabMat);
        sideWall.position.set(-3.55, 1.38, sz);
        sideWall.rotation.z = 0.38;
        const rail = new THREE.Mesh(new THREE.BoxGeometry(5.00, 0.09, 0.14), yellowGseMat);
        rail.position.set(-3.55, 1.88, sz);
        rail.rotation.z = 0.38;
        airstairs.add(sideWall, rail);
      }

      airstairs.position.set(-10.5, 0, -9.15);
      anchor.add(airstairs);

      // 2. AIRPORT APRON PASSENGER SHUTTLE BUS (pulls up beside bottom of airstairs & opens sliding doors!)
      const shuttleBus = new THREE.Group();
      const busBody = new THREE.Mesh(new THREE.BoxGeometry(2.75, 2.45, 9.6), whiteCabMat);
      busBody.position.set(0, 1.65, 0);
      const busStripe = new THREE.Mesh(new THREE.BoxGeometry(2.80, 0.42, 9.64), blueStripeMat);
      busStripe.position.set(0, 0.95, 0);
      const busWinL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 8.2), glassMat);
      busWinL.position.set(-1.39, 2.02, 0);
      const busWinR = busWinL.clone();
      busWinR.position.x = 1.39;
      const busFrontWin = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.15, 0.10), glassMat);
      busFrontWin.position.set(0, 1.98, 4.81);
      const busDoorOpen = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.95, 2.1), new THREE.MeshBasicMaterial({ color: 0x0f172a }));
      busDoorOpen.position.set(1.37, 1.40, 0);
      busDoorOpen.visible = false;
      const b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.22, 10), beaconMat);
      b2.position.set(0, 2.98, 3.8);
      beacons.push(b2);
      shuttleBus.add(busBody, busStripe, busWinL, busWinR, busFrontWin, busDoorOpen, b2);
      for (const [wx, wz] of [[-1.35, -3.2], [1.35, -3.2], [-1.35, 3.2], [1.35, 3.2]]) {
        const wh = makeWheel(0.45, 0.28);
        wh.position.set(wx, 0.45, wz);
        shuttleBus.add(wh);
      }
      shuttleBus.position.set(-10.8, 0, -28.0);
      anchor.add(shuttleBus);

      // 3. 16 ANIMATED 3D DISEMBARKING PASSENGERS WITH ROLLING CARRY-ON SUITCASES!
      const paxColors = [0x1d4ed8, 0xdc2626, 0x0f766e, 0x7c3aed, 0xd97706, 0x334155, 0xbe185d, 0x15803d];
      const skinMat = new THREE.MeshStandardMaterial({ color: 0xfdba74, roughness: 0.75 });
      const luggageMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55 });
      const passengers = [];
      for (let i = 0; i < 16; i++) {
        const pax = new THREE.Group();
        const torsoMat = new THREE.MeshStandardMaterial({ color: paxColors[i % paxColors.length], roughness: 0.75 });
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), skinMat);
        head.position.y = 1.48;
        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.56, 0.20), torsoMat);
        torso.position.y = 1.05;
        const legL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 0.14), darkSteelMat);
        legL.position.set(-0.08, 0.36, 0);
        const legR = legL.clone();
        legR.position.x = 0.08;
        const bag = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.28), luggageMat);
        bag.position.set(0.24, 0.24, 0.12);
        pax.add(head, torso, legL, legR, bag);
        pax.visible = false;
        anchor.add(pax);
        passengers.push({ mesh: pax, legL, legR, delay: i * 0.52 });
      }

      this.groundOps = {
        type,
        t: 0,
        lastPhase: '',
        beacons,
        airstairs,
        shuttleBus,
        busDoorOpen,
        passengers,
        onStatus,
        onComplete
      };
      onStatus?.('🚶 CABIN CREW: Airstairs & Airport Shuttle Bus approaching Port L1 Door...');
      return true;
    }
    return false;
  }

  _updateCommercialGroundOps(dt, physics, timeSec) {
    const ops = this.groundOps;
    if (!ops) return;

    // Auto-cancel if player applies throttle or lifts off!
    if (!physics.onGround || physics.throttle > 0.15 || physics.speed > 4) {
      this.cancelCommercialGroundOps();
      return;
    }

    ops.t += dt;
    const t = ops.t;

    // Flash amber airport GSE beacons
    const blink = (Math.sin(timeSec * 14) > 0);
    for (const b of ops.beacons) {
      b.material.color.setHex(blink ? 0xf59e0b : 0x78350f);
    }

    if (ops.type === 'cargo-unload') {
      // Phase 1 (0..2.2s): Open Nose Door + High-Loader & Flatbed Truck drive up to nose!
      // Phase 2 (2.2..4.2s): High-Loader scissor bridge elevates flush to 747-400F nose sill!
      // Phase 3 (4.2..17.8s): 4 ULD Containers roll out of open nose -> lower -> load onto Flatbed Truck!
      // Phase 4 (17.8..21.5s): Lower bridge, Truck & High-Loader depart, Nose Door closes!
      let noseTarget = 0;
      let bridgeH = 0.95;
      let elevH = 0.95;

      if (t < 2.2) {
        const f = THREE.MathUtils.smoothstep(t / 2.2, 0, 1);
        noseTarget = f;
        ops.highLoader.position.z = THREE.MathUtils.lerp(-28.0, -14.6, f);
        ops.cargoTruck.position.z = THREE.MathUtils.lerp(-37.0, -21.8, f);
      } else if (t < 4.2) {
        noseTarget = 1.0;
        const f = THREE.MathUtils.smoothstep((t - 2.2) / 2.0, 0, 1);
        bridgeH = THREE.MathUtils.lerp(0.95, 2.02, f);
        elevH = bridgeH;
        if (ops.lastPhase !== 'elevate') {
          ops.lastPhase = 'elevate';
          ops.onStatus?.('🚛 RAMP OPS: High-Loader locked to Nose Sill — Elevating roller bridge...');
        }
      } else if (t < 17.8) {
        noseTarget = 1.0;
        bridgeH = 2.02;
        const uldDur = 3.4;
        const elapsed = t - 4.2;
        const activeIdx = Math.min(3, Math.floor(elapsed / uldDur));
        const localT = (elapsed - activeIdx * uldDur) / uldDur;

        if (ops.lastPhase !== `uld_${activeIdx}`) {
          ops.lastPhase = `uld_${activeIdx}`;
          ops.onStatus?.(`📦 UNLOADING ULD PALLET ${activeIdx + 1}/4: Nose Tunnel → High-Loader → Cargo Truck`);
        }

        // Keep already-unloaded ULDs parked cleanly on the Flatbed Truck!
        for (let k = 0; k < activeIdx; k++) {
          const u = ops.ulds[k];
          if (!u.attachedToTruck) {
            u.attachedToTruck = true;
            ops.cargoTruck.add(u.mesh);
            u.mesh.position.set(0, 1.12, u.slotZ);
            u.mesh.visible = true;
          }
        }

        // Animate active ULD container k = activeIdx
        const cur = ops.ulds[activeIdx];
        cur.mesh.visible = true;
        if (localT < 0.38) {
          // Roll out of 747-400F Nose Cargo Tunnel onto High-Loader elevated rear elevator!
          const p = THREE.MathUtils.smoothstep(localT / 0.38, 0, 1);
          elevH = 2.02;
          cur.mesh.position.set(0, 2.12, THREE.MathUtils.lerp(-9.8, -16.35, p));
        } else if (localT < 0.68) {
          // Lower High-Loader rear scissor elevator down to Flatbed Truck bed height!
          const p = THREE.MathUtils.smoothstep((localT - 0.38) / 0.30, 0, 1);
          elevH = THREE.MathUtils.lerp(2.02, 1.04, p);
          cur.mesh.position.set(0, elevH + 0.10, -16.35);
        } else {
          // Roll ULD off lowered elevator onto the waiting Flatbed Cargo Truck!
          const p = THREE.MathUtils.smoothstep((localT - 0.68) / 0.32, 0, 1);
          elevH = 1.04;
          const targetWorldZ = ops.cargoTruck.position.z + cur.slotZ;
          cur.mesh.position.set(0, 1.12, THREE.MathUtils.lerp(-16.35, targetWorldZ, p));
        }
      } else if (t < 21.5) {
        // Attach final ULD #4 to Flatbed Truck so it drives away with all 4 ULDs!
        for (const u of ops.ulds) {
          if (!u.attachedToTruck) {
            u.attachedToTruck = true;
            ops.cargoTruck.add(u.mesh);
            u.mesh.position.set(0, 1.12, u.slotZ);
            u.mesh.visible = true;
          }
        }
        const f = THREE.MathUtils.smoothstep((t - 17.8) / 3.7, 0, 1);
        bridgeH = THREE.MathUtils.lerp(2.02, 0.95, Math.min(1, f * 2.2));
        elevH = 0.95;
        noseTarget = 1.0 - THREE.MathUtils.smoothstep(Math.max(0, (f - 0.35) / 0.65), 0, 1);
        ops.cargoTruck.position.z = THREE.MathUtils.lerp(-21.8, -42.0, f);
        ops.cargoTruck.position.x = THREE.MathUtils.lerp(0, 5.5, f * f);
        ops.highLoader.position.z = THREE.MathUtils.lerp(-14.6, -28.0, Math.max(0, (f - 0.15) / 0.85));
        if (ops.lastPhase !== 'depart') {
          ops.lastPhase = 'depart';
          ops.onStatus?.('✅ ALL 4 ULDs LOADED ONTO FREIGHT TRUCK — Closing 747-400F Nose Door...');
        }
      } else {
        const doneCb = ops.onComplete;
        this.cancelCommercialGroundOps();
        doneCb?.('cargo-unload');
        return;
      }

      ops.frontBridge.position.y = bridgeH;
      ops.rearElevator.position.y = elevH;
      ops.frontScissors.scale.y = Math.max(0.3, bridgeH - 0.55);
      ops.frontScissors.position.y = 0.55 + (bridgeH - 0.55) * 0.5;
      ops.rearScissors.scale.y = Math.max(0.3, elevH - 0.55);
      ops.rearScissors.position.y = 0.55 + (elevH - 0.55) * 0.5;
      this._groundOpsNoseTarget = noseTarget;
    } else if (ops.type === 'pax-disembark') {
      // Phase 1 (0..3.4s): Motorized Airstairs docks to Port L1 Door + Shuttle Bus pulls up & opens doors
      // Phase 2 (3.4..15.8s): 16 animated 3D passengers descend stairs & board the Airport Shuttle Bus!
      // Phase 3 (15.8..19.5s): Shuttle Bus closes doors & drives away, Airstairs pulls clear!
      if (t < 3.4) {
        const f = THREE.MathUtils.smoothstep(t / 3.4, 0, 1);
        ops.airstairs.position.x = THREE.MathUtils.lerp(-10.5, -1.18, f);
        ops.shuttleBus.position.z = THREE.MathUtils.lerp(-28.0, -9.15, f);
      } else if (t < 15.8) {
        ops.airstairs.position.x = -1.18;
        ops.shuttleBus.position.z = -9.15;
        ops.busDoorOpen.visible = true;
        const elapsed = t - 3.4;
        const pct = THREE.MathUtils.clamp(elapsed / 12.0, 0, 1);
        const paxCount = Math.round(pct * 403);
        const bucket = Math.floor(paxCount / 50);
        if (ops.lastPhase !== `pax_${bucket}`) {
          ops.lastPhase = `pax_${bucket}`;
          ops.onStatus?.(`🚶 DISEMBARKING 747-400 AT L1: ${paxCount} / 403 Passengers boarding Shuttle Bus...`);
        }

        for (const p of ops.passengers) {
          const pt = (elapsed - p.delay) / 4.2;
          if (pt < 0 || pt > 1) {
            p.mesh.visible = false;
            continue;
          }
          p.mesh.visible = true;
          const stride = Math.sin(elapsed * 11 + p.delay * 5) * 0.45;
          p.legL.rotation.z = stride;
          p.legR.rotation.z = -stride;

          if (pt < 0.16) {
            // Step out of Port L1 Door onto airstairs landing
            const s = pt / 0.16;
            p.mesh.position.set(THREE.MathUtils.lerp(-1.15, -2.45, s), 2.04, -9.15);
            p.mesh.rotation.y = -Math.PI * 0.5;
          } else if (pt < 0.68) {
            // Descend step-by-step down the sloped airstairs!
            const s = (pt - 0.16) / 0.52;
            p.mesh.position.set(
              THREE.MathUtils.lerp(-2.45, -6.95, s),
              THREE.MathUtils.lerp(2.04, 0.08, s),
              -9.15 + Math.sin(s * Math.PI) * 0.18
            );
            p.mesh.rotation.y = -Math.PI * 0.5;
          } else {
            // Walk across the tarmac lane & step inside the open Airport Shuttle Bus doors!
            const s = (pt - 0.68) / 0.32;
            p.mesh.position.set(THREE.MathUtils.lerp(-6.95, -9.55, s), 0.05, -9.15);
            p.mesh.rotation.y = -Math.PI * 0.5;
          }
        }
      } else if (t < 19.5) {
        ops.busDoorOpen.visible = false;
        for (const p of ops.passengers) p.mesh.visible = false;
        const f = THREE.MathUtils.smoothstep((t - 15.8) / 3.7, 0, 1);
        ops.shuttleBus.position.z = THREE.MathUtils.lerp(-9.15, 14.0, f);
        ops.airstairs.position.x = THREE.MathUtils.lerp(-1.18, -11.5, Math.max(0, (f - 0.15) / 0.85));
        if (ops.lastPhase !== 'pax_depart') {
          ops.lastPhase = 'pax_depart';
          ops.onStatus?.('✅ ALL 403 PASSENGERS ABOARD SHUTTLE BUS — Clearing L1 Airstairs...');
        }
      } else {
        const doneCb = ops.onComplete;
        this.cancelCommercialGroundOps();
        doneCb?.('pax-disembark');
        return;
      }
    }
  }

  update(dt, physics, timeSec, allowCombat = false, onMissileEvent = null) {
    // Update Day & Night cycle, live PAPI lights, approach strobes, flares, tow tug, commercial ground ops & combat
    this._updateDayNightCycle(dt, physics, timeSec);
    this._updateFlares(dt);
    this._updateTowTug(dt, physics, timeSec);
    this._groundOpsNoseTarget = 0;
    this._updateCommercialGroundOps(dt, physics, timeSec);
    this.commercialGSE?.update(dt);
    this.commercialAI?.update(dt, timeSec, physics);
    this._updateMapDynamics(dt, physics, allowCombat, onMissileEvent);

    // Update explosion particles & dramatic blast camera if crashed
    if (this.explosionActive) {
      this.explosionTime += dt;
      for (const p of this.explosionParticles) {
        p.life -= dt;
        if (p.life <= 0) {
          p.mesh.visible = false;
          continue;
        }
        const ratio = Math.max(0, p.life / p.maxLife);
        if (p.isShockwave) {
          p.mesh.scale.addScalar(dt * 24);
          p.mesh.material.opacity = ratio * 0.85;
        } else {
          p.mesh.position.addScaledVector(p.vel, dt);
          p.vel.y -= (p.isDebris ? 28 : 5) * dt;
          p.vel.multiplyScalar(0.985);
          if (p.isDebris) {
            p.mesh.rotation.x += p.rotSpeed * dt;
            p.mesh.rotation.y += p.rotSpeed * dt;
          } else {
            p.mesh.scale.multiplyScalar(1 + dt * 0.9);
          }
          p.mesh.material.opacity = Math.min(1, ratio * 1.4);
        }
      }

      // Camera pull-back + subtle blast shake looking at explosion
      const shake = Math.max(0, 1 - this.explosionTime * 1.1) * 1.4;
      const sx = (Math.random() - 0.5) * shake;
      const sy = (Math.random() - 0.5) * shake;
      this.camera.position.lerp(
        new THREE.Vector3(this.explosionPos.x + 26, Math.max(18, this.explosionPos.y + 18), this.explosionPos.z + 36),
        1 - Math.exp(-2.5 * dt)
      );
      this.camera.position.x += sx;
      this.camera.position.y += sy;
      this.camera.lookAt(this.explosionPos);
      return;
    }

    // Sync aircraft transform
    this.aircraft.position.copy(physics.position);
    this.aircraft.quaternion.copy(physics.getQuaternion());

    // Animate afterburner flames (dim when idle on runway)
    const isIdle = physics.onGround && physics.throttle < 0.08;
    const boostScale = physics.isBoosting ? 2.15 : (isIdle ? 0.15 : 0.45 + physics.throttle * 0.8);
    const flicker = 0.88 + Math.sin(timeSec * 48) * 0.14;
    this.flameMat.color.setHex(physics.isBoosting ? 0xfbbf24 : 0x38bdf8);
    for (const f of this.flames) {
      f.scale.set(1, 1, boostScale * flicker);
    }

    // Animate retractable landing gear
    const targetGear = physics.gearDown ? 1.0 : 0.0;
    this.gearDeployAnim = THREE.MathUtils.lerp(this.gearDeployAnim, targetGear, 1 - Math.exp(-6 * dt));
    if (this.landingGearGroup) {
      this.landingGearGroup.visible = this.gearDeployAnim > 0.04;
      this.landingGearGroup.scale.y = Math.max(0.05, this.gearDeployAnim);
      this.landingGearGroup.position.y = (1 - this.gearDeployAnim) * 0.85;
    }

    // Spin turboprop propellers (e.g. C-130 Hercules)
    if (this.propellers && this.propellers.length > 0) {
      const spinRate = 10 + physics.throttle * 28 + (physics.isBoosting ? 18 : 0);
      for (const prop of this.propellers) {
        prop.rotation.z += dt * spinRate;
      }
    }

    // Drive live working Ailerons, Flaps, Bomb/Missile Bay Doors & B-1B Variable-Sweep Wings!
    if (this.aircraftControls) {
      this.aircraftControls.setAilerons(THREE.MathUtils.clamp(-physics.roll * 1.45, -1, 1));
      const targetFlap = physics.flapsDown ? 1.0 : 0.0;
      this.flapAnim = THREE.MathUtils.lerp(this.flapAnim || 0, targetFlap, 1 - Math.exp(-6 * dt));
      this.aircraftControls.setFlaps(this.flapAnim);

      if (this.bayDoorTimer > 0) this.bayDoorTimer = Math.max(0, this.bayDoorTimer - dt);
      const isA10Brake = this.activeAircraftId === 'a10' && physics.braking;
      const targetDoor = Math.max(
        (this.bayDoorTimer > 0 || isA10Brake) ? 1.0 : 0.0,
        this._groundOpsNoseTarget || 0,
        this._playerGseNoseTarget || 0
      );
      this.bayDoorAnim = THREE.MathUtils.lerp(this.bayDoorAnim || 0, targetDoor, 1 - Math.exp(-5.5 * dt));
      this.aircraftControls.setDoors(this.bayDoorAnim);
    }
    if (this.aircraftSwingWings) {
      // B-1B Lancer automatic speed-based variable-sweep wings (15° expanded slow/ground -> 67.5° swept fast!)
      const sweepTarget = physics.onGround
        ? 0.0
        : THREE.MathUtils.clamp((physics.speed - 65) / 145, 0, 1);
      this._b1SweepAnim = THREE.MathUtils.lerp(this._b1SweepAnim || 0, sweepTarget, 1 - Math.exp(-3.5 * dt));
      this.aircraftSwingWings.setSweep(this._b1SweepAnim);
    }

    // Rotate control tower radar
    if (this.radarDish) {
      this.radarDish.rotation.y += dt * 1.6;
    }

    // Rotate active ring gently (Trick mode)
    if (this.rings.length > 0) {
      const activeRing = this.rings[this.activeRingIndex];
      activeRing.mesh.rotation.z += dt * 1.1;
    }

    // Update contrails (only visible when flying fast)
    const showTrails = !physics.onGround && physics.speed > 55;
    this.trailLineLeft.visible = showTrails;
    this.trailLineRight.visible = showTrails;

    const lp = new THREE.Vector3();
    const rp = new THREE.Vector3();
    this.leftWingtip.getWorldPosition(lp);
    this.rightWingtip.getWorldPosition(rp);

    this.trailPointsLeft.push(lp);
    this.trailPointsRight.push(rp);
    if (this.trailPointsLeft.length > this.maxTrailLength) {
      this.trailPointsLeft.shift();
      this.trailPointsRight.shift();
    }

    const updateLine = (line, pts) => {
      const arr = line.geometry.attributes.position.array;
      for (let i = 0; i < this.maxTrailLength; i++) {
        const pt = pts[Math.min(i, pts.length - 1)] || physics.position;
        arr[i * 3] = pt.x;
        arr[i * 3 + 1] = pt.y;
        arr[i * 3 + 2] = pt.z;
      }
      line.geometry.attributes.position.needsUpdate = true;
    };
    updateLine(this.trailLineLeft, this.trailPointsLeft);
    updateLine(this.trailLineRight, this.trailPointsRight);

    // Subtle ocean shimmer movement
    this.ocean.position.y = Math.sin(timeSec * 0.8) * 0.35;

    // Camera follow
    const q = physics.getQuaternion();
    if (this.cameraMode === 'chase') {
      let idealPos, idealLook;
      if (this.groundOps && this.groundOpsGroup) {
        // Cinematic front-3/4 Ramp Operations camera showcasing Nose Cargo Unload or Port L1 Pax Disembark!
        const isCargo = this.groundOps.type === 'cargo-unload';
        const localCam = isCargo
          ? new THREE.Vector3(-14.5, 6.2, -26.5)
          : new THREE.Vector3(-17.5, 5.4, -18.5);
        const localLook = isCargo
          ? new THREE.Vector3(0, 1.8, -14.5)
          : new THREE.Vector3(-5.2, 1.6, -9.15);
        idealPos = localCam.applyAxisAngle(new THREE.Vector3(0, 1, 0), physics.yaw).add(this.groundOpsGroup.position);
        idealLook = localLook.applyAxisAngle(new THREE.Vector3(0, 1, 0), physics.yaw).add(this.groundOpsGroup.position);
      } else {
        const idealOffset = new THREE.Vector3(0, 4.4, 17.5).applyQuaternion(q);
        idealPos = physics.position.clone().add(idealOffset);
        idealLook = physics.position.clone().add(
          new THREE.Vector3(0, 1.2, -36).applyQuaternion(q)
        );
      }

      const lerpAmt = 1 - Math.exp(-6.5 * dt);
      this._camPos.lerp(idealPos, lerpAmt);
      this._camLook.lerp(idealLook, lerpAmt);

      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camLook);
    } else if (this.cameraMode === 'freecam' && this.freeCam) {
      // Mouse-Controlled Free Cam (Left-drag orbit, Right-drag/Shift-drag pan, Scroll wheel zoom!)
      const fc = this.freeCam;
      const cosP = Math.cos(fc.pitch);
      const desiredPos = new THREE.Vector3(
        fc.target.x + Math.sin(fc.yaw) * cosP * fc.dist,
        Math.max(this.runway.elevation + 1.2, fc.target.y + Math.sin(fc.pitch) * fc.dist),
        fc.target.z + Math.cos(fc.yaw) * cosP * fc.dist
      );
      const lerpAmt = 1 - Math.exp(-12 * dt);
      this._camPos.lerp(desiredPos, lerpAmt);
      this._camLook.lerp(fc.target, lerpAmt);
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camLook);
    } else {
      // First-person cockpit view
      const eyeOffset = new THREE.Vector3(0, 1.1, -1.8).applyQuaternion(q);
      this.camera.position.copy(physics.position).add(eyeOffset);
      this.camera.quaternion.copy(q);
    }

    // Dynamic FOV kick on boost
    const targetFov = physics.isBoosting ? 78 : 64 + physics.throttle * 5;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-5 * dt));
      this.camera.updateProjectionMatrix();
    }
  }

  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
