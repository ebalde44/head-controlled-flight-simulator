import * as THREE from 'three';
import {
  buildB747Blueprint,
  buildB747FreighterBlueprint,
  buildA320Blueprint,
  buildCessnaTrainerBlueprint
} from './blueprintModels.js';

const AI_SCALE = 0.92; // Exact 1:1 blueprint scale matching player aircraft!

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function buildBlueprintForAI(aircraftId) {
  if (aircraftId === 'b747') return { bp: buildB747Blueprint(), gearY: 0.04, cruiseSpd: 68, taxiSpd: 11, rotSpd: 44 };
  if (aircraftId === 'b747f') return { bp: buildB747FreighterBlueprint(), gearY: 0.04, cruiseSpd: 66, taxiSpd: 10.5, rotSpd: 45 };
  if (aircraftId === 'cessna172') return { bp: buildCessnaTrainerBlueprint(), gearY: 0.04, cruiseSpd: 48, taxiSpd: 9.5, rotSpd: 26 };
  return { bp: buildA320Blueprint(), gearY: 0.04, cruiseSpd: 64, taxiSpd: 11, rotSpd: 40 };
}

export class CommercialAITrafficManager {
  constructor(parentGroup, airports, parkingBays, gseManager) {
    this.parentGroup = parentGroup;
    this.airports = airports;
    this.parkingBays = parkingBays;
    this.gseManager = gseManager;
    this.root = new THREE.Group();
    this.parentGroup.add(this.root);

    this.planes = [];
    this.occupiedBays = new Map(); // bay.id -> callsign
    this._spawnInitialFleet();
  }

  _getAirportById(id) {
    return this.airports.find((a) => a.id === id) || this.airports[0];
  }

  _pickNextDestination(currentAirport) {
    const others = this.airports.filter((a) => a.id !== currentAirport.id);
    if (others.length === 0) return currentAirport;
    return others[Math.floor(Math.random() * others.length)];
  }

  _getParallelTaxiX(airport) {
    return airport.id === 'OCULUS INTL' ? 56 : (airport.x + 38);
  }

  _getSouthConnectorZ(airport) {
    return airport.id === 'OCULUS INTL' ? 190 : ((airport.zStart + airport.zEnd) * 0.5 + 108);
  }

  _getNorthConnectorZ(airport) {
    return airport.id === 'OCULUS INTL' ? -85 : ((airport.zStart + airport.zEnd) * 0.5 - 92);
  }

  _claimOpenBay(airportId, isCargo, callsign, playerPos = null) {
    const candidates = this.parkingBays.filter((b) => {
      if ((b.airportId || 'OCULUS INTL') !== airportId) return false;
      if (!!b.isCargo !== !!isCargo) return false;
      if (this.occupiedBays.has(b.id)) return false;
      // Do not park on top of the player!
      if (playerPos && Math.hypot(playerPos.x - b.x, playerPos.z - b.z) < 22) return false;
      return true;
    });
    const picked = candidates[0] || this.parkingBays.find(
      (b) => (b.airportId || 'OCULUS INTL') === airportId && !this.occupiedBays.has(b.id)
    );
    if (picked) this.occupiedBays.set(picked.id, callsign);
    return picked || null;
  }

  _releaseBay(bayId) {
    if (bayId) this.occupiedBays.delete(bayId);
  }

  _spawnInitialFleet() {
    const oculus = this.airports[0];
    const north = this.airports[1] || oculus;
    const west = this.airports[2] || oculus;
    const south = this.airports[3] || oculus;

    const specs = [
      // 1. A320neo parked at GATE A4 at OCULUS INTL — gets Fuel Truck + Pushback Tug, then taxis & takes off!
      { callsign: 'OCULUS 402', aircraftId: 'a320',      initState: 'PARKED',  airport: oculus, dest: north, bayId: 'GATE A4', stayTime: 18 },
      // 2. 747-400F parked at CARGO 2 at OCULUS INTL — gets High Loader + Cargo Truck unload + Pushback Tug!
      { callsign: 'CARGO 74F',  aircraftId: 'b747f',     initState: 'PARKED',  airport: oculus, dest: west,  bayId: 'CARGO 2', stayTime: 32 },
      // 3. Cessna 172 entering Left Traffic Pattern at OCULUS INTL — lands, taxis, parks & gets Compact Tug!
      { callsign: 'SKYHAWK 72', aircraftId: 'cessna172', initState: 'PATTERN_DOWNWIND', airport: west, dest: oculus, stayTime: 22 },
      // 4. Boeing 747-400 cruising inbound to OCULUS INTL
      { callsign: 'OCULUS 747', aircraftId: 'b747',      initState: 'CRUISE',  airport: north,  dest: oculus, cruiseAlt: 155, stayTime: 26 },
      // 5. Airbus A320neo cruising WESTCOAST -> NORTH BAY
      { callsign: 'APEX 320',   aircraftId: 'a320',      initState: 'CRUISE',  airport: west,   dest: north,  cruiseAlt: 185, stayTime: 24 },
      // 6. Boeing 747-400F cruising SOUTH HARBOR -> WESTCOAST
      { callsign: 'CARGO 88F',  aircraftId: 'b747f',     initState: 'CRUISE',  airport: south,  dest: west,   cruiseAlt: 170, stayTime: 28 }
    ];

    for (const sp of specs) {
      const { bp, gearY, cruiseSpd, taxiSpd, rotSpd } = buildBlueprintForAI(sp.aircraftId);
      bp.group.scale.setScalar(AI_SCALE);

      const wrap = new THREE.Group();
      wrap.add(bp.group);

      // Subtle flashing anti-collision strobe on top
      const strobe = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xff3b30 })
      );
      strobe.position.set(0, sp.aircraftId === 'cessna172' ? 2.2 : 4.2, 0.5);
      wrap.add(strobe);
      this.root.add(wrap);

      const plane = {
        callsign: sp.callsign,
        aircraftId: sp.aircraftId,
        isCargo: sp.aircraftId === 'b747f',
        mesh: wrap,
        bp,
        gear: bp.gear,
        controls: bp.controls || null,
        props: bp.props || [],
        strobe,
        gearY,
        cruiseSpd,
        taxiSpd,
        rotSpd,
        cruiseAlt: sp.cruiseAlt || 160,
        origin: sp.airport,
        dest: sp.dest,
        state: sp.initState,
        bay: null,
        stayDuration: sp.stayTime || 25,
        stayTimer: 0,
        gseRequested: false,
        pushbackRequested: false,
        noseDoorTarget: 0,
        noseDoorAnim: 0,
        gearAnim: 1,
        flapAnim: 0,
        speed: 0,
        yaw: 0,
        pitch: 0,
        roll: 0,
        waypoints: [],
        holdTimer: 0
      };

      if (sp.initState === 'PARKED') {
        const bay = this.parkingBays.find((b) => b.id === sp.bayId)
          || this._claimOpenBay(sp.airport.id, plane.isCargo, sp.callsign);
        if (bay) {
          this.occupiedBays.set(bay.id, sp.callsign);
          plane.bay = bay;
          wrap.position.set(bay.x, sp.airport.elevation + gearY, bay.z);
          // Facing East (-Math.PI/2) nose-in toward Terminal / Cargo Dock!
          plane.yaw = -Math.PI * 0.5;
          wrap.rotation.set(0, plane.yaw, 0);
        }
      } else if (sp.initState === 'PATTERN_DOWNWIND') {
        const d = sp.dest;
        const cz = (d.zStart + d.zEnd) * 0.5;
        wrap.position.set(d.x - 190, d.elevation + 72, cz - 40);
        plane.yaw = Math.PI; // Heading South on Left Downwind for RWY 36!
        plane.speed = cruiseSpd * 0.72;
        wrap.rotation.set(0, plane.yaw, 0);
      } else {
        // Start mid-cruise between origin and destination
        const p0 = new THREE.Vector3(sp.airport.x, sp.airport.elevation + plane.cruiseAlt, (sp.airport.zStart + sp.airport.zEnd) * 0.5);
        const p1 = new THREE.Vector3(sp.dest.x - 190, sp.dest.elevation + 78, (sp.dest.zStart + sp.dest.zEnd) * 0.5);
        wrap.position.lerpVectors(p0, p1, 0.35 + Math.random() * 0.25);
        plane.speed = cruiseSpd;
        plane.gearAnim = 0;
        if (plane.gear) plane.gear.visible = false;
      }

      this.planes.push(plane);
    }
  }

  // Check if any AI aircraft or player is occupying the airport's runway or on short final
  isRunwayBusy(airportId, excludeCallsign = null, playerPhysics = null) {
    const ap = this._getAirportById(airportId);
    if (!ap) return false;
    const minZ = Math.min(ap.zStart, ap.zEnd) - 35;
    const maxZ = Math.max(ap.zStart, ap.zEnd) + 55;

    // 1. Check player aircraft on runway or short final
    if (playerPhysics && !playerPhysics.crashed) {
      const pp = playerPhysics.position;
      if (Math.abs(pp.x - ap.x) < 34 && pp.z >= minZ && pp.z <= maxZ + 180 && pp.y < ap.elevation + 55) {
        return true;
      }
    }

    // 2. Check other AI aircraft
    for (const p of this.planes) {
      if (p.callsign === excludeCallsign) continue;
      if (p.state === 'TAKEOFF_ROLL' || p.state === 'LANDING_ROLLOUT') {
        const targetAp = p.state === 'TAKEOFF_ROLL' ? p.origin : p.dest;
        if (targetAp.id === airportId) return true;
      }
      if (p.state === 'PATTERN_FINAL' && p.dest.id === airportId) {
        const distToThresh = Math.hypot(p.mesh.position.x - ap.x, p.mesh.position.z - ap.zStart);
        if (distToThresh < 260) return true;
      }
    }
    return false;
  }

  // Real ATC traffic advisory for player when requesting takeoff or landing clearance!
  getTrafficAdvisory(airportId, playerPos) {
    const ap = this._getAirportById(airportId);
    if (!ap) return null;

    let closest = null;
    let bestDist = Infinity;
    for (const p of this.planes) {
      if (p.state === 'PARKED') continue;
      const d = Math.hypot(p.mesh.position.x - ap.x, p.mesh.position.z - ap.zStart);
      if (d < 900 && d < bestDist) {
        bestDist = d;
        closest = p;
      }
    }
    if (!closest) return null;

    const acName = closest.aircraftId === 'b747' ? '747' : (closest.aircraftId === 'b747f' ? '747 Freighter' : (closest.aircraftId === 'cessna172' ? 'Skyhawk' : 'A320'));
    if (closest.state === 'TAKEOFF_ROLL' && closest.origin.id === airportId) {
      return { holdShort: true, text: `Hold short Runway 36, traffic ${closest.callsign} (${acName}) departing.` };
    }
    if (closest.state === 'LANDING_ROLLOUT' && closest.dest.id === airportId) {
      return { holdShort: true, text: `Hold short Runway 36, traffic ${closest.callsign} (${acName}) rolling out on runway.` };
    }
    if (closest.state === 'PATTERN_FINAL' && closest.dest.id === airportId && bestDist < 280) {
      return { holdShort: true, text: `Traffic ${closest.callsign} (${acName}) on short final Runway 36 — expect sequencing.` };
    }
    if (closest.state === 'PATTERN_DOWNWIND' || closest.state === 'PATTERN_BASE' || closest.state === 'PATTERN_FINAL') {
      const leg = closest.state.replace('PATTERN_', '').toLowerCase();
      return { holdShort: false, text: `Traffic advisory: ${closest.callsign} (${acName}) on ${leg} for ${closest.dest.id}.` };
    }
    return null;
  }

  getRadarContacts() {
    return this.planes.map((p) => ({
      x: p.mesh.position.x,
      z: p.mesh.position.z,
      y: p.mesh.position.y,
      yaw: p.yaw,
      callsign: p.callsign,
      aircraftId: p.aircraftId,
      state: p.state,
      altFt: Math.max(0, Math.round((p.mesh.position.y - 14.0) * 12)),
      onGround: ['PARKED', 'PUSHBACK', 'TAXI_OUT', 'HOLD_SHORT', 'TAKEOFF_ROLL', 'LANDING_ROLLOUT', 'TAXI_IN'].includes(p.state),
      isCommercialAI: true
    }));
  }

  _flyToward(p, tx, ty, tz, speed, dt, turnRate = 1.1) {
    const pos = p.mesh.position;
    const dx = tx - pos.x;
    const dy = ty - pos.y;
    const dz = tz - pos.z;
    const horiz = Math.hypot(dx, dz);
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1.5) return true;

    const desiredYaw = Math.atan2(-dx, -dz);
    const yawDiff = normalizeAngle(desiredYaw - p.yaw);
    p.yaw = normalizeAngle(p.yaw + THREE.MathUtils.clamp(yawDiff, -turnRate * dt, turnRate * dt));

    const desiredPitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.max(10, horiz)), -0.26, 0.28);
    p.pitch = THREE.MathUtils.lerp(p.pitch, desiredPitch, Math.min(1, dt * 3.0));

    const desiredRoll = THREE.MathUtils.clamp(yawDiff * 0.9, -0.45, 0.45);
    p.roll = THREE.MathUtils.lerp(p.roll, desiredRoll, Math.min(1, dt * 3.5));

    p.speed = THREE.MathUtils.lerp(p.speed, speed, Math.min(1, dt * 2.2));
    const fwdX = -Math.sin(p.yaw) * Math.cos(p.pitch);
    const fwdY = Math.sin(p.pitch);
    const fwdZ = -Math.cos(p.yaw) * Math.cos(p.pitch);

    pos.x += fwdX * p.speed * dt;
    pos.y += fwdY * p.speed * dt;
    pos.z += fwdZ * p.speed * dt;

    p.mesh.rotation.order = 'YXZ';
    p.mesh.rotation.set(p.pitch, p.yaw, p.roll);
    return horiz < 24 && Math.abs(dy) < 16;
  }

  _taxiAlongWaypoints(p, dt) {
    if (!p.waypoints || p.waypoints.length === 0) return true;
    const wp = p.waypoints[0];
    const pos = p.mesh.position;
    const dx = wp.x - pos.x;
    const dz = wp.z - pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 2.2) {
      pos.x = wp.x;
      pos.z = wp.z;
      p.waypoints.shift();
      return p.waypoints.length === 0;
    }

    const desiredYaw = Math.atan2(-dx, -dz);
    const diff = normalizeAngle(desiredYaw - p.yaw);
    p.yaw = normalizeAngle(p.yaw + THREE.MathUtils.clamp(diff, -2.0 * dt, 2.0 * dt));
    p.pitch = 0;
    p.roll = 0;
    p.mesh.rotation.order = 'YXZ';
    p.mesh.rotation.set(0, p.yaw, 0);

    const spd = p.taxiSpd * Math.max(0.4, Math.cos(Math.min(Math.abs(diff), Math.PI * 0.45)));
    const step = Math.min(dist, spd * dt);
    pos.x += (dx / dist) * step;
    pos.z += (dz / dist) * step;
    return false;
  }

  _buildTaxiOutRoute(p, airport) {
    const taxiX = this._getParallelTaxiX(airport);
    const southConnZ = this._getSouthConnectorZ(airport);
    const pts = [];
    pts.push({ x: taxiX, z: p.mesh.position.z });
    pts.push({ x: taxiX, z: southConnZ });
    pts.push({ x: airport.x + 28, z: southConnZ }); // Hold-short line!
    return pts;
  }

  update(dt, timeSec, playerPhysics = null) {
    const strobeOn = Math.floor(timeSec * 1.4) % 2 === 0;

    for (const p of this.planes) {
      if (p.strobe) p.strobe.visible = strobeOn;
      if (p.props && p.props.length > 0 && p.state !== 'PARKED') {
        for (const prop of p.props) prop.rotation.z += dt * 24;
      }

      // Smooth blueprint animations (gear, flaps, 747-400F nose door)
      const wantGear = ['PARKED', 'PUSHBACK', 'TAXI_OUT', 'HOLD_SHORT', 'TAKEOFF_ROLL', 'PATTERN_BASE', 'PATTERN_FINAL', 'LANDING_ROLLOUT', 'TAXI_IN'].includes(p.state) ? 1 : 0;
      const wantFlaps = ['TAKEOFF_ROLL', 'CLIMB', 'PATTERN_BASE', 'PATTERN_FINAL', 'LANDING_ROLLOUT'].includes(p.state) ? 1 : 0;
      p.gearAnim = THREE.MathUtils.lerp(p.gearAnim, wantGear, Math.min(1, dt * 3.5));
      if (p.gear) {
        p.gear.visible = p.gearAnim > 0.05;
        p.gear.scale.y = Math.max(0.05, p.gearAnim);
      }
      p.flapAnim = THREE.MathUtils.lerp(p.flapAnim, wantFlaps, Math.min(1, dt * 3.5));
      p.noseDoorAnim = THREE.MathUtils.lerp(p.noseDoorAnim, p.noseDoorTarget, Math.min(1, dt * 3.5));
      if (p.controls) {
        p.controls.setFlaps?.(p.flapAnim);
        p.controls.setDoors?.(p.noseDoorAnim);
        p.controls.setAilerons?.(THREE.MathUtils.clamp(-p.roll * 1.6, -1, 1));
      }

      // ---- STATE MACHINE ----
      if (p.state === 'PARKED') {
        p.stayTimer += dt;
        // Request real GSE ground service at OCULUS INTL shortly after parking!
        if (!p.gseRequested && p.stayTimer > 2.5 && p.origin.id === 'OCULUS INTL' && this.gseManager) {
          p.gseRequested = true;
          if (p.aircraftId === 'b747f') {
            this.gseManager.requestCargoUnload({
              getPos: () => p.mesh.position,
              getYaw: () => p.yaw,
              loadUnits: 2,
              setNoseDoor: (v) => { p.noseDoorTarget = v; }
            });
          } else {
            this.gseManager.requestRefuel({
              aircraftId: p.aircraftId,
              getPos: () => p.mesh.position,
              getYaw: () => p.yaw,
              getFuel: () => 100
            });
          }
        }

        // Turnaround complete -> request Pushback Tug (or Compact Tug for small planes)!
        if (p.stayTimer >= p.stayDuration && !p.pushbackRequested) {
          p.pushbackRequested = true;
          const taxiX = this._getParallelTaxiX(p.origin);
          if (p.origin.id === 'OCULUS INTL' && this.gseManager) {
            const ok = this.gseManager.requestPushback({
              aircraftId: p.aircraftId,
              getPos: () => p.mesh.position,
              getYaw: () => p.yaw,
              targetTaxiX: taxiX,
              targetHeading: Math.PI, // Facing South toward RWY 36 South Connector!
              setTransform: (x, z, yaw) => {
                p.mesh.position.x = x;
                p.mesh.position.z = z;
                p.yaw = yaw;
                p.mesh.rotation.set(0, yaw, 0);
              },
              onComplete: () => {
                this._releaseBay(p.bay?.id);
                p.bay = null;
                p.state = 'TAXI_OUT';
                p.waypoints = this._buildTaxiOutRoute(p, p.origin);
              }
            });
            if (ok) {
              p.state = 'PUSHBACK';
            } else {
              // Tug busy — retry in 4 seconds
              p.pushbackRequested = false;
              p.stayTimer = p.stayDuration - 4;
            }
          } else {
            // Regional airport automated pushback onto regional parallel taxiway
            p.state = 'PUSHBACK';
            p.holdTimer = 0;
          }
        }
      } else if (p.state === 'PUSHBACK') {
        if (p.origin.id !== 'OCULUS INTL') {
          p.holdTimer += dt;
          const taxiX = this._getParallelTaxiX(p.origin);
          p.mesh.position.x = THREE.MathUtils.lerp(p.mesh.position.x, taxiX, Math.min(1, dt * 1.2));
          p.yaw = normalizeAngle(p.yaw + normalizeAngle(Math.PI - p.yaw) * Math.min(1, dt * 1.4));
          p.mesh.rotation.set(0, p.yaw, 0);
          if (p.holdTimer > 4.2) {
            this._releaseBay(p.bay?.id);
            p.bay = null;
            p.state = 'TAXI_OUT';
            p.waypoints = this._buildTaxiOutRoute(p, p.origin);
          }
        }
      } else if (p.state === 'TAXI_OUT') {
        if (this._taxiAlongWaypoints(p, dt)) {
          p.state = 'HOLD_SHORT';
          p.holdTimer = 0;
        }
      } else if (p.state === 'HOLD_SHORT') {
        p.holdTimer += dt;
        // Wait for runway to be completely clear in ATC before taking the active runway!
        if (!this.isRunwayBusy(p.origin.id, p.callsign, playerPhysics) || p.holdTimer > 22) {
          p.state = 'LINEUP';
          p.waypoints = [
            { x: p.origin.x, z: p.origin.zStart - 16 },
            { x: p.origin.x, z: p.origin.zStart - 34 }
          ];
        }
      } else if (p.state === 'LINEUP') {
        if (this._taxiAlongWaypoints(p, dt)) {
          p.yaw = 0; // Lined up North (-Z) on Runway 36!
          p.mesh.rotation.set(0, 0, 0);
          p.speed = 10;
          p.state = 'TAKEOFF_ROLL';
        }
      } else if (p.state === 'TAKEOFF_ROLL') {
        p.speed = Math.min(p.rotSpd + 14, p.speed + 14 * dt);
        p.mesh.position.z -= p.speed * dt;
        p.mesh.position.x = THREE.MathUtils.lerp(p.mesh.position.x, p.origin.x, Math.min(1, dt * 4));
        if (p.speed >= p.rotSpd || p.mesh.position.z < p.origin.zEnd + 95) {
          p.state = 'CLIMB';
        }
      } else if (p.state === 'CLIMB') {
        const climbX = p.origin.x;
        const climbZ = p.origin.zEnd - 340;
        const climbY = p.origin.elevation + p.cruiseAlt;
        this._flyToward(p, climbX, climbY, climbZ, p.cruiseSpd * 0.85, dt, 0.9);
        if (p.mesh.position.y >= climbY - 18) {
          p.state = 'CRUISE';
        }
      } else if (p.state === 'CRUISE') {
        // Fly to Destination Airport Left Traffic Pattern Downwind Entry (west of runway)
        const d = p.dest;
        const cz = (d.zStart + d.zEnd) * 0.5;
        const entryX = d.x - 190;
        const entryZ = cz - 140;
        const entryY = d.elevation + 74;
        if (this._flyToward(p, entryX, entryY, entryZ, p.cruiseSpd, dt, 0.95)) {
          p.state = 'PATTERN_DOWNWIND';
        }
      } else if (p.state === 'PATTERN_DOWNWIND') {
        // Left Downwind leg heading South (+Z) parallel to RWY 36
        const d = p.dest;
        const baseTurnX = d.x - 190;
        const baseTurnZ = d.zStart + 210;
        const baseY = d.elevation + 56;
        if (this._flyToward(p, baseTurnX, baseY, baseTurnZ, p.cruiseSpd * 0.72, dt, 1.15)) {
          p.state = 'PATTERN_BASE';
        }
      } else if (p.state === 'PATTERN_BASE') {
        // Left Base leg turning East (+X) to intercept Final Approach centerline
        const d = p.dest;
        const finalIntX = d.x;
        const finalIntZ = d.zStart + 225;
        const finalY = d.elevation + 38;
        if (this._flyToward(p, finalIntX, finalY, finalIntZ, p.cruiseSpd * 0.62, dt, 1.25)) {
          p.state = 'PATTERN_FINAL';
        }
      } else if (p.state === 'PATTERN_FINAL') {
        const d = p.dest;
        const threshZ = d.zStart - 22;
        const distToThresh = Math.hypot(p.mesh.position.x - d.x, p.mesh.position.z - threshZ);
        // Runway separation / Go-Around check on short final!
        if (distToThresh < 150 && distToThresh > 45 && this.isRunwayBusy(d.id, p.callsign, playerPhysics)) {
          p.state = 'CLIMB';
          p.origin = d;
          continue;
        }
        const targetY = d.elevation + p.gearY + Math.max(0, (distToThresh - 20) * 0.14);
        this._flyToward(p, d.x, targetY, threshZ, p.rotSpd * 0.92, dt, 1.4);
        if (p.mesh.position.z <= d.zStart - 10 && p.mesh.position.y <= d.elevation + p.gearY + 2.5) {
          p.mesh.position.y = d.elevation + p.gearY;
          p.pitch = 0;
          p.roll = 0;
          p.yaw = 0;
          p.mesh.rotation.set(0, 0, 0);
          p.state = 'LANDING_ROLLOUT';
        }
      } else if (p.state === 'LANDING_ROLLOUT') {
        const d = p.dest;
        p.speed = Math.max(p.taxiSpd, p.speed - 16 * dt);
        p.mesh.position.z -= p.speed * dt;
        p.mesh.position.x = THREE.MathUtils.lerp(p.mesh.position.x, d.x, Math.min(1, dt * 4));
        const northConnZ = this._getNorthConnectorZ(d);
        if (p.speed <= p.taxiSpd + 1 || p.mesh.position.z <= northConnZ + 12) {
          // Claim an open gate/cargo bay at destination airport and taxi in!
          const bay = this._claimOpenBay(d.id, p.isCargo, p.callsign, playerPhysics?.position);
          p.bay = bay;
          p.origin = d;
          p.dest = this._pickNextDestination(d);
          const taxiX = this._getParallelTaxiX(d);
          const exitZ = p.mesh.position.z < (d.zStart + d.zEnd) * 0.5 ? northConnZ : this._getSouthConnectorZ(d);
          p.waypoints = [
            { x: d.x, z: exitZ },
            { x: taxiX, z: exitZ }
          ];
          if (bay) {
            p.waypoints.push({ x: taxiX, z: bay.z });
            p.waypoints.push({ x: bay.x, z: bay.z });
          }
          p.state = 'TAXI_IN';
        }
      } else if (p.state === 'TAXI_IN') {
        if (this._taxiAlongWaypoints(p, dt)) {
          p.state = 'PARKED';
          p.stayTimer = 0;
          p.stayDuration = 26 + Math.random() * 14;
          p.gseRequested = false;
          p.pushbackRequested = false;
          p.yaw = -Math.PI * 0.5; // Nose-in facing Terminal / Cargo Dock!
          p.mesh.rotation.set(0, p.yaw, 0);
          p.speed = 0;
        }
      }
    }
  }
}
