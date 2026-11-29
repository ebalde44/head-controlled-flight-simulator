import * as THREE from 'three';
import {
  buildPushbackTugBlueprint,
  buildHighLoaderBlueprint,
  buildFuelTruckBlueprint,
  buildSmallTugBlueprint,
  buildCargoFlatbedTruckBlueprint
} from './blueprintModels.js';

const GSE_SCALE = 0.92; // Exact 1:1 scale match with blueprint B747/A320/C172 in Commercial Mode!
const GSE_ROAD_X = 69.5; // Dedicated GSE Service Road running right next to parallel taxiway (x=56)
const GSE_YARD_LANE_Z = 230.0; // Direct paved connection from GSE Road into GSE Parking Yard
const WH_SPUR_NORTH_Z = 258.0; // North Cargo Warehouse service spur
const WH_DOCK_LANE_X = 116.5; // Service lane directly in front of Cargo Terminal Warehouse Bays

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function isLargeAircraft(aircraftId) {
  return aircraftId === 'a320' || aircraftId === 'b747' || aircraftId === 'b747f';
}

function getAircraftGeomProfile(aircraftId) {
  if (aircraftId === 'b747' || aircraftId === 'b747f') {
    return { noseDist: 10.6, wingX: 7.4, wingZ: 1.6, fuelLift: 0.95 };
  }
  if (aircraftId === 'a320') {
    return { noseDist: 7.2, wingX: 5.2, wingZ: 0.9, fuelLift: 0.75 };
  }
  return { noseDist: 3.4, wingX: 3.2, wingZ: 0.4, fuelLift: 0.35 };
}

export class CommercialGSEManager {
  constructor(parentGroup, elevation = 14.0) {
    this.parentGroup = parentGroup;
    this.elevation = elevation;
    this.root = new THREE.Group();
    this.parentGroup.add(this.root);

    this.vehicles = [];
    this.activeCargoOps = [];
    this.activePushbacks = [];
    this.activeRefuels = [];

    this._buildFleet();
  }

  _buildFleet() {
    // 8 Dedicated Blueprint GSE Vehicles parked in the GSE Parking Area (between Main Terminal & Cargo Area!)
    const roster = [
      { id: 'tug-1',        type: 'tug',        x: 82,  z: 216, yaw: Math.PI, builder: buildPushbackTugBlueprint },
      { id: 'tug-2',        type: 'tug',        x: 93,  z: 216, yaw: Math.PI, builder: buildPushbackTugBlueprint },
      { id: 'smalltug-1',   type: 'smalltug',   x: 104, z: 216, yaw: Math.PI, builder: buildSmallTugBlueprint },
      { id: 'highloader-1', type: 'highloader', x: 115, z: 216, yaw: Math.PI, builder: buildHighLoaderBlueprint },
      { id: 'fueltruck-1',  type: 'fueltruck',  x: 82,  z: 244, yaw: 0,       builder: buildFuelTruckBlueprint },
      { id: 'fueltruck-2',  type: 'fueltruck',  x: 93,  z: 244, yaw: 0,       builder: buildFuelTruckBlueprint },
      { id: 'cargotruck-1', type: 'cargotruck', x: 104, z: 244, yaw: 0,       builder: buildCargoFlatbedTruckBlueprint },
      { id: 'cargotruck-2', type: 'cargotruck', x: 115, z: 244, yaw: 0,       builder: buildCargoFlatbedTruckBlueprint }
    ];

    for (const spec of roster) {
      const bp = spec.builder();
      bp.group.scale.setScalar(GSE_SCALE);
      const wrap = new THREE.Group();
      wrap.add(bp.group);
      wrap.position.set(spec.x, this.elevation + 0.06, spec.z);
      wrap.rotation.y = spec.yaw;
      this.root.add(wrap);

      // Cargo bed ULD slots for Cargo Flatbed Trucks
      const carriedUlds = [];
      if (spec.type === 'cargotruck') {
        const uldMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.55 });
        const strapMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
        for (let i = 0; i < 2; i++) {
          const uld = new THREE.Group();
          const box = new THREE.Mesh(new THREE.BoxGeometry(1.38, 1.15, 1.48), uldMat);
          box.position.y = 0.58;
          const band = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 1.52), strapMat);
          band.position.y = 0.62;
          uld.add(box, band);
          uld.position.set(0, 0.62, 0.35 + i * 1.62);
          uld.visible = false;
          wrap.add(uld);
          carriedUlds.push(uld);
        }
      }

      this.vehicles.push({
        id: spec.id,
        type: spec.type,
        group: wrap,
        controls: bp.controls || null,
        homePos: new THREE.Vector3(spec.x, this.elevation + 0.06, spec.z),
        homeYaw: spec.yaw,
        pos: wrap.position,
        yaw: spec.yaw,
        busy: false,
        state: 'PARKED', // PARKED | DRIVING | WORKING | RETURNING
        waypoints: [],
        speed: spec.type === 'highloader' ? 7.2 : (spec.type === 'cargotruck' ? 9.5 : 8.8),
        steerAnim: 0,
        flapsTarget: 0,
        flapsAnim: 0,
        doorsTarget: 0,
        doorsAnim: 0,
        entryTarget: 0,
        entryAnim: 0,
        carriedUlds,
        onArrive: null
      });
    }
  }

  _findIdleVehicle(type) {
    return this.vehicles.find((v) => v.type === type && !v.busy) || null;
  }

  // Route GSE vehicles primarily along the dedicated GSE Service Road (x = 69.5),
  // leaving the GSE road only to enter/exit GSE Parking, service a plane stand, or pull into Warehouse Bays!
  _buildRoadRoute(fromPos, destPos, viaWarehouse = false) {
    const pts = [];
    const pushPt = (x, z) => {
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(last.x - x, last.z - z) > 1.2) {
        pts.push(new THREE.Vector3(x, this.elevation + 0.06, z));
      }
    };

    // 1. If starting inside GSE Parking Yard (x > 74, z in 204..256), pull into Yard Lane first -> GSE Road
    if (fromPos.x > 74 && fromPos.z >= 204 && fromPos.z <= 256) {
      pushPt(fromPos.x, GSE_YARD_LANE_Z);
      pushPt(GSE_ROAD_X, GSE_YARD_LANE_Z);
    } else if (fromPos.x > 108 && fromPos.z > 256) {
      // Starting in Cargo Warehouse Dock Lane -> exit north via Warehouse Spur to GSE Road
      pushPt(WH_DOCK_LANE_X, WH_SPUR_NORTH_Z);
      pushPt(GSE_ROAD_X, WH_SPUR_NORTH_Z);
    } else if (Math.abs(fromPos.x - GSE_ROAD_X) > 3.5) {
      // Leave current aircraft stand straight back to GSE Service Road
      pushPt(GSE_ROAD_X, fromPos.z);
    }

    // 2. Travel along GSE Service Road to destination Z or Warehouse Spur
    if (viaWarehouse) {
      pushPt(GSE_ROAD_X, WH_SPUR_NORTH_Z);
      pushPt(WH_DOCK_LANE_X, WH_SPUR_NORTH_Z);
      pushPt(WH_DOCK_LANE_X, destPos.z);
    } else if (destPos.x > 74 && destPos.z >= 204 && destPos.z <= 256) {
      // Returning to GSE Parking Yard via direct road connection
      pushPt(GSE_ROAD_X, GSE_YARD_LANE_Z);
      pushPt(destPos.x, GSE_YARD_LANE_Z);
      pushPt(destPos.x, destPos.z);
    } else {
      // Travel along GSE Service Road to stand Z, then leave road onto stand
      pushPt(GSE_ROAD_X, destPos.z);
      pushPt(destPos.x, destPos.z);
    }

    return pts;
  }

  _sendHome(v) {
    v.flapsTarget = 0;
    v.doorsTarget = 0;
    v.entryTarget = 0;
    v.state = 'RETURNING';
    v.waypoints = this._buildRoadRoute(v.pos, v.homePos, false);
    v.onArrive = () => {
      v.pos.copy(v.homePos);
      v.yaw = v.homeYaw;
      v.group.rotation.y = v.yaw;
      v.state = 'PARKED';
      v.busy = false;
      v.steerAnim = 0;
      v.onArrive = null;
    };
  }

  _driveAlongWaypoints(v, dt) {
    if (!v.waypoints || v.waypoints.length === 0) {
      const cb = v.onArrive;
      v.onArrive = null;
      cb?.();
      return;
    }
    const target = v.waypoints[0];
    const dx = target.x - v.pos.x;
    const dz = target.z - v.pos.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 0.75) {
      v.pos.x = target.x;
      v.pos.z = target.z;
      v.waypoints.shift();
      if (v.waypoints.length === 0) {
        const cb = v.onArrive;
        v.onArrive = null;
        cb?.();
      }
      return;
    }

    // Blueprint GSE models face -Z when yaw = 0 -> forward vector is (-sin(yaw), 0, -cos(yaw))
    const desiredYaw = Math.atan2(-dx, -dz);
    const diff = normalizeAngle(desiredYaw - v.yaw);
    const turnRate = 3.2;
    const stepYaw = THREE.MathUtils.clamp(diff, -turnRate * dt, turnRate * dt);
    v.yaw = normalizeAngle(v.yaw + stepYaw);
    v.group.rotation.y = v.yaw;

    // Steer front wheels smoothly into turns
    v.steerAnim = THREE.MathUtils.lerp(v.steerAnim, THREE.MathUtils.clamp(-diff * 1.4, -1, 1), Math.min(1, dt * 8));

    const speedFactor = Math.max(0.35, Math.cos(Math.min(Math.abs(diff), Math.PI * 0.45)));
    const stepDist = Math.min(dist, v.speed * speedFactor * dt);
    v.pos.x += (dx / dist) * stepDist;
    v.pos.z += (dz / dist) * stepDist;
  }

  // =========================================================================
  // 1. PUSHBACK TUG (A320neo & bigger) / COMPACT TUG (smaller than A320)
  // =========================================================================
  requestPushback({ aircraftId, getPos, getYaw, setTransform, onStatus, onComplete, targetTaxiX = 56, targetHeading = 0 }) {
    const tugType = isLargeAircraft(aircraftId) ? 'tug' : 'smalltug';
    const tug = this._findIdleVehicle(tugType);
    if (!tug) {
      onStatus?.(`All ${tugType === 'tug' ? 'Pushback Tugs' : 'Compact Tugs'} are currently busy!`);
      return false;
    }

    const acPos = getPos().clone();
    const acYaw = getYaw();
    const prof = getAircraftGeomProfile(aircraftId);

    // Nose gear world position (aircraft forward = (-sin(yaw), 0, -cos(yaw)))
    const fwdX = -Math.sin(acYaw);
    const fwdZ = -Math.cos(acYaw);
    const noseX = acPos.x + fwdX * prof.noseDist;
    const noseZ = acPos.z + fwdZ * prof.noseDist;

    tug.busy = true;
    tug.state = 'DRIVING';
    tug.flapsTarget = 0;
    const dockPt = new THREE.Vector3(noseX + fwdX * 1.6, this.elevation + 0.06, noseZ + fwdZ * 1.6);

    const job = {
      tug,
      tugType,
      aircraftId,
      prof,
      getPos,
      getYaw,
      setTransform,
      onStatus,
      onComplete,
      phase: 'APPROACH', // APPROACH | CLAMP | PUSH | UNCLAMP
      timer: 0,
      startPos: acPos.clone(),
      startYaw: acYaw,
      targetPos: new THREE.Vector3(targetTaxiX, acPos.y, acPos.z),
      targetYaw: targetHeading, // 0 = Facing North (-Z) along parallel taxiway!
      pushProgress: 0
    };

    tug.waypoints = this._buildRoadRoute(tug.pos, dockPt, false);
    tug.onArrive = () => {
      job.phase = 'CLAMP';
      job.timer = 0;
      tug.state = 'WORKING';
      tug.flapsTarget = 1; // Clamp nose gear cradle / lock towbar!
      onStatus?.(tugType === 'tug'
        ? '🚜 PUSHBACK TUG CLAMPED TO NOSE GEAR — Commencing pushback...'
        : '🚜 COMPACT TUG TOWBAR ATTACHED — Commencing pushback...');
    };

    this.activePushbacks.push(job);
    onStatus?.(tugType === 'tug'
      ? '🚜 PUSHBACK TUG DISPATCHED — Driving via GSE Service Road...'
      : '🚜 COMPACT TUG DISPATCHED — Driving via GSE Service Road...');
    return true;
  }

  // =========================================================================
  // 2. AVIATION FUEL TRUCK — Pulls under the wing, raises lift & refuels!
  // =========================================================================
  requestRefuel({ aircraftId, getPos, getYaw, addFuel, getFuel, onStatus, onComplete }) {
    const truck = this._findIdleVehicle('fueltruck');
    if (!truck) {
      onStatus?.('All Aviation Fuel Trucks are currently busy!');
      return false;
    }

    const acPos = getPos().clone();
    const acYaw = getYaw();
    const prof = getAircraftGeomProfile(aircraftId);

    // Position directly under the starboard/right wing (local +X, +Z)
    const rightX = Math.cos(acYaw);
    const rightZ = -Math.sin(acYaw);
    const fwdX = -Math.sin(acYaw);
    const fwdZ = -Math.cos(acYaw);

    const underWingPos = new THREE.Vector3(
      acPos.x + rightX * prof.wingX - fwdX * prof.wingZ,
      this.elevation + 0.06,
      acPos.z + rightZ * prof.wingX - fwdZ * prof.wingZ
    );

    truck.busy = true;
    truck.state = 'DRIVING';
    truck.flapsTarget = 0;

    const job = {
      truck,
      aircraftId,
      prof,
      underWingPos,
      alignYaw: acYaw,
      addFuel,
      getFuel,
      onStatus,
      onComplete,
      phase: 'APPROACH', // APPROACH | LIFT | FUELING | LOWER
      timer: 0
    };

    truck.waypoints = this._buildRoadRoute(truck.pos, underWingPos, false);
    truck.onArrive = () => {
      job.phase = 'LIFT';
      job.timer = 0;
      truck.state = 'WORKING';
      truck.flapsTarget = prof.fuelLift; // Raise telescoping refueling platform under wing!
      onStatus?.('⛽ FUEL TRUCK UNDER WING — Raising refueling platform & pumping Jet-A1...');
    };

    this.activeRefuels.push(job);
    onStatus?.('⛽ AVIATION FUEL TRUCK DISPATCHED — En route via GSE Service Road...');
    return true;
  }

  // =========================================================================
  // 3. HIGH LOADER + 1 OR 2 CARGO FLATBED TRUCKS (747-400F Nose Cargo Unload)
  // =========================================================================
  requestCargoUnload({ getPos, getYaw, loadUnits = 2, setNoseDoor, onStatus, onComplete }) {
    const loader = this._findIdleVehicle('highloader');
    if (!loader) {
      onStatus?.('Cargo High Loader is currently busy!');
      return false;
    }

    const totalUlds = THREE.MathUtils.clamp(Math.round(loadUnits), 1, 4);
    const trucksNeeded = totalUlds >= 3 ? 2 : 1;
    const trucks = [];
    for (let i = 0; i < trucksNeeded; i++) {
      const t = this._findIdleVehicle('cargotruck');
      if (t) {
        t.busy = true;
        trucks.push(t);
      }
    }
    if (trucks.length === 0) {
      onStatus?.('No Cargo Flatbed Trucks available!');
      return false;
    }

    loader.busy = true;
    loader.state = 'DRIVING';
    loader.flapsTarget = 0;
    loader.doorsTarget = 0;

    const acPos = getPos().clone();
    const acYaw = getYaw();
    const fwdX = -Math.sin(acYaw);
    const fwdZ = -Math.cos(acYaw);

    // Exact 1:1 docking positions matching preview-models.html (scaled 0.92!)
    // 747-400F nose sill is ~11.04u ahead of aircraft center; High Loader center is ~13.0u ahead facing aircraft!
    const loaderDockPos = new THREE.Vector3(
      acPos.x + fwdX * 13.0,
      this.elevation + 0.06,
      acPos.z + fwdZ * 13.0
    );
    const loaderDockYaw = normalizeAngle(acYaw + Math.PI); // Front bridge facing into 747-400F nose!

    // Cargo Flatbed Truck backs flush behind High Loader rear lift (~17.35u ahead of 747 center, facing away!)
    const truckDockPos = new THREE.Vector3(
      acPos.x + fwdX * 17.35,
      this.elevation + 0.06,
      acPos.z + fwdZ * 17.35
    );
    const truckDockYaw = acYaw; // Cab facing forward (-Z of aircraft), roller bed flush to High Loader rear deck!

    // Standby point for Truck 2 (if heavy load) on the GSE road waiting for Truck 1 to clear
    const truckStandbyPos = new THREE.Vector3(GSE_ROAD_X, this.elevation + 0.06, acPos.z - 16);

    // Floating transfer ULD mesh that visibly slides from 747-400F nose -> High Loader -> Cargo Truck!
    const transferUld = new THREE.Group();
    const uldBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.38, 1.15, 1.48),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.55 })
    );
    uldBox.position.y = 0.58;
    const uldStrap = new THREE.Mesh(
      new THREE.BoxGeometry(1.42, 0.14, 1.52),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    uldStrap.position.y = 0.62;
    transferUld.add(uldBox, uldStrap);
    transferUld.visible = false;
    this.root.add(transferUld);

    const job = {
      loader,
      trucks,
      activeTruckIdx: 0,
      totalUlds,
      unloadedCount: 0,
      uldInBatch: 0,
      loaderDockPos,
      loaderDockYaw,
      truckDockPos,
      truckDockYaw,
      acPos,
      acYaw,
      fwdX,
      fwdZ,
      setNoseDoor,
      onStatus,
      onComplete,
      transferUld,
      phase: 'APPROACH', // APPROACH | OPEN_NOSE | LOAD_CYCLE | SWITCH_TRUCK | FINISH
      subPhase: 'RAISE_LIFT', // RAISE_LIFT | SLIDE_FROM_747 | LOWER_LIFT | SLIDE_TO_TRUCK
      timer: 0,
      loaderArrived: false,
      truckArrived: false,
      trucksDispatchedToWarehouse: 0,
      trucksFinishedWarehouse: 0
    };

    // Route High Loader via GSE Road to 747-400F nose
    loader.waypoints = this._buildRoadRoute(loader.pos, loaderDockPos, false);
    loader.onArrive = () => {
      job.loaderArrived = true;
      loader.state = 'WORKING';
      loader.pos.copy(loaderDockPos);
      loader.yaw = loaderDockYaw;
      loader.group.rotation.y = loaderDockYaw;
    };

    // Route Truck 1 via GSE Road to dock behind High Loader
    const t0 = trucks[0];
    t0.state = 'DRIVING';
    t0.carriedUlds.forEach((u) => { u.visible = false; });
    t0.waypoints = this._buildRoadRoute(t0.pos, truckDockPos, false);
    t0.onArrive = () => {
      job.truckArrived = true;
      t0.state = 'WORKING';
      t0.pos.copy(truckDockPos);
      t0.yaw = truckDockYaw;
      t0.group.rotation.y = truckDockYaw;
      t0.doorsTarget = 1; // Fold rear pallet stop flat so ULDs roll cleanly onto flatbed!
    };

    // If heavy load (2 trucks), stage Truck 2 nearby on GSE Road
    if (trucks.length > 1) {
      const t1 = trucks[1];
      t1.state = 'DRIVING';
      t1.carriedUlds.forEach((u) => { u.visible = false; });
      t1.waypoints = this._buildRoadRoute(t1.pos, truckStandbyPos, false);
      t1.onArrive = () => {
        t1.state = 'WORKING';
      };
    }

    this.activeCargoOps.push(job);
    onStatus?.(`🚛 HIGH LOADER + ${trucks.length} CARGO TRUCK${trucks.length > 1 ? 'S' : ''} DISPATCHED (${totalUlds} ULDs) via GSE Road...`);
    return true;
  }

  _dispatchTruckToWarehouse(job, truck, truckIdx) {
    truck.doorsTarget = 0; // Raise rear pallet stop to secure ULDs!
    const bayZ = 276 + (truckIdx % 4) * 18; // Warehouse Bay 1 (276), Bay 2 (294), Bay 3 (312), Bay 4 (330)
    const bayPos = new THREE.Vector3(WH_DOCK_LANE_X, this.elevation + 0.06, bayZ);
    truck.state = 'DRIVING';
    job.trucksDispatchedToWarehouse++;

    truck.waypoints = this._buildRoadRoute(truck.pos, bayPos, true);
    truck.onArrive = () => {
      truck.state = 'WORKING';
      truck.yaw = Math.PI * 0.5; // Parallel/backed to Warehouse Bay
      truck.group.rotation.y = truck.yaw;
      truck.doorsTarget = 1; // Open rear stop to offload at Warehouse Bay
      job.onStatus?.(`🏭 CARGO TRUCK ${truckIdx + 1} AT WAREHOUSE BAY ${truckIdx + 1} — Offloading ULDs into Cargo Terminal...`);
      setTimeout(() => {
        truck.carriedUlds.forEach((u) => { u.visible = false; });
        job.trucksFinishedWarehouse++;
        this._sendHome(truck);
      }, 2800);
    };
  }

  cancelAllForTarget(checkFn) {
    // Graceful cleanup if player resets/switches aircraft
    for (let i = this.activePushbacks.length - 1; i >= 0; i--) {
      const job = this.activePushbacks[i];
      if (!checkFn || checkFn(job)) {
        this._sendHome(job.tug);
        this.activePushbacks.splice(i, 1);
      }
    }
    for (let i = this.activeRefuels.length - 1; i >= 0; i--) {
      const job = this.activeRefuels[i];
      if (!checkFn || checkFn(job)) {
        this._sendHome(job.truck);
        this.activeRefuels.splice(i, 1);
      }
    }
    for (let i = this.activeCargoOps.length - 1; i >= 0; i--) {
      const job = this.activeCargoOps[i];
      if (!checkFn || checkFn(job)) {
        job.setNoseDoor?.(0);
        this.root.remove(job.transferUld);
        this._sendHome(job.loader);
        for (const t of job.trucks) {
          t.carriedUlds.forEach((u) => { u.visible = false; });
          this._sendHome(t);
        }
        this.activeCargoOps.splice(i, 1);
      }
    }
  }

  hasActiveOps() {
    return this.activePushbacks.length > 0 || this.activeRefuels.length > 0 || this.activeCargoOps.length > 0;
  }

  update(dt) {
    // 1. Update all vehicle driving & smooth blueprint control animations
    for (const v of this.vehicles) {
      if (v.state === 'DRIVING' || v.state === 'RETURNING') {
        this._driveAlongWaypoints(v, dt);
      } else {
        v.steerAnim = THREE.MathUtils.lerp(v.steerAnim, 0, Math.min(1, dt * 6));
      }

      if (v.controls) {
        v.controls.setAilerons?.(v.steerAnim);
        v.flapsAnim = THREE.MathUtils.lerp(v.flapsAnim, v.flapsTarget, Math.min(1, dt * 4.5));
        v.controls.setFlaps?.(v.flapsAnim);
        v.doorsAnim = THREE.MathUtils.lerp(v.doorsAnim, v.doorsTarget, Math.min(1, dt * 4.5));
        v.controls.setDoors?.(v.doorsAnim);
        v.entryAnim = THREE.MathUtils.lerp(v.entryAnim, v.entryTarget, Math.min(1, dt * 5.0));
        v.controls.setEntryDoors?.(v.entryAnim);
      }
    }

    // 2. Update Pushback Jobs
    for (let i = this.activePushbacks.length - 1; i >= 0; i--) {
      const job = this.activePushbacks[i];
      const tug = job.tug;
      if (job.phase === 'CLAMP') {
        job.timer += dt;
        // Align tug nose directly with aircraft nose
        const desiredYaw = normalizeAngle(job.startYaw + Math.PI);
        tug.yaw = normalizeAngle(tug.yaw + normalizeAngle(desiredYaw - tug.yaw) * Math.min(1, dt * 6));
        tug.group.rotation.y = tug.yaw;
        if (job.timer > 1.2) {
          job.phase = 'PUSH';
          job.timer = 0;
        }
      } else if (job.phase === 'PUSH') {
        job.pushProgress = Math.min(1, job.pushProgress + dt * 0.14);
        const s = job.pushProgress * job.pushProgress * (3 - 2 * job.pushProgress);
        const curX = THREE.MathUtils.lerp(job.startPos.x, job.targetPos.x, s);
        const curZ = THREE.MathUtils.lerp(job.startPos.z, job.targetPos.z, s);
        // Smoothly rotate aircraft onto taxiway heading during second half of pushback
        const yawT = THREE.MathUtils.clamp((job.pushProgress - 0.35) / 0.65, 0, 1);
        const yawSmooth = yawT * yawT * (3 - 2 * yawT);
        const curYaw = normalizeAngle(job.startYaw + normalizeAngle(job.targetYaw - job.startYaw) * yawSmooth);

        job.setTransform(curX, curZ, curYaw);

        // Keep Tug locked squarely onto nose gear!
        const fwdX = -Math.sin(curYaw);
        const fwdZ = -Math.cos(curYaw);
        tug.pos.set(curX + fwdX * (job.prof.noseDist + 1.1), this.elevation + 0.06, curZ + fwdZ * (job.prof.noseDist + 1.1));
        tug.yaw = normalizeAngle(curYaw + Math.PI);
        tug.group.rotation.y = tug.yaw;

        if (job.pushProgress >= 1) {
          job.phase = 'UNCLAMP';
          job.timer = 0;
          tug.flapsTarget = 0; // Release nose gear clamp / towbar!
          job.onStatus?.('✅ PUSHBACK COMPLETE — Tug disconnecting & clearing via GSE Road.');
        }
      } else if (job.phase === 'UNCLAMP') {
        job.timer += dt;
        if (job.timer > 1.1) {
          this._sendHome(tug);
          const done = job.onComplete;
          this.activePushbacks.splice(i, 1);
          done?.();
        }
      }
    }

    // 3. Update Refuel Jobs
    for (let i = this.activeRefuels.length - 1; i >= 0; i--) {
      const job = this.activeRefuels[i];
      const truck = job.truck;
      if (job.phase === 'LIFT') {
        job.timer += dt;
        truck.yaw = normalizeAngle(truck.yaw + normalizeAngle(job.alignYaw - truck.yaw) * Math.min(1, dt * 6));
        truck.group.rotation.y = truck.yaw;
        if (job.timer > 1.2) {
          job.phase = 'FUELING';
          job.timer = 0;
        }
      } else if (job.phase === 'FUELING') {
        job.timer += dt;
        job.addFuel?.(dt * 18); // Refills up to 100% smoothly over ~5-6s!
        const curFuel = job.getFuel ? job.getFuel() : 100;
        if (curFuel >= 99.8 && job.timer > 2.2) {
          job.phase = 'LOWER';
          job.timer = 0;
          truck.flapsTarget = 0; // Lower telescoping refueling platform!
          job.onStatus?.('✅ REFUELING COMPLETE (100% JET-A1) — Fuel Truck clearing wing...');
        }
      } else if (job.phase === 'LOWER') {
        job.timer += dt;
        if (job.timer > 1.2) {
          this._sendHome(truck);
          const done = job.onComplete;
          this.activeRefuels.splice(i, 1);
          done?.();
        }
      }
    }

    // 4. Update 747-400F High Loader + Cargo Flatbed Truck Unload Jobs
    for (let i = this.activeCargoOps.length - 1; i >= 0; i--) {
      const job = this.activeCargoOps[i];
      const loader = job.loader;
      const curTruck = job.trucks[job.activeTruckIdx];

      if (job.phase === 'APPROACH') {
        if (job.loaderArrived && job.truckArrived) {
          job.phase = 'OPEN_NOSE';
          job.timer = 0;
          job.setNoseDoor?.(1); // Open 747-400F Nose Door to 110°!
          loader.flapsTarget = 1; // Elevate Front Bridge flush to 747-400F sill!
          loader.doorsTarget = 1; // Raise Rear Scissor Lift to receive first ULD!
          job.onStatus?.('👃 747-400F NOSE DOOR OPENING (110°) — High Loader Bridge docking...');
        }
      } else if (job.phase === 'OPEN_NOSE') {
        job.timer += dt;
        job.setNoseDoor?.(1);
        if (job.timer > 1.8) {
          job.phase = 'LOAD_CYCLE';
          job.subPhase = 'SLIDE_FROM_747';
          job.timer = 0;
          job.transferUld.visible = true;
          job.onStatus?.(`📦 UNLOADING ULD ${job.unloadedCount + 1}/${job.totalUlds} onto High Loader...`);
        }
      } else if (job.phase === 'LOAD_CYCLE') {
        job.timer += dt;
        job.setNoseDoor?.(1); // Nose door stays wide open 110° the entire time!
        const sillY = this.elevation + 2.08;
        const bedY = this.elevation + 0.62;
        const nosePt = new THREE.Vector3(job.acPos.x + job.fwdX * 10.6, sillY, job.acPos.z + job.fwdZ * 10.6);
        const liftPtHi = new THREE.Vector3(job.acPos.x + job.fwdX * 13.8, sillY, job.acPos.z + job.fwdZ * 13.8);
        const liftPtLo = new THREE.Vector3(job.acPos.x + job.fwdX * 13.8, bedY, job.acPos.z + job.fwdZ * 13.8);
        const truckPt = new THREE.Vector3(job.acPos.x + job.fwdX * (16.4 + job.uldInBatch * 1.4), bedY, job.acPos.z + job.fwdZ * (16.4 + job.uldInBatch * 1.4));

        if (job.subPhase === 'RAISE_LIFT') {
          loader.doorsTarget = 1;
          job.transferUld.visible = false;
          if (job.timer > 1.1) {
            job.subPhase = 'SLIDE_FROM_747';
            job.timer = 0;
            job.transferUld.visible = true;
          }
        } else if (job.subPhase === 'SLIDE_FROM_747') {
          const t = Math.min(1, job.timer / 1.2);
          job.transferUld.position.lerpVectors(nosePt, liftPtHi, t);
          job.transferUld.rotation.y = job.acYaw;
          if (t >= 1) {
            job.subPhase = 'LOWER_LIFT';
            job.timer = 0;
            loader.doorsTarget = 0; // Lower Rear Scissor Lift flush to Cargo Flatbed Truck (Nose Door stays OPEN!)
          }
        } else if (job.subPhase === 'LOWER_LIFT') {
          const t = Math.min(1, job.timer / 1.2);
          job.transferUld.position.lerpVectors(liftPtHi, liftPtLo, t);
          if (t >= 1) {
            job.subPhase = 'SLIDE_TO_TRUCK';
            job.timer = 0;
          }
        } else if (job.subPhase === 'SLIDE_TO_TRUCK') {
          const t = Math.min(1, job.timer / 0.9);
          job.transferUld.position.lerpVectors(liftPtLo, truckPt, t);
          if (t >= 1) {
            job.transferUld.visible = false;
            if (curTruck && curTruck.carriedUlds[job.uldInBatch]) {
              curTruck.carriedUlds[job.uldInBatch].visible = true;
            }
            job.unloadedCount++;
            job.uldInBatch++;

            // Truck full (2 ULDs) OR all ULDs unloaded -> dispatch this truck to Cargo Terminal Warehouse Bay!
            if (job.unloadedCount >= job.totalUlds) {
              this._dispatchTruckToWarehouse(job, curTruck, job.activeTruckIdx);
              job.phase = 'FINISH';
              job.timer = 0;
              loader.flapsTarget = 0;
              loader.doorsTarget = 0;
              job.onStatus?.(`🚛 ALL ${job.totalUlds} ULDs LOADED — Cargo Truck heading to Warehouse Bay!`);
            } else if (job.uldInBatch >= 2 && job.activeTruckIdx + 1 < job.trucks.length) {
              this._dispatchTruckToWarehouse(job, curTruck, job.activeTruckIdx);
              job.activeTruckIdx++;
              job.uldInBatch = 0;
              job.phase = 'SWITCH_TRUCK';
              job.truckArrived = false;
              const nextTruck = job.trucks[job.activeTruckIdx];
              nextTruck.state = 'DRIVING';
              nextTruck.waypoints = this._buildRoadRoute(nextTruck.pos, job.truckDockPos, false);
              nextTruck.onArrive = () => {
                job.truckArrived = true;
                nextTruck.state = 'WORKING';
                nextTruck.pos.copy(job.truckDockPos);
                nextTruck.yaw = job.truckDockYaw;
                nextTruck.group.rotation.y = job.truckDockYaw;
                nextTruck.doorsTarget = 1;
              };
              job.onStatus?.('🚛 TRUCK 1 EN ROUTE TO WAREHOUSE — Truck 2 pulling up to High Loader...');
            } else {
              job.subPhase = 'RAISE_LIFT';
              job.timer = 0;
            }
          }
        }
      } else if (job.phase === 'SWITCH_TRUCK') {
        job.setNoseDoor?.(1);
        if (job.truckArrived) {
          job.phase = 'LOAD_CYCLE';
          job.subPhase = 'RAISE_LIFT';
          job.timer = 0;
        }
      } else if (job.phase === 'FINISH') {
        job.timer += dt;
        job.setNoseDoor?.(0); // Secure 747-400F Nose Door now that High Loader lowered!
        if (job.timer > 1.6) {
          this.root.remove(job.transferUld);
          this._sendHome(loader);
          const done = job.onComplete;
          this.activeCargoOps.splice(i, 1);
          done?.(job.totalUlds);
        }
      }
    }
  }
}
