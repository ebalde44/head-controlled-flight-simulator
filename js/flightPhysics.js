import * as THREE from 'three';

export class FlightPhysics {
  constructor() {
    this.position = new THREE.Vector3(0, 130, 140);
    this.yaw = 0;   // radians, 0 = flying along -Z (North)
    this.pitch = 0; // radians, positive = nose up
    this.roll = 0;  // radians, positive = bank left (right-hand Z)

    this.throttle = 0.65; // 0.0 .. 1.0
    this.speed = 95;      // m/s
    this.minFlightSpeed = 46;
    this.flapMinSpeed = 33;
    this.rotateSpeed = 52;
    this.maxSpeed = 180;
    this.boostSpeed = 265;
    this.rollResp = 5.2;
    this.pitchSpeed = 1.5;
    this.turnMult = 1.25;
    this.thrustAccel = 38;

    // Realistic landing / ground state
    this.onGround = false;
    this.taxiMode = false;
    this.gearDown = true;
    this.flapsDown = false;
    this.gearHeight = 1.65;
    this.braking = false;
    this.inGroundEffect = false;
    this.stallWarning = false;

    // Vertical velocity & suspension bounce
    this.verticalSpeed = 0; // m/s
    this.bounceVy = 0;
    this.crashed = false;
    this.hasFlownSinceTakeoff = false;
    this.landedComplete = false;
    this.parkedBay = null;
    this.onRearmPad = false;
    this.fuel = 1.0; // 0.0 .. 1.0
    this.lowFuelWarning = false;
    this.onEvent = null;

    // Afterburner boost energy
    this.boostEnergy = 1.0; // 0 .. 1
    this.isBoosting = false;
    this.boostTimer = 0;

    // Settings
    this.gameMode = 'military'; // 'military' | 'commercial' | 'trick'
    this.invertPitch = false;
    this.autoLevel = true;

    // Trick Mode aerobatic tracking
    this._rollAccum = 0;
    this._pitchAccum = 0;
    this._invertedTimer = 0;

    // Telemetry
    this.gForce = 1.0;
    this.lowAltitudeWarning = false;

    // Temp vectors
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._quaternion = new THREE.Quaternion();
    this._forward = new THREE.Vector3(0, 0, -1);
    this._up = new THREE.Vector3(0, 1, 0);
  }

  resetToRunway(runway) {
    this.position.set(runway.x, runway.elevation + this.gearHeight, runway.zStart - 22);
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.throttle = 0.0;
    this.speed = 0;
    this.verticalSpeed = 0;
    this.bounceVy = 0;
    this.crashed = false;
    this.onGround = true;
    this.gearDown = true;
    this.flapsDown = false;
    this.braking = false;
    this.inGroundEffect = false;
    this.stallWarning = false;
    this.hasFlownSinceTakeoff = false;
    this.landedComplete = false;
    this.parkedBay = null;
    this.onRearmPad = false;
    this.fuel = 1.0;
    this.lowFuelWarning = false;
    this.boostEnergy = 1.0;
    this.isBoosting = false;
    this.boostTimer = 0;
    this.gForce = 1.0;
    this.lowAltitudeWarning = false;
  }

  resetInAir() {
    this.position.set(0, 130, 140);
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.throttle = 0.65;
    this.speed = 100;
    this.verticalSpeed = 0;
    this.bounceVy = 0;
    this.crashed = false;
    this.onGround = false;
    this.gearDown = false;
    this.flapsDown = false;
    this.braking = false;
    this.inGroundEffect = false;
    this.stallWarning = false;
    this.hasFlownSinceTakeoff = true;
    this.landedComplete = false;
    this.parkedBay = null;
    this.onRearmPad = false;
    this.fuel = 1.0;
    this.lowFuelWarning = false;
    this.boostEnergy = 1.0;
    this.isBoosting = false;
    this.boostTimer = 0;
    this.gForce = 1.0;
    this.lowAltitudeWarning = false;
  }

  applyAircraftSpec(spec) {
    const p = spec.physics;
    this.minFlightSpeed = p.minFlightSpeed;
    this.flapMinSpeed = p.flapMinSpeed;
    this.rotateSpeed = p.rotateSpeed;
    this.maxSpeed = p.maxSpeed;
    this.boostSpeed = p.boostSpeed;
    this.rollResp = p.rollResp;
    this.pitchSpeed = p.pitchSpeed;
    this.turnMult = p.turnMult;
    this.gearHeight = p.gearHeight;
    this.thrustAccel = p.thrustAccel;
    this.easyTrainer = !!p.easyTrainer;
  }

  toggleGear() {
    if (this.onGround) return this.gearDown;
    this.gearDown = !this.gearDown;
    return this.gearDown;
  }

  toggleFlaps() {
    this.flapsDown = !this.flapsDown;
    return this.flapsDown;
  }

  triggerBoost(durationSec = 2.4) {
    // Do not auto-launch aircraft from idle on the ground (only W/S controls throttle!)
    if (this.onGround && this.throttle < 0.25) return false;
    if (this.boostEnergy >= 0.25 && !this.isBoosting) {
      this.isBoosting = true;
      this.boostTimer = durationSec;
      return true;
    }
    return false;
  }

  adjustThrottle(delta) {
    this.throttle = Math.max(0.0, Math.min(1.0, this.throttle + delta));
  }

  update(dt, inputX, inputY, boostHeld, brakeHeld, world) {
    if (this.crashed) return;
    const safeDt = Math.min(dt, 0.05);
    const pitchInput = this.invertPitch ? -inputY : inputY;
    const prevY = this.position.y;

    // Fuel consumption in Military mode (burn faster on afterburner!)
    if (this.gameMode === 'military') {
      const burnRate = this.onGround
        ? this.throttle * 0.002
        : (this.isBoosting ? 0.022 : 0.002 + this.throttle * 0.0045);
      this.fuel = Math.max(0, this.fuel - burnRate * safeDt);
      this.lowFuelWarning = this.fuel < 0.2;
      if (this.fuel <= 0.001) {
        this.throttle = 0;
        this.isBoosting = false;
      }
    } else {
      this.lowFuelWarning = false;
    }

    // Boost management (disabled while idle on ground so blink/Space never launches plane unexpectedly)
    if (boostHeld && !(this.onGround && this.throttle < 0.25) && this.boostEnergy > 0.05 && this.fuel > 0.01) {
      this.isBoosting = true;
      this.boostTimer = Math.max(this.boostTimer, 0.15);
    }

    if (this.isBoosting) {
      this.boostTimer -= safeDt;
      this.boostEnergy = Math.max(0, this.boostEnergy - safeDt * 0.34);
      if (this.boostTimer <= 0 || this.boostEnergy <= 0.01) {
        this.isBoosting = false;
        this.boostTimer = 0;
      }
    } else {
      this.boostEnergy = Math.min(1.0, this.boostEnergy + safeDt * 0.16);
    }

    // -----------------------------------------
    // GROUND MODE: RUNWAY, TAXIWAYS & PARKING APRON
    // -----------------------------------------
    if (this.onGround) {
      this.lowAltitudeWarning = false;
      this.stallWarning = false;
      this.inGroundEffect = false;

      // Automatically engage high-maneuverability TAXI MODE at slow ground speeds (< 26 m/s / ~55 KTS)
      const onRunway = world.isOnRunway(this.position.x, this.position.z, 2);
      this.taxiMode = this.speed < 26 && !this.isBoosting;

      // Throttle is controlled strictly via W / S keys (never by mouse or pitch input)
      this.braking = brakeHeld || (this.throttle <= 0.02 && this.speed > 0.35);

      // Acceleration / braking along tarmac
      const aeroBrakeDrag = Math.max(0, Math.sin(this.pitch)) * this.speed * 0.35;
      const thrustAccel = this.isBoosting ? this.thrustAccel * 1.65 : this.throttle * this.thrustAccel;
      const rollingDrag = 2.4 + this.speed * 0.038 + aeroBrakeDrag;
      const brakeDecel = this.braking ? 38 : 0;

      this.speed += (thrustAccel - rollingDrag - brakeDecel) * safeDt;
      // Soft taxiway speed cap off-runway so apron & hangar turns stay smooth and controllable
      const maxGroundSpd = (!onRunway && this.taxiMode) ? 18 : this.boostSpeed;
      this.speed = THREE.MathUtils.clamp(this.speed, 0, maxGroundSpd);

      // High-authority nosewheel steering in Taxi Mode (tight 90° hangar/bay turns!) vs steady centerline steering on takeoff roll
      const maxTurnRate = this.taxiMode ? 2.45 : 0.68;
      const steerAuth = this.taxiMode
        ? Math.min(1, Math.max(this.speed > 0.25 ? 0.55 : 0, this.speed / 2.2))
        : Math.min(1, this.speed / 6.0);
      this.yaw -= inputX * maxTurnRate * steerAuth * safeDt;

      // Keep wings level on pavement
      this.roll = THREE.MathUtils.lerp(this.roll, 0, 1 - Math.exp(-10 * safeDt));

      // Nose rotation for takeoff (with flaps, Vr is slightly lower!)
      const effectiveVr = this.flapsDown ? this.rotateSpeed - 8 : this.rotateSpeed;
      if (onRunway && this.speed >= effectiveVr * 0.85 && pitchInput > 0.12) {
        const targetRot = Math.min(THREE.MathUtils.degToRad(16), pitchInput * 0.32);
        this.pitch = THREE.MathUtils.lerp(this.pitch, targetRot, 1 - Math.exp(-5 * safeDt));
      } else {
        // Nose settles naturally onto nosewheel as speed drops
        this.pitch = THREE.MathUtils.lerp(this.pitch, 0, 1 - Math.exp(-5.5 * safeDt));
      }

      // Advance along tarmac
      this._euler.set(this.pitch, this.yaw, this.roll, 'YXZ');
      this._quaternion.setFromEuler(this._euler);
      this._forward.set(0, 0, -1).applyQuaternion(this._quaternion);
      this._up.set(0, 1, 0).applyQuaternion(this._quaternion);

      const nextX = this.position.x + this._forward.x * this.speed * safeDt;
      const nextZ = this.position.z + this._forward.z * this.speed * safeDt;

      if (world.isOnAirfieldSurface(nextX, nextZ)) {
        this.position.x = nextX;
        this.position.z = nextZ;
      } else if (this.speed >= 42) {
        // Rolled off runway edge at flying speed
        this.position.x = nextX;
        this.position.z = nextZ;
        this.onGround = false;
        this.braking = false;
        this.hasFlownSinceTakeoff = true;
        this.onEvent?.('takeoff');
        return;
      } else {
        // Gently constrain slow taxiing within paved airfield perimeter
        this.speed *= 0.85;
      }

      this.position.y = world.runway.elevation + this.gearHeight;
      this.verticalSpeed = 0;

      // Check building / parked aircraft collision while rolling on airfield
      const hitObjGround = world.checkObjectCollision(this.position, 3.0);
      if (hitObjGround && this.speed > 4) {
        this.crashed = true;
        this.speed = 0;
        this.onEvent?.('crash', { reason: hitObjGround });
        return;
      }

      // Check Military Rearm & Refuel Pad in front of Ordnance Warehouse!
      const inRearm = world.isOnRearmPad(this.position.x, this.position.z);
      if (inRearm && this.speed < 1.5 && this.throttle <= 0.05) {
        if (!this.onRearmPad) {
          this.onRearmPad = true;
          this.fuel = 1.0;
          this.boostEnergy = 1.0;
          this.lowFuelWarning = false;
          this.onEvent?.('rearm-refuel');
        }
      } else if (!inRearm) {
        this.onRearmPad = false;
      }

      // Check Parking Bay completion (skip while AI tow tug is pulling aircraft out on spawn!)
      const bay = world.getParkingBayAt(this.position.x, this.position.z);
      if (bay && !world.towState?.active && this.speed < 1.2 && this.throttle <= 0.05) {
        if (this.parkedBay !== bay.id) {
          this.parkedBay = bay.id;
          this.onEvent?.('parked', { bayId: bay.id });
        }
      } else if (!bay) {
        this.parkedBay = null;
      }

      // Full stop on runway after landing
      if (this.hasFlownSinceTakeoff && !this.landedComplete && !bay && this.speed < 1.5) {
        this.landedComplete = true;
        this.onEvent?.('full-stop');
      }

      // Check liftoff on runway
      const readyToRotate = onRunway && this.speed >= effectiveVr && this.pitch > THREE.MathUtils.degToRad(4.5);
      const autoLiftoff = onRunway && this.speed >= effectiveVr + 26;

      if (readyToRotate || autoLiftoff) {
        this.onGround = false;
        this.braking = false;
        this.pitch = Math.max(this.pitch, THREE.MathUtils.degToRad(9));
        this.position.y += 1.2;
        this.hasFlownSinceTakeoff = true;
        this.landedComplete = false;
        this.parkedBay = null;
        this.onEvent?.('takeoff');
      }

      this.gForce = THREE.MathUtils.lerp(this.gForce, 1.0, 0.2);
      return;
    }

    // -----------------------------------------
    // AIRBORNE FLIGHT & REALISTIC APPROACH PHYSICS
    // -----------------------------------------
    this.braking = false;
    this.taxiMode = false;

    if (this.gameMode === 'trick' && !this.easyTrainer) {
      // TRICK MODE (Aerobatic Planes): Unrestricted 360° barrel rolls, loops & inverted flight!
      const rollRate = -inputX * this.rollResp * 0.65;
      if (Math.abs(inputX) > 0.001) {
        const dRoll = rollRate * safeDt;
        this.roll += dRoll;
        this._rollAccum += dRoll;
        if (Math.abs(this._rollAccum) >= Math.PI * 1.95) {
          this._rollAccum = 0;
          this.onEvent?.('trick', { name: '360° BARREL ROLL', bonus: 350 });
        }
      } else {
        this._rollAccum *= 0.94;
      }

      // Normalize roll angle smoothly to [-PI, PI] for HUD
      while (this.roll > Math.PI) this.roll -= Math.PI * 2;
      while (this.roll < -Math.PI) this.roll += Math.PI * 2;

      const turnRate = Math.sin(this.roll) * this.turnMult - inputX * 0.22;
      this.yaw += turnRate * safeDt;

      // Full-authority vertical pitch for loops!
      if (Math.abs(pitchInput) > 0.001) {
        const dPitch = pitchInput * this.pitchSpeed * safeDt;
        this.pitch += dPitch;
        this._pitchAccum += dPitch;
        if (Math.abs(this._pitchAccum) >= Math.PI * 1.85) {
          this._pitchAccum = 0;
          this.onEvent?.('trick', { name: 'SKY LOOP', bonus: 500 });
        }
      } else {
        this._pitchAccum *= 0.95;
      }
      this.pitch = THREE.MathUtils.clamp(this.pitch, -Math.PI * 0.48, Math.PI * 0.48);

      // Inverted flight stunt timer
      if (Math.abs(this.roll) > Math.PI * 0.72) {
        this._invertedTimer += safeDt;
        if (this._invertedTimer >= 2.0) {
          this._invertedTimer = 0;
          this.onEvent?.('trick', { name: 'INVERTED FLIGHT', bonus: 250 });
        }
      } else {
        this._invertedTimer = 0;
      }
    } else {
      const maxBank = THREE.MathUtils.degToRad(this.easyTrainer ? 38 : (this.gameMode === 'commercial' ? 42 : 62));
      const targetRoll = -inputX * maxBank;
      const shouldAutoLevel = this.autoLevel || this.easyTrainer;
      const rollResponsiveness = inputX === 0 && shouldAutoLevel ? this.rollResp * (this.easyTrainer ? 0.95 : 0.72) : this.rollResp;
      this.roll = THREE.MathUtils.lerp(this.roll, targetRoll, 1 - Math.exp(-rollResponsiveness * safeDt));

      // Bank-to-turn yaw coupling + slight rudder authority
      const turnRate = Math.sin(this.roll) * this.turnMult - inputX * 0.16;
      this.yaw += turnRate * safeDt;

      // Pitch control
      const maxPitch = THREE.MathUtils.degToRad(this.easyTrainer ? 30 : (this.gameMode === 'commercial' ? 35 : 58));
      const pitchSpeed = this.pitchSpeed;
      if (Math.abs(pitchInput) > 0.001) {
        this.pitch += pitchInput * pitchSpeed * safeDt;
      } else if (shouldAutoLevel) {
        this.pitch = THREE.MathUtils.lerp(this.pitch, 0, 1 - Math.exp(-(this.easyTrainer ? 1.8 : 1.1) * safeDt));
      }
      this.pitch = THREE.MathUtils.clamp(this.pitch, -maxPitch, maxPitch);
    }

    // Realistic drag & airspeed (flaps + landing gear + airbrakes allow controlled slow approaches)
    const minSpeedNow = this.flapsDown ? this.flapMinSpeed : this.minFlightSpeed;
    const gearDrag = this.gearDown ? (this.easyTrainer ? 6 : 18) : 0;
    const flapDrag = this.flapsDown ? (this.easyTrainer ? 10 : 24) : 0;
    const airbrakeDrag = brakeHeld ? 28 : 0;
    const baseTargetSpeed = THREE.MathUtils.lerp(minSpeedNow, this.maxSpeed, this.throttle) - gearDrag - flapDrag - airbrakeDrag;
    const targetSpeed = this.isBoosting ? this.boostSpeed : Math.max(minSpeedNow - 4, baseTargetSpeed);
    const gravityAccel = -Math.sin(this.pitch) * (this.easyTrainer ? 18 : 32);
    this.speed += (targetSpeed - this.speed) * (1 - Math.exp(-1.6 * safeDt)) + gravityAccel * safeDt;
    this.speed = THREE.MathUtils.clamp(this.speed, this.easyTrainer ? 20 : 30, this.boostSpeed * 1.08);

    // Orientation vectors
    this._euler.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this._quaternion.setFromEuler(this._euler);
    this._forward.set(0, 0, -1).applyQuaternion(this._quaternion);
    this._up.set(0, 1, 0).applyQuaternion(this._quaternion);

    // Realistic lift deficiency / glide sink when flying slow on approach (extra forgiving on Trainer!)
    const cruiseRefSpeed = this.easyTrainer ? 34 : (this.flapsDown ? 56 : 74);
    const speedRatio = Math.min(1.0, this.speed / cruiseRefSpeed);
    const liftDeficit = Math.pow(1 - speedRatio, 1.35);
    let gravitySink = liftDeficit * (this.easyTrainer ? 5.5 : (this.flapsDown ? 9.5 : 14.5));

    // Stall warning if flying dangerously slow without flaps
    this.stallWarning = this.speed < minSpeedNow + (this.easyTrainer ? 1 : 3) && !this.isBoosting;
    if (this.stallWarning && !this.easyTrainer && this.pitch > THREE.MathUtils.degToRad(14)) {
      this.pitch -= safeDt * 0.45; // Gentle nose drop on stall
    }

    // Ground Effect cushion within 16m of runway while flaring
    const overRunway = world.isOnRunway(this.position.x, this.position.z, 5);
    const runwaySurfaceY = world.runway.elevation + this.gearHeight;
    const heightAboveRunway = this.position.y - runwaySurfaceY;
    this.inGroundEffect = overRunway && heightAboveRunway > 0 && heightAboveRunway < 16;

    if (this.inGroundEffect) {
      const geFactor = 1 - heightAboveRunway / 16; // 0..1 closer to tarmac
      gravitySink *= (1 - geFactor * 0.58); // Cushions flare right above runway!
    }

    // Apply suspension bounce vertical velocity if rebounding from a firm touchdown
    if (this.bounceVy > 0.05) {
      this.bounceVy = Math.max(0, this.bounceVy - 14 * safeDt);
    } else {
      this.bounceVy = 0;
    }

    // Advance 3D position
    this.position.addScaledVector(this._forward, this.speed * safeDt);
    this.position.y += (this.bounceVy - gravitySink) * safeDt;

    // True vertical speed (m/s)
    this.verticalSpeed = (this.position.y - prevY) / safeDt;

    // Soft world boundary (expanded to 9.6 km radius so pilots can fly & orbit freely past all distant targets)
    const maxRadius = 9600;
    const distSq = this.position.x * this.position.x + this.position.z * this.position.z;
    if (distSq > maxRadius * maxRadius) {
      const toCenterAngle = Math.atan2(-this.position.x, -this.position.z);
      let diff = toCenterAngle - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * safeDt * 0.9;
    }

    // No altitude ceiling — climb as high as you want!

    // Check 3D object collisions (control tower, hangars, parked aircraft)
    const hitObj = world.checkObjectCollision(this.position, 3.4);
    if (hitObj) {
      this.crashed = true;
      this.speed = 0;
      this.onEvent?.('crash', { reason: hitObj });
      return;
    }

    // -----------------------------------------
    // REALISTIC TOUCHDOWN EVALUATION & CRASHES
    // -----------------------------------------
    if (overRunway && this.position.y <= runwaySurfaceY + 0.6 && this.verticalSpeed <= 0.8) {
      const sinkFpm = Math.round(Math.max(0, -this.verticalSpeed) * 196.85);
      const bankDeg = Math.abs(THREE.MathUtils.radToDeg(this.roll));
      const pitchDeg = THREE.MathUtils.radToDeg(this.pitch);

      if (!this.gearDown) {
        // Gear-up impact on runway -> explosion!
        this.crashed = true;
        this.speed = 0;
        this.onEvent?.('crash', { reason: 'GEAR-UP RUNWAY IMPACT' });
        return;
      }

      if (sinkFpm > 980 || bankDeg > 28 || pitchDeg < -18 || this.speed > 142) {
        // Violent runway crash -> explosion!
        this.crashed = true;
        this.speed = 0;
        this.onEvent?.('crash', { reason: `HARD IMPACT (-${sinkFpm} FPM)` });
        return;
      }

      // Firm landing (560–980 FPM) causes a realistic suspension bounce before settling!
      if (sinkFpm > 560 && this.bounceVy === 0) {
        this.position.y = runwaySurfaceY + 0.8;
        this.bounceVy = Math.min(7.5, Math.abs(this.verticalSpeed) * 0.55);
        this.speed *= 0.88;
        this.roll *= 0.35;
        this.pitch = Math.max(0.04, this.pitch * 0.5);
        this.onEvent?.('bounce', { sinkFpm });
        return;
      }

      // Successful Touchdown! Grade by vertical sink rate (FPM)
      let grade = 'GOOD';
      let bonus = 600;
      if (sinkFpm <= 280 && bankDeg <= 10) {
        grade = 'BUTTER';
        bonus = 1000;
      } else if (sinkFpm > 520) {
        grade = 'FIRM';
        bonus = 300;
      }

      this.onGround = true;
      this.position.y = runwaySurfaceY;
      this.roll = 0;
      // Preserve gentle flare nose-up pitch on touchdown so nosewheel settles realistically!
      this.pitch = THREE.MathUtils.clamp(this.pitch, 0, THREE.MathUtils.degToRad(10));
      this.throttle = Math.min(this.throttle, 0.1);
      this.isBoosting = false;
      this.lowAltitudeWarning = false;
      this.stallWarning = false;
      this.verticalSpeed = 0;
      this.onEvent?.('touchdown', { sinkFpm, grade, bonus });
      return;
    }

    // Terrain / Ocean floor warning & impact explosion (no artificial floor push-up!)
    const groundY = world.getTerrainHeight(this.position.x, this.position.z);
    const clearance = this.position.y - groundY;
    const onLandingApproach = overRunway && this.gearDown;
    this.lowAltitudeWarning = !onLandingApproach && clearance < 28;

    if (!overRunway && clearance <= 1.8) {
      this.crashed = true;
      this.speed = 0;
      const reason = groundY <= 0.5 ? 'OCEAN IMPACT' : 'TERRAIN IMPACT';
      this.onEvent?.('crash', { reason });
      return;
    }

    // Simulated G-force
    const bankG = 1 / Math.max(0.35, Math.cos(this.roll));
    const pitchG = 1 + Math.abs(pitchInput) * 1.4;
    this.gForce = THREE.MathUtils.lerp(this.gForce, Math.max(bankG, pitchG), 0.12);
  }

  getQuaternion() {
    return this._quaternion;
  }

  getForward() {
    return this._forward;
  }

  getUp() {
    return this._up;
  }

  getHeadingDeg() {
    let deg = (-THREE.MathUtils.radToDeg(this.yaw)) % 360;
    if (deg < 0) deg += 360;
    return deg;
  }

  getKnots() {
    return Math.round(this.speed * 2.15);
  }

  getAltitudeFeet() {
    return Math.max(0, Math.round(this.position.y * 3.28084));
  }

  getVerticalSpeedFpm() {
    return Math.round(this.verticalSpeed * 196.85);
  }
}
