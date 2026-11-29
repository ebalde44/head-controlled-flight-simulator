import * as THREE from 'three';

export class FighterHUD {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this._projVec = new THREE.Vector3();
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = this.width * dpr;
    this.canvas.height = this.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  draw(physics, camera, activeRingPos, airportMarkers, parkingPos, gazeState, isCamMode, missiles = [], strongposts = [], radarData = null, classOverlays = null) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = h * 0.5;

    ctx.clearRect(0, 0, w, h);

    // 1. Artificial Horizon & Pitch Ladder
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(physics.roll);

    const pitchPxPerDeg = 5.2;
    const pitchDeg = THREE.MathUtils.radToDeg(physics.pitch);
    const horizonOffset = pitchDeg * pitchPxPerDeg;

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.fillStyle = 'rgba(56, 189, 248, 0.78)';
    ctx.font = '600 11px Consolas, monospace';
    ctx.lineWidth = 1.5;

    // Clip pitch ladder to central HUD glass zone
    ctx.beginPath();
    ctx.rect(-190, -145, 380, 290);
    ctx.clip();

    for (let deg = -50; deg <= 50; deg += 10) {
      const y = horizonOffset - deg * pitchPxPerDeg;
      if (y < -150 || y > 150) continue;

      const isHorizon = deg === 0;
      const halfSpan = isHorizon ? 120 : 62;
      const gap = isHorizon ? 36 : 28;

      ctx.beginPath();
      if (deg < 0) ctx.setLineDash([5, 4]);
      else ctx.setLineDash([]);

      ctx.moveTo(-halfSpan, y);
      ctx.lineTo(-gap, y);
      ctx.moveTo(gap, y);
      ctx.lineTo(halfSpan, y);
      ctx.stroke();

      if (!isHorizon) {
        const label = `${deg > 0 ? '+' : ''}${deg}`;
        ctx.textAlign = 'right';
        ctx.fillText(label, -halfSpan - 6, y + 4);
        ctx.textAlign = 'left';
        ctx.fillText(label, halfSpan + 6, y + 4);
      }
    }
    ctx.setLineDash([]);
    ctx.restore();

    // 2. Center Aircraft Boresight Wing Symbol
    ctx.save();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 22, cy);
    ctx.lineTo(cx - 8, cy);
    ctx.lineTo(cx - 4, cy + 5);
    ctx.moveTo(cx + 22, cy);
    ctx.lineTo(cx + 8, cy);
    ctx.lineTo(cx + 4, cy + 5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#34d399';
    ctx.fill();
    ctx.restore();

    // 3. Gaze Deadzone Ring & Live Eye Steering Reticle
    const maxReticleX = Math.min(w * 0.28, 250);
    const maxReticleY = Math.min(h * 0.26, 190);
    const dzRadius = gazeState.deadzone * Math.min(maxReticleX, maxReticleY);

    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, dzRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const gx = cx + gazeState.smoothX * maxReticleX;
    const gy = cy - gazeState.smoothY * maxReticleY;

    // Vector line from center to gaze point
    const dist = Math.hypot(gx - cx, gy - cy);
    if (dist > 8) {
      ctx.strokeStyle = isCamMode ? 'rgba(52, 211, 153, 0.42)' : 'rgba(56, 189, 248, 0.42)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(gx, gy);
      ctx.stroke();
    }

    // Glowing Reticle
    const reticleColor = gazeState.isBlinking
      ? '#fbbf24'
      : isCamMode
        ? '#34d399'
        : '#38bdf8';

    ctx.strokeStyle = reticleColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(gx, gy, 13, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(gx, gy, 3, 0, Math.PI * 2);
    ctx.fillStyle = reticleColor;
    ctx.fill();
    ctx.restore();

    // 4. Left Speed Box & Right Altitude Box
    this._drawReadoutBox(ctx, cx - 260, cy, 'KTS', String(physics.getKnots()), physics.isBoosting ? '#fbbf24' : '#38bdf8', 'right');
    this._drawReadoutBox(ctx, cx + 260, cy, 'ALT FT', String(physics.getAltitudeFeet()), physics.lowAltitudeWarning ? '#f87171' : '#38bdf8', 'left');

    // G-Force, Flaps, Gear, Taxi Mode, Brakes (left side, clear of radar) & VSI (right side)
    ctx.save();
    ctx.font = '700 11px Consolas, monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.textAlign = 'right';
    let leftY = cy + 36;
    ctx.fillText(`G ${physics.gForce.toFixed(1)}`, cx - 268, leftY);
    leftY += 16;

    if (physics.flapsDown) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillText('FLAPS FULL', cx - 268, leftY);
      leftY += 16;
    }

    ctx.fillStyle = physics.gearDown ? '#34d399' : '#94a3b8';
    ctx.fillText(physics.gearDown ? '● GEAR DN' : '○ GEAR UP', cx - 268, leftY);
    leftY += 16;

    if (physics.taxiMode) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillText('● TAXI MODE', cx - 268, leftY);
      leftY += 16;
    }
    if (physics.braking) {
      ctx.fillStyle = '#fbbf24';
      ctx.fillText('■ BRAKES', cx - 268, leftY);
    }

    ctx.textAlign = 'left';
    const vsi = physics.getVerticalSpeedFpm();
    const vsiColor = Math.abs(vsi) < 550 ? '#34d399' : (Math.abs(vsi) < 880 ? '#fbbf24' : '#f87171');
    ctx.fillStyle = physics.onGround ? '#94a3b8' : vsiColor;
    ctx.fillText(`VSI ${vsi >= 0 ? '+' : ''}${vsi}`, cx + 266, cy + 36);
    ctx.restore();

    // 5. Top Heading Compass Tape
    this._drawCompass(ctx, cx, 88, physics.getHeadingDeg());

    // 6. Next Sky Ring Waypoint (Trick Mode), Airport Locators & Parking Bay Locator
    if (activeRingPos && !physics.onGround) {
      this._drawRingWaypoint(ctx, activeRingPos, camera, physics.position, w, h);
    }
    if (airportMarkers && !physics.onGround) {
      for (const ap of airportMarkers) {
        this._drawRunwayMarker(ctx, ap.pos, ap.id, camera, physics.position, w, h);
      }
    }
    if (strongposts && strongposts.length > 0 && !physics.onGround) {
      for (const sp of strongposts) {
        const col = sp.isLocked ? '#34d399' : '#f97316';
        const lbl = sp.isLocked ? `[LOCK] ${sp.id}` : sp.id;
        this._drawThreatMarker(ctx, sp.pos, lbl, col, camera, physics.position, w, h, sp.isLocked);
      }
      const locked = strongposts.find((sp) => sp.isLocked);
      if (locked && classOverlays?.militaryClass === 'fighter') {
        ctx.save();
        ctx.font = '700 12px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#34d399';
        ctx.fillText(`🎯 TARGET LOCKED: ${locked.id} — THUMB+MID / E TO FIRE AGM`, cx, cy + 144);
        ctx.restore();
      }
    }

    // Class-Specific Mission Targets (Bomber Depots + CCIP Bomb Sight, Cargo Troop Drop Zones)
    if (classOverlays && !physics.onGround) {
      if (classOverlays.militaryClass === 'bomber') {
        for (const bt of classOverlays.bombTargets || []) {
          this._drawThreatMarker(ctx, bt.pos, `💣 ${bt.id}`, '#facc15', camera, physics.position, w, h, true);
        }
        if (classOverlays.bombImpact) {
          this._drawBombSight(ctx, classOverlays.bombImpact, camera, w, h);
        }
      } else if (classOverlays.militaryClass === 'cargo') {
        for (const dz of classOverlays.dropZones || []) {
          this._drawThreatMarker(ctx, dz.pos, `📦 ${dz.id}`, '#34d399', camera, physics.position, w, h, true);
        }
      }
    }

    // Flight-Plan Assigned Primary Target Waypoint (highlighted with ★ + offscreen chevron)
    if (classOverlays?.assignedTarget && !physics.onGround) {
      this._drawAssignedTargetMarker(ctx, classOverlays.assignedTarget, camera, physics.position, w, h);
    }

    // Active Military Mission Objective Pill at top-center below compass
    if (classOverlays?.mission) {
      const m = classOverlays.mission;
      ctx.save();
      ctx.font = '700 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = m.complete ? '#34d399' : '#fbbf24';
      const tgtText = classOverlays.assignedTarget ? ` · TGT: ${classOverlays.assignedTarget.id}` : '';
      ctx.fillText(`${m.title}: ${m.detail}${tgtText}`, cx, 114);
      ctx.restore();
    }
    if (missiles && missiles.length > 0 && !physics.onGround) {
      let nearestMissileDist = Infinity;
      let hasLocked = false;
      for (const m of missiles) {
        const d = Math.round(physics.position.distanceTo(m.mesh.position));
        if (!m.divertedFlare && d < nearestMissileDist) {
          nearestMissileDist = d;
          hasLocked = true;
        }
        this._drawThreatMarker(ctx, m.mesh.position, m.divertedFlare ? 'DECOYED' : 'SAM', m.divertedFlare ? '#34d399' : '#ef4444', camera, physics.position, w, h);
      }
      if (hasLocked) {
        const flash = Math.floor(performance.now() / 160) % 2 === 0;
        if (flash) {
          ctx.save();
          ctx.font = '800 16px Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#ef4444';
          ctx.fillText(`⚠ MISSILE LOCK (${nearestMissileDist}m) — PINCH FINGERS / X FOR FLARES! ⚠`, cx, cy - 150);
          ctx.restore();
        }
      }
    }
    if (parkingPos && physics.onGround && !physics.parkedBay) {
      this._drawParkingMarker(ctx, parkingPos, camera, physics.position, w, h);
    }
    if (classOverlays?.rearmPadPos && physics.onGround && !physics.onRearmPad) {
      this._drawThreatMarker(ctx, classOverlays.rearmPadPos, '⛽ REARM / REFUEL', '#f97316', camera, physics.position, w, h, true);
    }

    // 7. Runway Takeoff, Flare, Stall & Parking Prompts
    if (physics.onGround) {
      ctx.save();
      ctx.font = '700 14px Consolas, monospace';
      ctx.textAlign = 'center';
      let promptText = 'HOLD W TO THROTTLE UP & TAKEOFF  ·  OR TAXI EAST TO PARKING';
      let promptColor = '#38bdf8';
      const vr = physics.flapsDown ? physics.rotateSpeed - 8 : physics.rotateSpeed;
      if (physics.parkedBay) {
        promptText = `✓ PARKED IN ${physics.parkedBay} — THROTTLE UP (W) TO TAXI OUT`;
        promptColor = '#34d399';
      } else if (physics.speed >= vr * 0.9) {
        promptText = '▲ TILT HEAD UP TO ROTATE & LIFTOFF! ▲';
        promptColor = '#34d399';
      } else if (physics.hasFlownSinceTakeoff && physics.speed > 26) {
        promptText = 'RUNWAY ROLLOUT — HOLD S OR B TO SLOW FOR TAXIWAY EXIT';
        promptColor = '#fbbf24';
      } else if (physics.hasFlownSinceTakeoff) {
        promptText = 'TAXI EAST VIA YELLOW TAXIWAY TO PARK IN BAY 1 OR BAY 2';
        promptColor = '#facc15';
      } else if (physics.throttle > 0.15) {
        promptText = `ACCELERATING FOR TAKEOFF (${physics.getKnots()} / ${Math.round(vr * 2.15)} KTS)`;
        promptColor = '#e2e8f0';
      }
      ctx.fillStyle = promptColor;
      ctx.fillText(promptText, cx, cy + 168);
      ctx.restore();
    } else if (physics.inGroundEffect && physics.gearDown) {
      ctx.save();
      ctx.font = '700 14px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#34d399';
      ctx.fillText('GROUND EFFECT — GENTLY FLARE NOSE UP FOR BUTTER TOUCHDOWN', cx, cy + 168);
      ctx.restore();
    } else if (physics.stallWarning) {
      const blink = Math.floor(performance.now() / 220) % 2 === 0;
      if (blink) {
        ctx.save();
        ctx.font = '800 15px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fbbf24';
        ctx.fillText('⚠ STALL — ADD THROTTLE (W) OR LOWER FLAPS (F) ⚠', cx, cy + 168);
        ctx.restore();
      }
    } else if (physics.lowFuelWarning) {
      const blink = Math.floor(performance.now() / 240) % 2 === 0;
      if (blink) {
        ctx.save();
        ctx.font = '800 15px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#f97316';
        ctx.fillText('⛽ LOW FUEL — LAND & TAXI TO REARM WAREHOUSE PAD!', cx, cy + 168);
        ctx.restore();
      }
    } else if (physics.lowAltitudeWarning) {
      const blink = Math.floor(performance.now() / 240) % 2 === 0;
      if (blink) {
        ctx.save();
        ctx.font = '800 16px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#f87171';
        ctx.fillText('▲ PULL UP — LOW ALTITUDE ▲', cx, cy + 168);
        ctx.restore();
      }
    }

    // 8. Live Circular Tactical Radar Scope (Right Side, above PiP monitor)
    if (radarData) {
      this._drawTacticalRadar(ctx, physics, radarData, w, h);
    }
  }

  _drawParkingMarker(ctx, parkingPos, camera, planePos, w, h) {
    const distMeters = Math.round(planePos.distanceTo(parkingPos));
    const v = this._projVec.copy(parkingPos).project(camera);
    const isBehind = v.z > 1;
    let sx = (v.x * 0.5 + 0.5) * w;
    let sy = (-v.y * 0.5 + 0.5) * h;
    if (isBehind) {
      sx = w - sx;
      sy = h - sy;
    }

    const pad = 54;
    const offscreen = isBehind || sx < pad || sx > w - pad || sy < pad + 40 || sy > h - pad;
    ctx.save();
    if (!offscreen) {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.strokeRect(sx - 13, sy - 9, 26, 18);
      ctx.font = '700 10px Consolas, monospace';
      ctx.fillStyle = '#facc15';
      ctx.textAlign = 'center';
      ctx.fillText(`PARKING · ${distMeters}m`, sx, sy - 13);
    } else {
      const angle = Math.atan2(sy - h * 0.5, sx - w * 0.5);
      const clampedX = Math.max(pad, Math.min(w - pad, sx));
      const clampedY = Math.max(pad + 44, Math.min(h - pad, sy));
      ctx.translate(clampedX, clampedY);
      ctx.rotate(angle);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-7, -8);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-7, 8);
      ctx.closePath();
      ctx.fill();
      ctx.rotate(-angle);
      ctx.font = '700 10px Consolas, monospace';
      ctx.fillStyle = '#facc15';
      ctx.textAlign = 'center';
      ctx.fillText(`PARK ${distMeters}m`, 0, 20);
    }
    ctx.restore();
  }

  _drawTacticalRadar(ctx, physics, data, w, h) {
    const r = 64;
    const rcx = w - r - 18;
    const rcy = h - 134 - r; // sits cleanly in bottom-right corner above the slim cockpit dash!
    const maxRange = 8000;   // meters shown on radar radius (8.0 KM for expanded desert theater!)
    const scale = r / maxRange;

    ctx.save();

    // Dark glass radar dish background
    ctx.beginPath();
    ctx.arc(rcx, rcy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(5, 16, 26, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Clip all blips inside radar scope
    ctx.save();
    ctx.beginPath();
    ctx.arc(rcx, rcy, r - 1, 0, Math.PI * 2);
    ctx.clip();

    // Range rings (600m & 1200m) + crosshairs
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
    ctx.lineWidth = 1;
    for (const frac of [0.35, 0.7]) {
      ctx.beginPath();
      ctx.arc(rcx, rcy, r * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(rcx - r, rcy);
    ctx.lineTo(rcx + r, rcy);
    ctx.moveTo(rcx, rcy - r);
    ctx.lineTo(rcx, rcy + r);
    ctx.stroke();

    // Rotating radar sweep line
    const sweepAngle = (performance.now() * 0.0022) % (Math.PI * 2);
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rcx, rcy);
    ctx.lineTo(rcx + Math.cos(sweepAngle) * r, rcy + Math.sin(sweepAngle) * r);
    ctx.stroke();

    // Heading-up coordinate transform (plane forward = UP on radar)
    const cosY = Math.cos(physics.yaw);
    const sinY = Math.sin(physics.yaw);
    const toRadar = (wx, wz) => {
      const dx = wx - physics.position.x;
      const dz = wz - physics.position.z;
      // Rotate by aircraft yaw so forward (-Z rotated by yaw) points UP (-Y on canvas)
      const rx = dx * cosY - dz * sinY;
      const ry = dx * sinY + dz * cosY;
      return { x: rcx + rx * scale, y: rcy + ry * scale };
    };

    // Airports (green runway bars)
    for (const ap of data.airports) {
      const p = toRadar(ap.x, ap.z);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(p.x - 2, p.y - 5, 4, 10);
    }

    // Strongholds + SAM Shooting Radius Circles!
    for (const sh of data.strongholds) {
      const p = toRadar(sh.x, sh.z);
      if (sh.destroyed) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(p.x - 3, p.y - 3);
        ctx.lineTo(p.x + 3, p.y + 3);
        ctx.moveTo(p.x + 3, p.y - 3);
        ctx.lineTo(p.x - 3, p.y + 3);
        ctx.stroke();
        continue;
      }

      // Dashed red SAM shooting radius!
      const radPx = sh.radius * scale;
      ctx.strokeStyle = sh.isLocked ? 'rgba(52, 211, 153, 0.7)' : 'rgba(239, 68, 68, 0.45)';
      ctx.fillStyle = 'rgba(239, 68, 68, 0.08)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, radPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      // Stronghold square blip
      ctx.fillStyle = sh.isLocked ? '#34d399' : '#f97316';
      ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
    }

    // Bomber Strategic Depots (gold squares) & Cargo Troop Drop Zones (green circles) on Radar!
    for (const bt of data.bombTargets || []) {
      if (bt.destroyed) continue;
      const p = toRadar(bt.x, bt.z);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(p.x - 3.5, p.y - 3.5, 7, 7);
    }
    for (const dz of data.dropZones || []) {
      if (dz.supplied) continue;
      const p = toRadar(dz.x, dz.z);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Other aircraft (AI patrols / live Commercial AI Traffic with heading chevrons & callsigns!)
    for (const pl of data.otherPlanes) {
      const p = toRadar(pl.x, pl.z);
      if (pl.isCommercialAI) {
        const relYaw = -(pl.yaw - physics.yaw);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(relYaw);
        ctx.fillStyle = pl.onGround ? '#2dd4bf' : '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(0, -4.5);
        ctx.lineTo(-3.2, 3.5);
        ctx.lineTo(0, 1.8);
        ctx.lineTo(3.2, 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        if (pl.callsign) {
          ctx.font = '700 7.5px Consolas, monospace';
          ctx.fillStyle = pl.onGround ? '#5eead4' : '#fde68a';
          ctx.textAlign = 'left';
          const altTag = pl.onGround ? 'GND' : `${Math.round((pl.altFt || 0) / 100)}`;
          ctx.fillText(`${pl.callsign.split(' ')[1] || pl.callsign} ${altTag}`, p.x + 5, p.y + 2);
        }
      } else {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Player AGM missiles (cyan dots)
    for (const pm of data.playerMissiles) {
      const p = toRadar(pm.x, pm.z);
      ctx.fillStyle = '#67e8f9';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Incoming Enemy SAM Missiles (flashing red triangles!)
    const flashRed = Math.floor(performance.now() / 130) % 2 === 0;
    for (const em of data.enemyMissiles) {
      const p = toRadar(em.x, em.z);
      ctx.fillStyle = em.diverted ? '#34d399' : (flashRed ? '#ef4444' : '#fbbf24');
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 4.5);
      ctx.lineTo(p.x - 3.5, p.y + 3.5);
      ctx.lineTo(p.x + 3.5, p.y + 3.5);
      ctx.closePath();
      ctx.fill();
    }

    // Center player chevron
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(rcx, rcy - 5);
    ctx.lineTo(rcx - 4, rcy + 4);
    ctx.lineTo(rcx, rcy + 2);
    ctx.lineTo(rcx + 4, rcy + 4);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    // Radar label
    ctx.font = '700 10px Consolas, monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.textAlign = 'center';
    ctx.fillText('RADAR · 8.0KM', rcx, rcy - r - 6);
    ctx.restore();
  }

  _drawBombSight(ctx, impactPos, camera, w, h) {
    const v = this._projVec.copy(impactPos).project(camera);
    if (v.z > 1) return;
    const sx = (v.x * 0.5 + 0.5) * w;
    const sy = (-v.y * 0.5 + 0.5) * h;
    if (sx < 30 || sx > w - 30 || sy < 70 || sy > h - 30) return;

    ctx.save();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, 14, 0, Math.PI * 2);
    ctx.moveTo(sx - 20, sy);
    ctx.lineTo(sx - 8, sy);
    ctx.moveTo(sx + 8, sy);
    ctx.lineTo(sx + 20, sy);
    ctx.moveTo(sx, sy - 20);
    ctx.lineTo(sx, sy - 8);
    ctx.moveTo(sx, sy + 8);
    ctx.lineTo(sx, sy + 20);
    ctx.stroke();
    ctx.font = '700 10px Consolas, monospace';
    ctx.fillStyle = '#facc15';
    ctx.textAlign = 'center';
    ctx.fillText('BOMB CCIP', sx, sy + 26);
    ctx.restore();
  }

  _drawThreatMarker(ctx, targetPos, label, color, camera, planePos, w, h, isLocked = false) {
    const distMeters = Math.round(planePos.distanceTo(targetPos));
    const v = this._projVec.copy(targetPos).project(camera);
    if (v.z > 1) return;

    const sx = (v.x * 0.5 + 0.5) * w;
    const sy = (-v.y * 0.5 + 0.5) * h;
    if (sx < 40 || sx > w - 40 || sy < 90 || sy > h - 40) return;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = isLocked ? 2.4 : 1.7;
    const r = isLocked ? 15 : 10;
    if (isLocked) {
      ctx.strokeRect(sx - r, sy - r, r * 2, r * 2);
    } else {
      ctx.beginPath();
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx + r, sy);
      ctx.lineTo(sx, sy + r);
      ctx.lineTo(sx - r, sy);
      ctx.closePath();
      ctx.stroke();
    }

    ctx.font = '700 10px Consolas, monospace';
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.fillText(`${label} · ${distMeters}m`, sx, sy - r - 6);
    ctx.restore();
  }

  _drawAssignedTargetMarker(ctx, target, camera, planePos, w, h) {
    if (!target || !target.pos) return;
    const distMeters = Math.round(planePos.distanceTo(target.pos));
    const v = this._projVec.copy(target.pos).project(camera);
    const isBehind = v.z > 1;
    let sx = (v.x * 0.5 + 0.5) * w;
    let sy = (-v.y * 0.5 + 0.5) * h;
    if (isBehind) {
      sx = w - sx;
      sy = h - sy;
    }

    const pad = 54;
    const offscreen = isBehind || sx < pad || sx > w - pad || sy < pad + 44 || sy > h - pad;
    ctx.save();
    if (!offscreen) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      const r = 17;
      ctx.beginPath();
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx + r, sy);
      ctx.lineTo(sx, sy + r);
      ctx.lineTo(sx - r, sy);
      ctx.closePath();
      ctx.stroke();

      ctx.font = '800 10px Consolas, monospace';
      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'center';
      ctx.fillText(`★ ${target.id} · ${distMeters}m`, sx, sy - r - 18);
    } else {
      const angle = Math.atan2(sy - h * 0.5, sx - w * 0.5);
      const clampedX = Math.max(pad, Math.min(w - pad, sx));
      const clampedY = Math.max(pad + 44, Math.min(h - pad, sy));
      ctx.translate(clampedX, clampedY);
      ctx.rotate(angle);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(-8, -8);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-8, 8);
      ctx.closePath();
      ctx.fill();
      ctx.rotate(-angle);
      ctx.font = '800 10px Consolas, monospace';
      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'center';
      ctx.fillText(`★ TGT ${distMeters}m`, 0, 20);
    }
    ctx.restore();
  }

  _drawRunwayMarker(ctx, runwayPos, label, camera, planePos, w, h) {
    const distMeters = Math.round(planePos.distanceTo(runwayPos));
    const v = this._projVec.copy(runwayPos).project(camera);
    if (v.z > 1) return; // only show when in front of aircraft to keep HUD clean

    const sx = (v.x * 0.5 + 0.5) * w;
    const sy = (-v.y * 0.5 + 0.5) * h;
    if (sx < 40 || sx > w - 40 || sy < 90 || sy > h - 40) return;

    ctx.save();
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(sx - 12, sy - 7, 24, 14);
    ctx.font = '700 10px Consolas, monospace';
    ctx.fillStyle = '#34d399';
    ctx.textAlign = 'center';
    ctx.fillText(`${label} · ${distMeters}m`, sx, sy - 11);
    ctx.restore();
  }

  _drawReadoutBox(ctx, x, y, label, value, color, align) {
    ctx.save();
    const boxW = 86;
    const boxH = 38;
    const bx = align === 'right' ? x - boxW : x;
    const by = y - boxH * 0.5;

    ctx.fillStyle = 'rgba(8, 16, 30, 0.62)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.font = '700 10px Consolas, monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.9)';
    ctx.textAlign = 'center';
    ctx.fillText(label, bx + boxW * 0.5, by + 13);

    ctx.font = '700 16px Consolas, monospace';
    ctx.fillStyle = color;
    ctx.fillText(value, bx + boxW * 0.5, by + 31);
    ctx.restore();
  }

  _drawCompass(ctx, cx, y, headingDeg) {
    ctx.save();
    const tapeW = 240;
    ctx.beginPath();
    ctx.rect(cx - tapeW * 0.5, y - 18, tapeW, 34);
    ctx.clip();

    ctx.fillStyle = 'rgba(8, 16, 30, 0.52)';
    ctx.fillRect(cx - tapeW * 0.5, y - 16, tapeW, 28);

    const pxPerDeg = 3.2;
    const startDeg = Math.floor(headingDeg / 10) * 10 - 50;
    const cardinals = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 11px Consolas, monospace';
    ctx.textAlign = 'center';

    for (let d = startDeg; d <= startDeg + 100; d += 10) {
      const dx = (d - headingDeg) * pxPerDeg;
      const x = cx + dx;
      const norm = ((d % 360) + 360) % 360;
      const isMajor = norm % 30 === 0;

      ctx.beginPath();
      ctx.moveTo(x, y + 10);
      ctx.lineTo(x, isMajor ? y + 2 : y + 6);
      ctx.stroke();

      if (isMajor) {
        const txt = cardinals[norm] ?? String(norm).padStart(3, '0');
        ctx.fillText(txt, x, y - 2);
      }
    }
    ctx.restore();

    // Center pointer triangle
    ctx.save();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(cx, y + 12);
    ctx.lineTo(cx - 5, y + 19);
    ctx.lineTo(cx + 5, y + 19);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawRingWaypoint(ctx, ringPos, camera, planePos, w, h) {
    const distMeters = Math.round(planePos.distanceTo(ringPos));
    const v = this._projVec.copy(ringPos).project(camera);

    const isBehind = v.z > 1;
    let sx = (v.x * 0.5 + 0.5) * w;
    let sy = (-v.y * 0.5 + 0.5) * h;

    if (isBehind) {
      sx = w - sx;
      sy = h - sy;
    }

    const pad = 54;
    const offscreen = isBehind || sx < pad || sx > w - pad || sy < pad + 40 || sy > h - pad;

    ctx.save();
    if (!offscreen) {
      // Diamond target lock bracket around active ring
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      const r = 18;
      ctx.beginPath();
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx + r, sy);
      ctx.lineTo(sx, sy + r);
      ctx.lineTo(sx - r, sy);
      ctx.closePath();
      ctx.stroke();

      ctx.font = '700 11px Consolas, monospace';
      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'center';
      ctx.fillText(`NEXT RING ${distMeters}m`, sx, sy - r - 8);
    } else {
      // Clamp to screen edge & draw directional chevron
      const angle = Math.atan2(sy - h * 0.5, sx - w * 0.5);
      const clampedX = Math.max(pad, Math.min(w - pad, sx));
      const clampedY = Math.max(pad + 44, Math.min(h - pad, sy));

      ctx.translate(clampedX, clampedY);
      ctx.rotate(angle);
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-8, -9);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fill();
      ctx.rotate(-angle);

      ctx.font = '700 10px Consolas, monospace';
      ctx.fillStyle = '#fbbf24';
      ctx.textAlign = 'center';
      ctx.fillText(`${distMeters}m`, 0, 22);
    }
    ctx.restore();
  }
}
