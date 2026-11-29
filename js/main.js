import { EyeTracker } from './eyeTracker.js';
import { FlightPhysics } from './flightPhysics.js';
import { FlightWorld } from './world.js';
import { FighterHUD } from './hud.js';
import { FlightAudio } from './audio.js';
import { ATCController } from './atc.js';
import { AIRCRAFT_CATALOG, getAircraftForMode, getAircraftSpec } from './aircraftCatalog.js';

// DOM Elements
const simCanvas = document.getElementById('sim-canvas');
const hudCanvas = document.getElementById('hud-canvas');
const startModal = document.getElementById('start-modal');
const launchStatus = document.getElementById('launch-status');
const btnStartEye = document.getElementById('btn-start-eye');
const btnStartMouse = document.getElementById('btn-start-mouse');

const topBar = document.getElementById('top-bar');
const cockpitDash = document.getElementById('cockpit-dash');
const atcPanel = document.getElementById('atc-panel');
const atcStation = document.getElementById('atc-station');
const atcCallsign = document.getElementById('atc-callsign');
const atcTranscript = document.getElementById('atc-transcript');
const atcChecklist = document.getElementById('atc-checklist');
const btnAtcAction = document.getElementById('btn-atc-action');
const btnAtcTow = document.getElementById('btn-atc-tow');
const btnGseRefuel = document.getElementById('btn-gse-refuel');
const btnGroundOps = document.getElementById('btn-ground-ops');
const btnAtcEmergency = document.getElementById('btn-atc-emergency');
const bottomLeftHud = document.getElementById('bottom-left-hud');
const pipContainer = document.getElementById('pip-container');
const pipPlaceholder = document.getElementById('pip-placeholder');
const pipStatusText = document.getElementById('pip-status-text');
const pipFps = document.getElementById('pip-fps');
const gazeReadout = document.getElementById('gaze-readout');
const blinkIndicator = document.getElementById('blink-indicator');

const trackingDot = document.getElementById('tracking-dot');
const controlModeBadge = document.getElementById('control-mode-badge');
const hudScore = document.getElementById('hud-score');
const hudRings = document.getElementById('hud-rings');
const hudStreak = document.getElementById('hud-streak');
const throttleBar = document.getElementById('throttle-bar');
const throttlePct = document.getElementById('throttle-pct');
const boostBar = document.getElementById('boost-bar');
const boostStatus = document.getElementById('boost-status');
const fuelRow = document.getElementById('fuel-row');
const fuelBar = document.getElementById('fuel-bar');
const fuelPct = document.getElementById('fuel-pct');

const btnHome = document.getElementById('btn-home');
const btnHangar = document.getElementById('btn-hangar');
const btnFlares = document.getElementById('btn-flares');
const btnFireAgm = document.getElementById('btn-fire-agm');
const btnCannon = document.getElementById('btn-cannon');
const hintFlares = document.getElementById('hint-flares');
const hintAgm = document.getElementById('hint-agm');
const hangarPanel = document.getElementById('hangar-panel');
const hangarTitle = document.getElementById('hangar-title');
const btnCloseHangar = document.getElementById('btn-close-hangar');
const hangarList = document.getElementById('hangar-list');
const btnSpawnRunway = document.getElementById('btn-spawn-runway');
const modeCards = document.querySelectorAll('.mode-card');
const btnGear = document.getElementById('btn-gear');
const btnFlaps = document.getElementById('btn-flaps');
const btnCalibrate = document.getElementById('btn-calibrate');
const btnTime = document.getElementById('btn-time');
const btnCamera = document.getElementById('btn-camera');
const btnMode = document.getElementById('btn-mode');
const btnFlightPlan = document.getElementById('btn-flightplan');
const flightPlanPanel = document.getElementById('flightplan-panel');
const btnCloseFlightPlan = document.getElementById('btn-close-flightplan');
const fpCallsign = document.getElementById('fp-callsign');
const fpDepRwy = document.getElementById('fp-dep-rwy');
const fpDest = document.getElementById('fp-dest');
const fpMission = document.getElementById('fp-mission');
const fpCargoSection = document.getElementById('fp-cargo-section');
const fpCargoLoad = document.getElementById('fp-cargo-load');
const fpAlt = document.getElementById('fp-alt');
const fpMapSection = document.getElementById('fp-map-section');
const fpMapCanvas = document.getElementById('fp-tactical-map');
const fpMapWrap = fpMapCanvas?.parentElement;
const fpTargetSelect = document.getElementById('fp-target');
const fpTargetBadge = document.getElementById('fp-target-badge');
const fpTargetError = document.getElementById('fp-target-error');
const btnSubmitFp = document.getElementById('btn-submit-fp');
let fpSelectedTargetId = '';
let fpMapPoints = []; // cached screen coords for click hit-testing
const btnControls = document.getElementById('btn-controls');
const controlsPanel = document.getElementById('controls-panel');
const btnCloseControls = document.getElementById('btn-close-controls');
const ctrlTabBtns = document.querySelectorAll('.ctrl-tab');
const ctrlTabHead = document.getElementById('ctrl-tab-head');
const ctrlTabKeyboard = document.getElementById('ctrl-tab-keyboard');
const btnSettings = document.getElementById('btn-settings');
const btnMute = document.getElementById('btn-mute');
const settingsPanel = document.getElementById('settings-panel');
const btnCloseSettings = document.getElementById('btn-close-settings');
const btnResetPlane = document.getElementById('btn-reset-plane');

const selectTrackingMode = document.getElementById('select-tracking-mode');
const sliderSensX = document.getElementById('slider-sens-x');
const sliderSensY = document.getElementById('slider-sens-y');
const sliderDeadzone = document.getElementById('slider-deadzone');
const sliderSmoothing = document.getElementById('slider-smoothing');
const valSensX = document.getElementById('val-sens-x');
const valSensY = document.getElementById('val-sens-y');
const valDeadzone = document.getElementById('val-deadzone');
const valSmoothing = document.getElementById('val-smoothing');
const chkInvertPitch = document.getElementById('chk-invert-pitch');
const chkBlinkBoost = document.getElementById('chk-blink-boost');
const chkAutoLevel = document.getElementById('chk-auto-level');

const calibrationOverlay = document.getElementById('calibration-overlay');
const calText = document.getElementById('cal-text');
const eventBanner = document.getElementById('event-banner');

// Core Subsystems
const world = new FlightWorld(simCanvas);
const physics = new FlightPhysics();
const hud = new FighterHUD(hudCanvas);
const audio = new FlightAudio();
const atc = new ATCController(audio);
const eyeTracker = new EyeTracker(
  document.getElementById('webcam-video'),
  document.getElementById('eye-overlay-canvas')
);

// App State
let started = false;
let gameMode = 'military'; // 'military' | 'commercial' | 'trick'
let controlSource = 'mouse'; // 'eye' | 'mouse'
let activeAircraftId = 'f22';
let flaresRemaining = 30;
let agmsRemaining = 12;
let bombsRemaining = 16;
let palletsRemaining = 12;
let score = 0;
let ringsCleared = 0;
let streak = 1;
let bannerTimeout = null;
let crashResetTimeout = null;

// Mouse & Keyboard fallback state
const mouseInput = { x: 0, y: 0, smoothX: 0, smoothY: 0 };
const keys = new Set();

function showBanner(text, duration = 2200) {
  eventBanner.textContent = text;
  eventBanner.classList.remove('hidden');
  clearTimeout(bannerTimeout);
  bannerTimeout = setTimeout(() => {
    eventBanner.classList.add('hidden');
  }, duration);
}

function showLaunchStatus(msg, isError = false) {
  launchStatus.textContent = msg;
  launchStatus.classList.remove('hidden');
  launchStatus.classList.toggle('error', isError);
}

function updateModeUI() {
  const isCam = controlSource === 'eye' && eyeTracker.isRunning;
  trackingDot.classList.toggle('active', isCam && eyeTracker.faceDetected);
  const modeLabel = eyeTracker.mode === 'head-only'
    ? 'HEAD TRACKING'
    : eyeTracker.mode === 'eye-only'
      ? 'PURE EYE MODE'
      : 'HEAD + EYE MODE';
  controlModeBadge.textContent = isCam ? modeLabel : 'MOUSE / KEYBOARD';
  controlModeBadge.classList.toggle('eye-active', isCam);
  btnMode.innerHTML = isCam ? '<span>🖱</span> Mouse Mode' : '<span>👤</span> Head Mode';
  btnMode.classList.toggle('active', isCam);
  pipPlaceholder.classList.toggle('hidden', isCam);
  pipStatusText.textContent = isCam
    ? (eyeTracker.faceDetected ? (eyeTracker.mode === 'head-only' ? 'HEAD LOCKED' : 'IRIS LOCKED') : 'SEARCHING FACE...')
    : 'CAMERA OFF';
}

function updateGearUI() {
  btnGear.innerHTML = physics.gearDown ? '<span>🛞</span> Gear DN' : '<span>🛞</span> Gear UP';
  btnGear.classList.toggle('active', physics.gearDown);
}

function updateATCUI() {
  atcStation.textContent = `${atc.station} · ${atc.freq}`;
  atcCallsign.textContent = atc.callsign;
  atcTranscript.textContent = `"${atc.lastMessage}"`;

  const cl = atc.getChecklist(physics);
  btnAtcAction.textContent = cl.actionLabel.replace('Request ', '');
  atcChecklist.innerHTML = cl.items
    .map((it) => `<li class="${it.done ? 'done' : ''}"><span>${it.done ? '✔' : '○'}</span> ${it.label.split('(')[0].trim()}</li>`)
    .join('');

  // Show contextual Tow/Pushback, Fuel Truck & Commercial Ground Ops (Cargo Unload / Pax Disembark) buttons
  syncTowButtonUI();
  syncRefuelButtonUI();
  syncGroundOpsButtonUI();

  // Show red Emergency Scramble Takeoff button only in Military mode while on the ground!
  const showScramble = gameMode === 'military' && started && physics.onGround && !physics.crashed;
  btnAtcEmergency.classList.toggle('hidden', !showScramble);
}

atc.onUpdateUI = updateATCUI;

function syncGroundOpsButtonUI() {
  if (!btnGroundOps) return;
  const is747 = activeAircraftId === 'b747' || activeAircraftId === 'b747f';
  if (!started || gameMode !== 'commercial' || !is747 || !physics.onGround || physics.crashed || physics.speed > 4) {
    btnGroundOps.classList.add('hidden');
    return;
  }
  btnGroundOps.classList.remove('hidden');
  if (world.isCommercialGroundOpsActive()) {
    btnGroundOps.textContent = '✕ Stop Ops (L)';
    btnGroundOps.title = 'Cancel Ground Operations (L)';
  } else if (activeAircraftId === 'b747f') {
    btnGroundOps.textContent = '🚛 Unload Cargo (L)';
    btnGroundOps.title = 'Open Nose Cargo Door & Call Cargo High-Loader Truck (L)';
  } else {
    btnGroundOps.textContent = '🚶 Disembark Pax (L)';
    btnGroundOps.title = 'Dock Motorized Airstairs & Shuttle Bus to Disembark Passengers (L)';
  }
}

function syncRefuelButtonUI() {
  if (!btnGseRefuel) return;
  if (!started || gameMode !== 'commercial' || !physics.onGround || physics.crashed || physics.speed > 4) {
    btnGseRefuel.classList.add('hidden');
    return;
  }
  btnGseRefuel.classList.remove('hidden');
  btnGseRefuel.textContent = '⛽ Refuel (J)';
  btnGseRefuel.title = 'Dispatch Aviation Fuel Truck under the wing to refuel (J)';
}

function handleRefuelRequest() {
  if (!started || gameMode !== 'commercial' || !physics.onGround || physics.crashed) return;
  if (physics.speed > 4) {
    showBanner('COME TO A FULL STOP BEFORE REQUESTING FUEL TRUCK!', 2000);
    return;
  }
  audio.init();
  physics.throttle = 0;
  // Slightly dip fuel if already 100% so user sees the live Jet-A1 pump fill bar in action!
  if ((physics.fuel ?? 100) >= 99) physics.fuel = 65;
  const ok = world.requestCommercialRefuel(
    physics,
    activeAircraftId,
    (msg) => {
      showBanner(msg, 3200);
      audio.playBeep(660);
    },
    () => {
      audio.playRingChime(5);
      atc.transmit(`${atc.callsign}, Fuel Truck reports 100% Jet-A1 onboard and clear of wing.`);
      showBanner('✅ REFUELING COMPLETE — 100% JET-A1 ONBOARD!', 3400);
      updateATCUI();
    }
  );
  if (ok) {
    atc.transmit(`${atc.callsign}, Aviation Fuel Truck dispatched via GSE Service Road to your wing.`);
  }
}

function handleGroundOpsAction() {
  if (!started || gameMode !== 'commercial' || !physics.onGround || physics.crashed) return;
  if (activeAircraftId !== 'b747' && activeAircraftId !== 'b747f') return;
  if (physics.speed > 4) {
    showBanner('COME TO A FULL STOP BEFORE STARTING GROUND OPS!', 2000);
    return;
  }
  audio.init();
  physics.throttle = 0;

  if (activeAircraftId === 'b747f') {
    const loadUnits = parseInt(atc.flightPlan?.cargoLoad || fpCargoLoad?.value || '2', 10);
    const ok = world.requestCommercialCargoUnload(
      physics,
      loadUnits,
      (msg) => {
        showBanner(msg, 3400);
        audio.playBeep(620);
      },
      (ulds) => {
        score += 600;
        hudScore.textContent = String(score);
        audio.playRingChime(6);
        atc.transmit(`${atc.callsign}, Ramp Ops confirms all ${ulds} ULDs transferred via High Loader to Cargo Truck and bound for Cargo Warehouse.`);
        showBanner(`✅ CARGO UNLOAD COMPLETE — ${ulds} ULDs SENT TO WAREHOUSE BAYS! +600 PTS`, 4200);
        syncGroundOpsButtonUI();
      }
    );
    if (ok) {
      atc.transmit(`${atc.callsign}, Cargo High Loader and Flatbed Truck dispatched via GSE Road for ${loadUnits} ULD unload.`);
    }
    syncGroundOpsButtonUI();
    return;
  }

  if (world.isCommercialGroundOpsActive()) {
    world.cancelCommercialGroundOps();
    showBanner('GROUND OPERATIONS CANCELLED', 1800);
    syncGroundOpsButtonUI();
    return;
  }

  world.startCommercialGroundOps(
    'pax-disembark',
    physics,
    (msg) => {
      showBanner(msg, 3400);
      audio.playBeep(760);
    },
    () => {
      score += 600;
      hudScore.textContent = String(score);
      audio.playRingChime(6);
      atc.transmit(`${atc.callsign}, Ramp Ops confirms all 403 passengers disembarked and airstairs clear.`);
      showBanner('✅ ALL 403 PASSENGERS DISEMBARKED TO SHUTTLE BUS! +600 PTS', 4200);
      syncGroundOpsButtonUI();
    }
  );
  syncGroundOpsButtonUI();
}

function syncTowButtonUI() {
  if (!started || !physics.onGround || physics.crashed || world.towState.active) {
    btnAtcTow.classList.add('hidden');
    return;
  }
  if (physics.position.x > 76) {
    const isSmallComm = gameMode === 'commercial' && activeAircraftId === 'cessna172';
    btnAtcTow.textContent = gameMode === 'commercial'
      ? (isSmallComm ? '🚜 Compact Tug (U)' : '🚜 Pushback (U)')
      : '🚜 Pull Out (U)';
    btnAtcTow.title = gameMode === 'commercial'
      ? 'Call Blueprint Pushback / Compact Tug via GSE Service Road (U)'
      : 'Call Tow Tug to Pull Out of Bay (U)';
    btnAtcTow.classList.remove('hidden');
  } else if (world.canPushBackToBay(physics, activeAircraftId)) {
    btnAtcTow.textContent = '🚜 Back In (U)';
    btnAtcTow.title = 'Call Tow Tug to Back Into Bay (U)';
    btnAtcTow.classList.remove('hidden');
  } else {
    btnAtcTow.classList.add('hidden');
  }
}

function handleTowRequest() {
  if (!started || physics.crashed || !physics.onGround || world.towState.active) return;
  audio.init();

  // Commercial Mode: Dispatch real 3D Blueprint Pushback Tug (A320neo & bigger) or Compact Tug (smaller than A320)!
  if (gameMode === 'commercial' && physics.position.x > 76) {
    physics.throttle = 0;
    const isSmall = activeAircraftId === 'cessna172';
    const ok = world.requestCommercialPushback(
      physics,
      activeAircraftId,
      (msg) => showBanner(msg, 2800),
      () => {
        audio.playBeep(860);
        atc.transmit(`${atc.callsign}, ${isSmall ? 'Compact Tug' : 'Pushback Tug'} disconnected on taxiway. Cleared to taxi to Runway 36.`);
        showBanner('🚜 PUSHBACK COMPLETE — TAXI TO RUNWAY 36!', 2800);
        updateATCUI();
        renderHangarList();
      }
    );
    if (ok) {
      audio.playGearToggle();
      atc.transmit(`${atc.callsign}, ${isSmall ? 'Compact Pushback Tug' : 'Heavy Pushback Tug'} dispatched from GSE Parking via GSE Service Road.`);
      updateATCUI();
    }
    return;
  }

  // Case 1: Inside hangar/bay (x > 76) -> Pull out right before the parallel taxiway line
  if (physics.position.x > 76) {
    if (world.startTowToTaxiway(physics, () => {
      audio.playBeep(860);
      atc.transmit(`${atc.callsign}, tow disconnected before taxiway line. Cleared to taxi to Runway 36.`);
      showBanner('🚜 TOW COMPLETE — TAXI ONTO YELLOW LINE TO RUNWAY 36!', 2600);
      updateATCUI();
      renderHangarList();
    })) {
      audio.playGearToggle();
      atc.transmit(`${atc.callsign}, Ground tow tractor en route to pull you out of the bay.`);
      showBanner('🚜 AI TOW TUG EN ROUTE — PULLING OUT OF BAY!', 2600);
      updateATCUI();
    }
    return;
  }

  // Case 2: On parallel taxiway near hangar/bay -> Back aircraft tail-first into its parking space!
  const bay = world.canPushBackToBay(physics, activeAircraftId);
  if (bay) {
    if (world.startPushBackToBay(physics, activeAircraftId, (parkedBay) => {
      audio.playRingChime(5);
      atc.onParked(parkedBay.id);
      if (gameMode === 'military') {
        score += 500;
        hudScore.textContent = String(score);
      }
      showBanner(`🚜 BACKED INTO ${parkedBay.id}! AIRCRAFT SWITCHING UNLOCKED`, 3200);
      updateATCUI();
      renderHangarList();
    })) {
      audio.playGearToggle();
      atc.transmit(`${atc.callsign}, Ground tow tractor en route to back you into ${bay.id}.`);
      showBanner(`🚜 AI TOW TUG EN ROUTE — BACKING INTO ${bay.id}!`, 2600);
      updateATCUI();
    }
  }
}

function getMilitaryMapTargets() {
  const targets = [];
  const shortName = (id) => id
    .replace(' STRONGHOLD', '')
    .replace(' (WEST CANYON)', '')
    .replace(' (EAST RIDGE)', '')
    .replace(' (FAR SOUTH VALLEY)', '')
    .replace('WEST FUEL DEPOT', 'W. FUEL')
    .replace('SOUTH COMMAND BUNKER', 'S. BUNKER')
    .replace('EAST MUNITIONS PLANT', 'E. MUNI');

  for (const s of world.samSites || []) {
    if (s.destroyed) continue;
    targets.push({
      id: s.id,
      short: shortName(s.id),
      type: 'sam',
      typeLabel: 'Stronghold',
      x: s.x,
      z: s.z,
      engageRadius: s.engageRadius || 620,
      color: '#ef4444'
    });
  }
  for (const d of world.bombTargets || []) {
    if (d.destroyed) continue;
    targets.push({
      id: d.id,
      short: shortName(d.id),
      type: 'depot',
      typeLabel: 'Bomb Depot',
      x: d.x,
      z: d.z,
      color: '#f59e0b'
    });
  }
  for (const dz of world.dropZones || []) {
    if (dz.supplied) continue;
    targets.push({
      id: dz.id,
      short: shortName(dz.id),
      type: 'dz',
      typeLabel: 'Drop Zone',
      x: dz.x,
      z: dz.z,
      color: '#34d399'
    });
  }
  return targets;
}

function selectFlightPlanTarget(targetId) {
  fpSelectedTargetId = targetId || '';
  if (fpTargetSelect && fpTargetSelect.value !== fpSelectedTargetId) {
    fpTargetSelect.value = fpSelectedTargetId;
  }
  if (fpTargetError) fpTargetError.classList.add('hidden');
  if (fpMapWrap) fpMapWrap.classList.remove('error');

  const targets = getMilitaryMapTargets();
  const sel = targets.find((t) => t.id === fpSelectedTargetId);
  if (fpTargetBadge) {
    if (sel) {
      const distKm = (Math.hypot(sel.x, sel.z) / 1000).toFixed(1);
      fpTargetBadge.textContent = `${sel.short} · ${distKm} KM`;
      fpTargetBadge.classList.add('selected');
    } else {
      fpTargetBadge.textContent = 'NONE SELECTED';
      fpTargetBadge.classList.remove('selected');
    }
  }
  drawFlightPlanMap();
}

function drawFlightPlanMap() {
  if (!fpMapCanvas || gameMode !== 'military') return;
  const ctx = fpMapCanvas.getContext('2d');
  const w = fpMapCanvas.width;
  const h = fpMapCanvas.height;

  // World bounds mapped cleanly onto canvas (AFB is at 0,0)
  const minX = -7100;
  const maxX = 7100;
  const minZ = -1650; // North (top)
  const maxZ = 7650;  // South (bottom)
  const toCanvas = (wx, wz) => ({
    cx: ((wx - minX) / (maxX - minX)) * w,
    cy: ((wz - minZ) / (maxZ - minZ)) * h
  });
  const scaleX = w / (maxX - minX);

  // Background desert terrain tint + Northern Naval Bay water band
  ctx.fillStyle = '#07111f';
  ctx.fillRect(0, 0, w, h);

  const bayBottom = toCanvas(0, -1040).cy;
  ctx.fillStyle = 'rgba(14, 116, 144, 0.28)';
  ctx.fillRect(0, 0, w, Math.max(0, bayBottom));
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, bayBottom);
  ctx.lineTo(w, bayBottom);
  ctx.stroke();

  // Subtle tactical grid (2 km spacing)
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let gx = -6000; gx <= 6000; gx += 2000) {
    const px = toCanvas(gx, 0).cx;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
  }
  for (let gz = 0; gz <= 6000; gz += 2000) {
    const py = toCanvas(0, gz).cy;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(w, py);
    ctx.stroke();
  }

  // Range rings around OCULUS AFB (2km, 4km, 6km)
  const afb = toCanvas(0, 0);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.setLineDash([3, 3]);
  for (const rMeters of [2000, 4000, 6000]) {
    ctx.beginPath();
    ctx.arc(afb.cx, afb.cy, rMeters * scaleX, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Compass labels
  ctx.font = '700 9px Consolas, monospace';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.textAlign = 'center';
  ctx.fillText('N · NAVAL BAY', w * 0.5, 11);
  ctx.fillText('S', w * 0.5, h - 4);
  ctx.textAlign = 'left';
  ctx.fillText('W', 5, h * 0.5);
  ctx.textAlign = 'right';
  ctx.fillText('E', w - 5, h * 0.5);

  // Selected target flight route line from OCULUS AFB
  const targets = getMilitaryMapTargets();
  const selTarget = targets.find((t) => t.id === fpSelectedTargetId);
  if (selTarget) {
    const tp = toCanvas(selTarget.x, selTarget.z);
    ctx.save();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(afb.cx, afb.cy);
    ctx.lineTo(tp.cx, tp.cy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Bearing & distance pill along route
    const hdg = Math.round(((Math.atan2(selTarget.x, -selTarget.z) * 180) / Math.PI + 360) % 360);
    const distKm = (Math.hypot(selTarget.x, selTarget.z) / 1000).toFixed(1);
    const mx = (afb.cx + tp.cx) * 0.5;
    const my = (afb.cy + tp.cy) * 0.5;
    ctx.font = '700 9px Consolas, monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.textAlign = 'center';
    ctx.fillText(`${String(hdg).padStart(3, '0')}° · ${distKm}km`, mx, my - 5);
    ctx.restore();
  }

  // OCULUS AFB Runway icon at center
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(afb.cx - 2.5, afb.cy - 9, 5, 18);
  ctx.strokeStyle = '#e0f2fe';
  ctx.lineWidth = 1;
  ctx.strokeRect(afb.cx - 7, afb.cy - 11, 14, 22);
  ctx.font = '800 9px Consolas, monospace';
  ctx.fillStyle = '#e0f2fe';
  ctx.textAlign = 'center';
  ctx.fillText('OCULUS AFB', afb.cx, afb.cy + 21);

  // Draw all Strongholds, Bomb Depots & Drop Zones
  fpMapPoints = [];
  for (const t of targets) {
    const p = toCanvas(t.x, t.z);
    const isSel = t.id === fpSelectedTargetId;
    fpMapPoints.push({ target: t, cx: p.cx, cy: p.cy });

    // Subtle SAM engage radius circle
    if (t.type === 'sam') {
      ctx.beginPath();
      ctx.arc(p.cx, p.cy, t.engageRadius * scaleX, 0, Math.PI * 2);
      ctx.strokeStyle = isSel ? 'rgba(239, 68, 68, 0.55)' : 'rgba(239, 68, 68, 0.18)';
      ctx.lineWidth = isSel ? 1.2 : 0.8;
      ctx.stroke();
    }

    // Target icon shape
    ctx.fillStyle = t.color;
    if (t.type === 'sam') {
      ctx.beginPath();
      ctx.moveTo(p.cx, p.cy - 5.5);
      ctx.lineTo(p.cx + 5, p.cy + 4.5);
      ctx.lineTo(p.cx - 5, p.cy + 4.5);
      ctx.closePath();
      ctx.fill();
    } else if (t.type === 'depot') {
      ctx.fillRect(p.cx - 4, p.cy - 4, 8, 8);
    } else {
      ctx.beginPath();
      ctx.arc(p.cx, p.cy, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Highlight reticle if selected
    if (isSel) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(p.cx, p.cy, 10, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Compact label
    ctx.font = isSel ? '800 9px Consolas, monospace' : '700 8px Consolas, monospace';
    ctx.fillStyle = isSel ? '#ffffff' : t.color;
    ctx.textAlign = 'center';
    ctx.fillText(t.short, p.cx, p.cy - 8);
  }
}

function populateFlightPlanOptions() {
  fpCallsign.value = atc.callsign;

  // Populate destination airports/runways for active map
  const airports = world.getAirportMarkers();
  fpDest.innerHTML = '';
  for (const ap of airports) {
    for (const rwy of ['RWY 36', 'RWY 18']) {
      const opt = document.createElement('option');
      opt.value = `${ap.id} · ${rwy}`;
      opt.textContent = `${ap.id} (${rwy})`;
      fpDest.appendChild(opt);
    }
  }
  if (gameMode === 'commercial' && fpDest.options.length > 2) {
    fpDest.selectedIndex = 2; // Default commercial destination to NORTH BAY INTL!
  }

  // Populate mode-appropriate missions
  const missionMap = {
    military: [
      'SEAD Stronghold Strike',
      'Strategic Bombing Run',
      'Allied Troop Resupply',
      'Combat Air Patrol (CAP)'
    ],
    commercial: [
      'Regional Passenger Flight',
      'Express Charter Route',
      'Pattern & Touch-and-Go'
    ],
    trick: [
      'Sky Ring Stunt Course',
      'Freestyle Aerobatic Demo'
    ]
  };
  const missions = missionMap[gameMode] || missionMap.military;
  fpMission.innerHTML = '';
  for (const m of missions) {
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = m;
    fpMission.appendChild(opt);
  }
  if (gameMode === 'military') {
    const mClass = getActiveMilitaryClass();
    fpMission.selectedIndex = mClass === 'bomber' ? 1 : (mClass === 'cargo' ? 2 : 0);
  }

  // Show Commercial Cargo Load selector (controls how many Cargo Trucks are dispatched for 747-400F!)
  if (fpCargoSection) fpCargoSection.classList.toggle('hidden', gameMode !== 'commercial');

  // Populate Military Tactical Target Map & dropdown
  const showMilMap = gameMode === 'military';
  if (fpMapSection) fpMapSection.classList.toggle('hidden', !showMilMap);
  if (showMilMap && fpTargetSelect) {
    const targets = getMilitaryMapTargets();
    fpTargetSelect.innerHTML = '<option value="">— Click a target on map or select here —</option>';
    for (const t of targets) {
      const distKm = (Math.hypot(t.x, t.z) / 1000).toFixed(1);
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = `[${t.typeLabel}] ${t.id} (${distKm} km)`;
      fpTargetSelect.appendChild(opt);
    }
    const existingId = atc.flightPlan?.target?.id || '';
    const stillValid = targets.some((t) => t.id === existingId);
    selectFlightPlanTarget(stillValid ? existingId : '');
  }
}

function updateFlightPlanBtnUI() {
  const filed = !!atc.flightPlan;
  btnFlightPlan.innerHTML = filed ? '<span>📋</span> Plan ✓' : '<span>📋</span> Plan';
  btnFlightPlan.classList.toggle('active', filed);
}

function openFlightPlanPanel() {
  populateFlightPlanOptions();
  flightPlanPanel.classList.remove('hidden');
  hangarPanel.classList.add('hidden');
}

function handleATCButton() {
  if (!started || physics.crashed) return;
  audio.init();
  const advisory = gameMode === 'commercial' ? world.getCommercialTrafficAdvisory('OCULUS INTL', physics.position) : null;
  const res = atc.requestRadioAction(physics, advisory);
  if (res.needFlightPlan) {
    openFlightPlanPanel();
  }
  if (res.msg) showBanner(res.msg, 2400);
  updateATCUI();
}

function handleEmergencyScramble() {
  if (!started || physics.crashed || gameMode !== 'military' || !physics.onGround) return;
  audio.init();

  const onRwy = world.isOnRunway(physics.position.x, physics.position.z, 2);
  physics.flapsDown = true;
  atc.requestEmergencyScramble();
  audio.playMissileWarning();

  if (onRwy) {
    showBanner('🚨 PRIORITY SCRAMBLE — ATC CLEARED! HOLD W FOR IMMEDIATE TAKEOFF', 3200);
  } else {
    showBanner('🚨 PRIORITY SCRAMBLE — ATC CLEARED! EXPEDITE TAXI TO RUNWAY 36', 3400);
  }

  updateFlightPlanBtnUI();
  updateGearUI();
  updateFlapsUI();
  updateFlaresUI();
  updateATCUI();
  renderHangarList();
}

btnAtcAction.addEventListener('click', handleATCButton);
btnAtcTow.addEventListener('click', handleTowRequest);
btnGseRefuel?.addEventListener('click', handleRefuelRequest);
btnGroundOps?.addEventListener('click', handleGroundOpsAction);
btnAtcEmergency.addEventListener('click', handleEmergencyScramble);

function updateFlapsUI() {
  btnFlaps.innerHTML = physics.flapsDown ? '<span>✈</span> Flaps DN' : '<span>✈</span> Flaps UP';
  btnFlaps.classList.toggle('active', physics.flapsDown);
  updateATCUI();
}

function selectGameMode(mode) {
  gameMode = mode;
  physics.gameMode = mode;

  modeCards.forEach((c) => {
    c.classList.toggle('active', c.dataset.mode === mode);
  });

  // Switch to the dedicated 3D map for this mode!
  world.setMapForMode(mode);

  const modeFleet = getAircraftForMode(mode);
  if (modeFleet.length > 0) {
    activeAircraftId = modeFleet[0].id;
    const spec = getAircraftSpec(activeAircraftId);
    world.setAircraftModel(spec.id);
    physics.applyAircraftSpec(spec);
    audio.setAircraftProfile(spec.id);
    btnHangar.innerHTML = `<span>🛩</span> ${spec.name}`;
  }

  const titles = {
    military: 'MILITARY AIRCRAFT HANGAR',
    commercial: 'COMMERCIAL AIRLINER FLEET',
    trick: 'AEROBATIC STUNT HANGAR'
  };
  hangarTitle.textContent = titles[mode] || 'AIRCRAFT HANGAR';
  renderHangarList();
}

modeCards.forEach((card) => {
  card.addEventListener('click', () => {
    selectGameMode(card.dataset.mode);
  });
});

function getActiveMilitaryClass() {
  return getAircraftSpec(activeAircraftId).militaryClass || 'fighter';
}

function updateFlaresUI() {
  const isMilitary = gameMode === 'military';
  const mClass = getActiveMilitaryClass();
  btnFlares.classList.toggle('hidden', !isMilitary);
  btnFireAgm.classList.toggle('hidden', !isMilitary);
  btnCannon.classList.toggle('hidden', !isMilitary || mClass !== 'fighter');
  if (hintFlares) hintFlares.classList.toggle('hidden', !isMilitary);
  if (hintAgm) hintAgm.classList.toggle('hidden', !isMilitary);
  eyeTracker.enableHandPinch = isMilitary;

  if (isMilitary) {
    const safeOnGround = physics.onGround;
    btnFlares.disabled = safeOnGround;
    btnFireAgm.disabled = safeOnGround;
    btnCannon.disabled = safeOnGround;
    btnFlares.title = safeOnGround
      ? 'Weapons Safe on Ground (Take off to arm)'
      : 'Deploy Countermeasure Flares (Thumb+Index or X)';

    btnFlares.innerHTML = safeOnGround ? `<span>🔒</span> Flares ${flaresRemaining}` : `<span>🔥</span> Flares ${flaresRemaining}`;
    if (mClass === 'bomber') {
      btnFireAgm.innerHTML = safeOnGround ? `<span>🔒</span> Bombs ${bombsRemaining}` : `<span>💣</span> Bombs ${bombsRemaining}`;
      if (hintAgm) hintAgm.innerHTML = '<b>Thumb+Mid / E</b> Drop Bomb';
    } else if (mClass === 'cargo') {
      btnFireAgm.innerHTML = safeOnGround ? `<span>🔒</span> Pallets ${palletsRemaining}` : `<span>📦</span> Pallets ${palletsRemaining}`;
      if (hintAgm) hintAgm.innerHTML = '<b>Thumb+Mid / E</b> Drop Pallet';
    } else {
      btnFireAgm.innerHTML = safeOnGround ? `<span>🔒</span> AGM ${agmsRemaining}` : `<span>🚀</span> AGM ${agmsRemaining}`;
      if (hintAgm) hintAgm.innerHTML = '<b>Thumb+Mid / E</b> AGM · <b>Q</b> Gun';
    }
  }
}

function fireCannonAction() {
  if (!started || physics.crashed || gameMode !== 'military') return;
  if (getActiveMilitaryClass() !== 'fighter') return;
  if (physics.onGround) {
    showBanner('🔒 NON-COMBAT MODE ON GROUND — TAKE OFF TO ARM WEAPONS', 1800);
    audio.playBeep(300);
    return;
  }
  world.fireCannonBurst(physics);
  audio.playCannonBurst(activeAircraftId === 'a10');
}

function fireAgmAction(viaPinch = false) {
  if (!started || physics.crashed || gameMode !== 'military') return;
  if (physics.onGround) {
    showBanner('🔒 NON-COMBAT MODE ON GROUND — TAKE OFF TO ARM PAYLOAD', 1800);
    audio.playBeep(300);
    return;
  }
  const mClass = getActiveMilitaryClass();

  if (mClass === 'bomber') {
    if (bombsRemaining <= 0) {
      showBanner('BOMB BAY EMPTY — LAND ON RUNWAY 36 TO REARM!', 2000);
      audio.playBeep(320);
      return;
    }
    bombsRemaining--;
    updateFlaresUI();
    world.dropBomb(physics);
    audio.playBombRelease();
    showBanner(viaPinch ? '💣 PINCH! BOMB AWAY!' : '💣 AIR-TO-SURFACE BOMB RELEASED!', 1600);
    return;
  }

  if (mClass === 'cargo') {
    if (palletsRemaining <= 0) {
      showBanner('CARGO HOLD EMPTY — LAND ON RUNWAY 36 TO RELOAD!', 2000);
      audio.playBeep(320);
      return;
    }
    palletsRemaining--;
    updateFlaresUI();
    world.dropSupplyPallet(physics);
    audio.playGearToggle();
    showBanner(viaPinch ? '📦 PINCH! SUPPLY PALLET DROPPED!' : '📦 PARACHUTE SUPPLY PALLET DEPLOYED!', 1800);
    return;
  }

  // Fighter class: Homing AGM Missile
  if (agmsRemaining <= 0) {
    showBanner('OUT OF MISSILES — LAND ON RUNWAY 36 TO REARM!', 2000);
    audio.playBeep(320);
    return;
  }
  const locked = world.firePlayerMissile(physics);
  if (!locked) {
    showBanner('NO TARGET LOCK — POINT NOSE AT A STRONGHOLD!', 1800);
    audio.playBeep(380);
    return;
  }
  agmsRemaining = Math.max(0, agmsRemaining - 1);
  updateFlaresUI();
  audio.playMissileLaunch();
  showBanner(viaPinch ? `🚀 FOX-2! MISSILE AWAY AT ${locked.id}` : `🚀 AGM FIRED AT ${locked.id}!`, 1800);
}

function deployFlaresAction(viaPinch = false) {
  if (!started || physics.crashed || gameMode !== 'military') return;
  if (physics.onGround) {
    showBanner('🔒 NON-COMBAT MODE ON GROUND — TAKE OFF TO DEPLOY FLARES', 1800);
    audio.playBeep(300);
    return;
  }
  if (flaresRemaining <= 0) {
    showBanner('OUT OF FLARES — LAND ON RUNWAY 36 TO RESUPPLY!', 2000);
    audio.playBeep(320);
    return;
  }
  flaresRemaining = Math.max(0, flaresRemaining - 1);
  updateFlaresUI();
  world.deployFlareSalvo(physics);
  const diverted = world.divertMissilesToFlares();
  audio.playFlareSalvo();
  if (diverted > 0) {
    showBanner(viaPinch ? '🤏 PINCH! MISSILE DIVERTED TO FLARES!' : '🔥 MISSILE DIVERTED TO FLARES!', 1800);
  } else {
    showBanner(viaPinch ? '🤏 PINCH! COUNTERMEASURE FLARES DEPLOYED' : '🔥 COUNTERMEASURE FLARES DEPLOYED', 1400);
  }
}

eyeTracker.onFingerPinch = () => {
  if (gameMode === 'military') {
    deployFlaresAction(true);
  }
};

eyeTracker.onMiddlePinch = () => {
  if (gameMode === 'military') {
    fireAgmAction(true);
  }
};

function toggleGearAction() {
  if (physics.onGround) {
    showBanner('CANNOT RETRACT GEAR ON RUNWAY', 1600);
    return;
  }
  physics.toggleGear();
  updateGearUI();
  audio.playGearToggle();
  showBanner(physics.gearDown ? 'LANDING GEAR DEPLOYED' : 'LANDING GEAR RETRACTED', 1600);
}

function toggleFlapsAction() {
  physics.toggleFlaps();
  updateFlapsUI();
  audio.playGearToggle();
  showBanner(physics.flapsDown ? 'LANDING FLAPS DEPLOYED (SLOW APPROACH)' : 'FLAPS RETRACTED', 1800);
}

function returnToHomeScreen(crashReason) {
  started = false;
  world.cancelCommercialGroundOps();
  world.clearExplosion();
  physics.resetInAir();
  world.resetTrails();

  // Reset session stats
  score = 0;
  ringsCleared = 0;
  streak = 1;
  hudScore.textContent = '0';
  hudRings.textContent = '0';
  hudStreak.textContent = 'x1';

  // Hide flight UI & show home launch modal
  topBar.classList.add('hidden');
  cockpitDash.classList.add('hidden');
  flightPlanPanel.classList.add('hidden');
  controlsPanel.classList.add('hidden');
  settingsPanel.classList.add('hidden');
  hangarPanel.classList.add('hidden');
  calibrationOverlay.classList.add('hidden');
  eventBanner.classList.add('hidden');
  hudCanvas.getContext('2d').clearRect(0, 0, hudCanvas.width, hudCanvas.height);

  btnStartEye.disabled = false;
  startModal.classList.remove('hidden');
  if (crashReason) {
    showLaunchStatus(`💥 AIRCRAFT DESTROYED (${crashReason}) — Select a mode to launch again.`, true);
  }
}

function revealFlightUI() {
  clearTimeout(crashResetTimeout);
  world.clearExplosion();
  startModal.classList.add('hidden');
  topBar.classList.remove('hidden');
  cockpitDash.classList.remove('hidden');
  started = true;
  flaresRemaining = 30;
  agmsRemaining = 12;
  bombsRemaining = 16;
  palletsRemaining = 12;
  physics.resetToRunway(world.runway);

  // Spawn inside designated hangar/parking bay (never teleporting directly onto Runway 36!)
  const startBay = world.getBayForAircraft(activeAircraftId);
  physics.position.set(startBay.x, world.runway.elevation + physics.gearHeight, startBay.z);
  physics.yaw = Math.PI * 0.5; // Facing West out of bay toward taxiway
  physics.parkedBay = startBay.id;
  if (gameMode === 'military') {
    world.syncMilitaryParkedFleet(activeAircraftId);
  }

  world.resetTrails();
  audio.init();
  audio.setAircraftProfile(activeAircraftId);
  atc.resetForRunway(gameMode, activeAircraftId);
  updateGearUI();
  updateFlapsUI();
  updateFlaresUI();
  updateFlightPlanBtnUI();
  updateATCUI();
  renderHangarList();
  updateModeUI();
  showBanner('PARKED IN BAY — FILE FLIGHT PLAN (P) & CALL TOW TUG (U)!', 3800);
}

function runCalibration() {
  if (!eyeTracker.isRunning) {
    showBanner('ENABLE HEAD MODE TO RECENTER', 2000);
    return;
  }
  calibrationOverlay.classList.remove('hidden');
  calText.textContent = eyeTracker.mode === 'head-only'
    ? 'HOLD HEAD NEUTRAL & LOOK AT THE SCREEN...'
    : 'LOOK STRAIGHT AT THE CENTER DOT...';
  eyeTracker.startCalibration(() => {
    calibrationOverlay.classList.add('hidden');
    audio.playBeep(980);
    showBanner(eyeTracker.mode === 'head-only' ? 'HEAD CENTER CALIBRATED' : 'EYE CENTER CALIBRATED', 1800);
  });
}

async function enableEyeMode(fromModal = false) {
  try {
    if (fromModal) {
      btnStartEye.disabled = true;
      showLaunchStatus('Initializing webcam & head-tracking AI...');
    } else {
      showBanner('STARTING HEAD TRACKER...', 4000);
    }

    await eyeTracker.init((msg) => {
      if (fromModal) showLaunchStatus(msg);
    });

    controlSource = 'eye';
    if (selectTrackingMode.value === 'mouse') {
      selectTrackingMode.value = 'head-only';
      eyeTracker.mode = 'head-only';
    }

    if (fromModal) {
      revealFlightUI();
    } else {
      updateModeUI();
    }

    // Trigger quick center calibration on start
    runCalibration();
  } catch (err) {
    console.error('Eye tracker init failed:', err);
    const reason = err?.name === 'NotAllowedError'
      ? 'Webcam permission was denied. Allow camera access or use Mouse Mode.'
      : `Could not start webcam (${err?.message || 'no camera detected'}).`;

    if (fromModal) {
      btnStartEye.disabled = false;
      showLaunchStatus(reason, true);
    } else {
      showBanner('CAMERA UNAVAILABLE — USING MOUSE MODE', 3000);
    }
    controlSource = 'mouse';
    updateModeUI();
  }
}

// Blink-to-Boost callback
eyeTracker.onBlinkBoost = () => {
  if (started && controlSource === 'eye') {
    if (physics.triggerBoost(2.5)) {
      audio.playBoostIgnition();
      showBanner('AFTERBURNER IGNITED!', 1600);
    }
  }
};

// Takeoff, Landing & Parking Events
physics.onEvent = (type, detail = {}) => {
  if (type === 'takeoff') {
    atc.onTakeoff();
    updateFlaresUI();
    updateATCUI();
    renderHangarList();
    showBanner(gameMode === 'military' ? 'AIRBORNE! WEAPONS ARMED · RETRACT GEAR (G) & FLAPS (F)' : 'AIRBORNE! RETRACT GEAR (G) & FLAPS (F)', 2400);
  } else if (type === 'touchdown') {
    const atcCompliant = atc.onTouchdown(physics);
    const bonus = (detail.bonus ?? 600) + (atcCompliant ? 300 : 0);
    score += bonus;
    if (gameMode === 'military') {
      // Lock weapons on ground — do NOT auto-reload; player must taxi to Rearm Warehouse Pad!
      updateFlaresUI();
    }
    hudScore.textContent = String(score);
    audio.playTouchdown();
    updateATCUI();
    const atcTag = atcCompliant ? ' +ATC BONUS' : ' (NO CLEARANCE!)';
    showBanner(`${detail.grade} LANDING! (-${detail.sinkFpm} FPM · +${bonus} PTS${atcTag})`, 3600);
  } else if (type === 'rearm-refuel') {
    flaresRemaining = 30;
    agmsRemaining = 12;
    bombsRemaining = 16;
    palletsRemaining = 12;
    updateFlaresUI();
    audio.playRingChime(5);
    atc.transmit(`${atc.callsign}, Ground confirms 100% fuel, flares, and ordnance reloaded at Warehouse Pad.`);
    showBanner('⛽ REARMED & REFUELED! (100% FUEL · FULL FLARES & PAYLOAD)', 3600);
  } else if (type === 'bounce') {
    audio.playTouchdown();
    showBanner(`FIRM BOUNCE! (-${detail.sinkFpm} FPM) — HOLD FLARE TO SETTLE`, 2200);
  } else if (type === 'full-stop') {
    audio.playRingChime(2);
    updateATCUI();
    showBanner('STOPPED ON RUNWAY — TAXI EAST TO PARKING BAY OR TAKEOFF!', 3000);
  } else if (type === 'parked') {
    score += 500;
    hudScore.textContent = String(score);
    audio.playRingChime(5);
    atc.onParked(detail.bayId);
    updateATCUI();
    renderHangarList();
    const msg = gameMode === 'commercial'
      ? `PASSENGERS DEBOARDING AT ${detail.bayId}! +500 PTS`
      : `PARKED IN ${detail.bayId}! AIRCRAFT SWITCHING UNLOCKED · +500 PTS`;
    showBanner(msg, 3600);
  } else if (type === 'trick') {
    const bonus = detail.bonus ?? 300;
    score += bonus;
    hudScore.textContent = String(score);
    audio.playRingChime(4);
    showBanner(`🎪 ${detail.name}! +${bonus} PTS`, 2000);
  } else if (type === 'crash') {
    const reason = detail.reason || 'COLLISION';
    world.triggerExplosion(physics.position);
    audio.playExplosion(reason);
    showBanner(`💥 AIRCRAFT DESTROYED — ${reason}`, 2400);
    clearTimeout(crashResetTimeout);
    crashResetTimeout = setTimeout(() => {
      returnToHomeScreen(reason);
    }, 2200);
  }
};

// Launch Modal Buttons
btnStartEye.addEventListener('click', () => enableEyeMode(true));
btnStartMouse.addEventListener('click', () => {
  controlSource = 'mouse';
  selectTrackingMode.value = 'mouse';
  mouseInput.x = 0;
  mouseInput.y = 0;
  mouseInput.smoothX = 0;
  mouseInput.smoothY = 0;
  revealFlightUI();
  if (gameMode !== 'military') {
    showBanner('ON RUNWAY 36 — HOLD W TO TAKEOFF', 3200);
  }
});

function spawnAircraft(id, forceRunway = false) {
  // In Military mode, require parking your current aircraft in an open bay before switching to another plane!
  if (gameMode === 'military' && started && id !== activeAircraftId && !forceRunway) {
    if (!physics.parkedBay) {
      audio.playBeep(300);
      showBanner('🅿 PARK YOUR CURRENT AIRCRAFT IN AN OPEN BAY FIRST TO SWITCH!', 2800);
      return;
    }
  }

  const spec = getAircraftSpec(id);
  world.cancelCommercialGroundOps();
  const switchingFromBay = gameMode === 'military' && started && id !== activeAircraftId && physics.parkedBay;
  activeAircraftId = spec.id;
  world.setAircraftModel(spec.id);
  physics.applyAircraftSpec(spec);

  if (gameMode === 'military') {
    world.syncMilitaryParkedFleet(spec.id);
  }

  if (forceRunway) {
    physics.resetToRunway(world.runway);
    world.resetTrails();
    updateGearUI();
    updateFlapsUI();
  } else if (switchingFromBay) {
    // Hop directly into the newly selected military aircraft at its designated parking bay!
    const targetBay = world.getBayForAircraft(spec.id);
    physics.resetToRunway(world.runway);
    physics.position.set(targetBay.x, world.runway.elevation + physics.gearHeight, targetBay.z);
    physics.yaw = Math.PI * 0.5; // Facing West toward the taxiway!
    physics.parkedBay = targetBay.id;
    world.resetTrails();
    updateGearUI();
    updateFlapsUI();
  } else if (physics.onGround) {
    if (gameMode === 'commercial' && physics.position.x > 65 && physics.speed < 4) {
      // Automatically park Cargo 747-400F in CARGO 1 (left of main terminal) and passenger jets at GATE A1!
      const targetBay = world.getBayForAircraft(spec.id);
      if (targetBay) {
        physics.position.set(targetBay.x, world.runway.elevation + physics.gearHeight, targetBay.z);
        physics.yaw = Math.PI * 0.5;
        physics.parkedBay = targetBay.id;
      }
    } else {
      physics.position.y = world.runway.elevation + physics.gearHeight;
    }
  }

  btnHangar.innerHTML = `<span>🛩</span> ${spec.name}`;
  audio.setAircraftProfile(spec.id);
  atc.setCallsignForMode(gameMode, spec.id);
  updateFlaresUI();
  syncGroundOpsButtonUI();
  renderHangarList();
  audio.playBeep(740);
  showBanner(
    switchingFromBay
      ? `BOARDED ${spec.name.toUpperCase()} AT ${world.getBayForAircraft(spec.id).id} — TAXI TO RUNWAY 36!`
      : `SPAWNED: ${spec.name.toUpperCase()} (${spec.role})`,
    2600
  );
}

function renderHangarList() {
  hangarList.innerHTML = '';
  const fleet = getAircraftForMode(gameMode);
  const lockedByParking = gameMode === 'military' && started && !physics.parkedBay;

  const subEl = hangarPanel.querySelector('.hangar-sub');
  if (subEl) {
    if (gameMode === 'military') {
      subEl.innerHTML = lockedByParking
        ? '🔒 <b>Park in an open bay</b> on the East Apron to switch military aircraft.'
        : '✅ <b>Parked!</b> Click any aircraft below (or press <b>1–5</b>) to board it in its bay.';
    } else {
      subEl.innerHTML = 'Click any aircraft (or press <b>1–3</b>) to spawn immediately.';
    }
  }

  fleet.forEach((ac, idx) => {
    const isCurrent = ac.id === activeAircraftId;
    const bayLabel = gameMode === 'military' ? ` · ${world.getBayForAircraft(ac.id).id}` : '';
    const card = document.createElement('div');
    card.className = `aircraft-card${isCurrent ? ' active' : ''}`;
    if (lockedByParking && !isCurrent) {
      card.style.opacity = '0.52';
    }
    card.innerHTML = `
      <div class="ac-top">
        <span class="ac-name">${idx + 1}. ${ac.name}${bayLabel}</span>
        <span class="ac-role">${ac.role}</span>
      </div>
      <div class="ac-desc">${ac.desc}</div>
      <div class="ac-stats">
        <div class="ac-stat">SPEED<div class="ac-bar-bg"><div class="ac-bar-fill" style="width:${ac.stats.speed}%"></div></div></div>
        <div class="ac-stat">AGILITY<div class="ac-bar-bg"><div class="ac-bar-fill" style="width:${ac.stats.agility}%"></div></div></div>
        <div class="ac-stat">STOL<div class="ac-bar-bg"><div class="ac-bar-fill" style="width:${ac.stats.landing}%"></div></div></div>
      </div>
    `;
    card.addEventListener('click', () => {
      spawnAircraft(ac.id, false);
    });
    hangarList.appendChild(card);
  });
}

// Toolbar Actions
btnHome.addEventListener('click', () => {
  returnToHomeScreen(null);
  launchStatus.classList.add('hidden');
});
btnHangar.addEventListener('click', () => {
  hangarPanel.classList.toggle('hidden');
});
btnCloseHangar.addEventListener('click', () => {
  hangarPanel.classList.add('hidden');
});
btnFlares.addEventListener('click', () => deployFlaresAction(false));
btnFireAgm.addEventListener('click', () => fireAgmAction(false));
btnCannon.addEventListener('click', fireCannonAction);
btnGear.addEventListener('click', toggleGearAction);
btnFlaps.addEventListener('click', toggleFlapsAction);
btnCalibrate.addEventListener('click', runCalibration);

btnTime.addEventListener('click', () => {
  const phase = world.cycleTimePreset();
  showBanner(`TIME OF DAY: ${phase} (${world.getTimeLabel()})`, 1600);
});

function cycleCameraMode() {
  const mode = world.toggleCameraMode(physics);
  btnCamera.innerHTML = mode === 'chase'
    ? '<span>🎥</span> Chase'
    : (mode === 'cockpit' ? '<span>🛩</span> Cockpit' : '<span>🌐</span> Free Cam');
  btnCamera.classList.toggle('active', mode === 'freecam');
  if (mode === 'freecam') {
    showBanner('🌐 FREE CAM: Left-Drag Orbit · Right-Drag Pan · Scroll Zoom (V to exit)', 3600);
  }
}

btnCamera.addEventListener('click', cycleCameraMode);

btnMode.addEventListener('click', () => {
  if (controlSource === 'eye') {
    controlSource = 'mouse';
    eyeTracker.stop();
    selectTrackingMode.value = 'mouse';
    updateModeUI();
    showBanner('SWITCHED TO MOUSE / KEYBOARD', 1800);
  } else {
    enableEyeMode(false);
  }
});

btnFlightPlan.addEventListener('click', () => {
  if (flightPlanPanel.classList.contains('hidden')) {
    openFlightPlanPanel();
  } else {
    flightPlanPanel.classList.add('hidden');
  }
});
btnCloseFlightPlan.addEventListener('click', () => {
  flightPlanPanel.classList.add('hidden');
});
if (fpMapCanvas) {
  fpMapCanvas.addEventListener('click', (e) => {
    const rect = fpMapCanvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * fpMapCanvas.width;
    const my = ((e.clientY - rect.top) / rect.height) * fpMapCanvas.height;
    let best = null;
    let bestD = 24;
    for (const pt of fpMapPoints) {
      const d = Math.hypot(pt.cx - mx, pt.cy - my);
      if (d < bestD) {
        bestD = d;
        best = pt.target;
      }
    }
    if (best) {
      audio.init();
      audio.playBeep(760);
      selectFlightPlanTarget(best.id);
    }
  });
}

if (fpTargetSelect) {
  fpTargetSelect.addEventListener('change', (e) => {
    selectFlightPlanTarget(e.target.value);
  });
}

btnSubmitFp.addEventListener('click', () => {
  audio.init();
  let chosenTarget = null;
  if (gameMode === 'military') {
    const targets = getMilitaryMapTargets();
    if (targets.length > 0) {
      chosenTarget = targets.find((t) => t.id === fpSelectedTargetId) || null;
      if (!chosenTarget) {
        if (fpTargetError) fpTargetError.classList.remove('hidden');
        if (fpMapWrap) fpMapWrap.classList.add('error');
        audio.playBeep(300);
        showBanner('SELECT A PRIMARY TARGET ON THE MAP BEFORE FILING!', 2200);
        return;
      }
    }
  }

  const plan = {
    callsign: (fpCallsign.value || atc.callsign).trim().toUpperCase(),
    depRunway: fpDepRwy.value,
    dest: fpDest.value,
    mission: fpMission.value,
    altitude: fpAlt.value,
    cargoLoad: gameMode === 'commercial' && fpCargoLoad ? parseInt(fpCargoLoad.value, 10) : 2,
    target: chosenTarget ? { id: chosenTarget.id, type: chosenTarget.type, x: chosenTarget.x, z: chosenTarget.z } : null
  };
  atc.fileFlightPlan(plan);
  flightPlanPanel.classList.add('hidden');
  updateFlightPlanBtnUI();
  updateATCUI();
  const tgtMsg = plan.target ? ` · TGT: ${plan.target.id}` : '';
  showBanner(`📋 FLIGHT PLAN FILED: ${plan.depRunway} → ${plan.dest}${tgtMsg}`, 3200);
});

btnControls.addEventListener('click', () => {
  controlsPanel.classList.toggle('hidden');
  settingsPanel.classList.add('hidden');
});
btnCloseControls.addEventListener('click', () => {
  controlsPanel.classList.add('hidden');
});

ctrlTabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.ctrlTab;
    ctrlTabBtns.forEach((b) => b.classList.toggle('active', b === btn));
    ctrlTabHead.classList.toggle('hidden', tab !== 'head');
    ctrlTabKeyboard.classList.toggle('hidden', tab !== 'keyboard');
  });
});

btnSettings.addEventListener('click', () => {
  settingsPanel.classList.toggle('hidden');
  controlsPanel.classList.add('hidden');
});
btnCloseSettings.addEventListener('click', () => {
  settingsPanel.classList.add('hidden');
});

btnMute.addEventListener('click', () => {
  audio.init();
  const muted = audio.toggleMute();
  btnMute.innerHTML = muted ? '<span>🔇</span>' : '<span>🔊</span>';
});

// Settings Controls
selectTrackingMode.addEventListener('change', (e) => {
  const val = e.target.value;
  if (val === 'mouse') {
    controlSource = 'mouse';
    eyeTracker.stop();
    updateModeUI();
  } else {
    eyeTracker.mode = val;
    if (!eyeTracker.isRunning) {
      enableEyeMode(false);
    } else {
      controlSource = 'eye';
      updateModeUI();
    }
  }
});

sliderSensX.addEventListener('input', (e) => {
  eyeTracker.sensitivityX = parseFloat(e.target.value);
  valSensX.textContent = `${eyeTracker.sensitivityX.toFixed(1)}x`;
});

sliderSensY.addEventListener('input', (e) => {
  eyeTracker.sensitivityY = parseFloat(e.target.value);
  valSensY.textContent = `${eyeTracker.sensitivityY.toFixed(1)}x`;
});

sliderDeadzone.addEventListener('input', (e) => {
  eyeTracker.deadzone = parseFloat(e.target.value);
  valDeadzone.textContent = eyeTracker.deadzone.toFixed(2);
});

sliderSmoothing.addEventListener('input', (e) => {
  eyeTracker.smoothing = parseFloat(e.target.value);
  valSmoothing.textContent = eyeTracker.smoothing.toFixed(2);
});

chkInvertPitch.addEventListener('change', (e) => {
  physics.invertPitch = e.target.checked;
});

chkBlinkBoost.addEventListener('change', (e) => {
  eyeTracker.blinkBoostEnabled = e.target.checked;
});

chkAutoLevel.addEventListener('change', (e) => {
  physics.autoLevel = e.target.checked;
});

// Mouse & Keyboard Listeners (includes Mouse-Controlled Free Cam: Left-drag Orbit, Right-drag Pan, Scroll Zoom!)
let freeCamDrag = null; // null | 'orbit' | 'pan'
let freeCamLastX = 0;
let freeCamLastY = 0;

simCanvas.addEventListener('mousedown', (e) => {
  if (!started || world.cameraMode !== 'freecam') return;
  freeCamDrag = (e.button === 2 || e.button === 1 || e.shiftKey) ? 'pan' : 'orbit';
  freeCamLastX = e.clientX;
  freeCamLastY = e.clientY;
});

simCanvas.addEventListener('contextmenu', (e) => {
  if (started && world.cameraMode === 'freecam') e.preventDefault();
});

simCanvas.addEventListener('wheel', (e) => {
  if (!started || world.cameraMode !== 'freecam') return;
  e.preventDefault();
  world.zoomFreeCam(e.deltaY);
}, { passive: false });

window.addEventListener('mouseup', () => {
  freeCamDrag = null;
});

window.addEventListener('mousemove', (e) => {
  if (started && world.cameraMode === 'freecam') {
    if (freeCamDrag) {
      const dx = e.clientX - freeCamLastX;
      const dy = e.clientY - freeCamLastY;
      freeCamLastX = e.clientX;
      freeCamLastY = e.clientY;
      if (freeCamDrag === 'pan') world.panFreeCam(dx, dy);
      else world.orbitFreeCam(dx, dy);
    }
    return;
  }
  mouseInput.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouseInput.y = -((e.clientY / window.innerHeight) * 2 - 1);
});

window.addEventListener('keydown', (e) => {
  // Ignore flight hotkeys while typing callsign into Flight Plan input!
  if (document.activeElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
    return;
  }
  const code = e.code;
  keys.add(code);

  if (!started) return;

  if (code === 'KeyC') {
    runCalibration();
  } else if (code === 'KeyH') {
    hangarPanel.classList.toggle('hidden');
  } else if (code.startsWith('Digit')) {
    const idx = parseInt(code.replace('Digit', ''), 10) - 1;
    const fleet = getAircraftForMode(gameMode);
    if (idx >= 0 && idx < fleet.length) {
      spawnAircraft(fleet[idx].id);
    }
  } else if (code === 'KeyG') {
    toggleGearAction();
    updateATCUI();
  } else if (code === 'KeyF') {
    toggleFlapsAction();
  } else if (code === 'KeyT') {
    handleATCButton();
  } else if (code === 'KeyU') {
    handleTowRequest();
  } else if (code === 'KeyJ') {
    handleRefuelRequest();
  } else if (code === 'KeyL') {
    handleGroundOpsAction();
  } else if (code === 'KeyN') {
    const phase = world.cycleTimePreset();
    showBanner(`TIME OF DAY: ${phase} (${world.getTimeLabel()})`, 1600);
  } else if (code === 'KeyK') {
    controlsPanel.classList.toggle('hidden');
    settingsPanel.classList.add('hidden');
  } else if (code === 'KeyP') {
    if (flightPlanPanel.classList.contains('hidden')) openFlightPlanPanel();
    else flightPlanPanel.classList.add('hidden');
  } else if (code === 'KeyX') {
    deployFlaresAction(false);
  } else if (code === 'KeyE') {
    fireAgmAction(false);
  } else if (code === 'KeyQ') {
    fireCannonAction();
  } else if (code === 'KeyV') {
    cycleCameraMode();
  } else if (code === 'KeyM') {
    const muted = audio.toggleMute();
    btnMute.innerHTML = muted ? '<span>🔇</span>' : '<span>🔊</span>';
  } else if (code === 'Space') {
    e.preventDefault();
    if (physics.triggerBoost(2.2)) {
      audio.playBoostIgnition();
    }
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('resize', () => {
  world.resize();
  hud.resize();
});

// Main Animation Loop
let lastTime = performance.now();
physics.applyAircraftSpec(getAircraftSpec(activeAircraftId));
renderHangarList();
physics.resetInAir();

function animate(now) {
  requestAnimationFrame(animate);

  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  const timeSec = now * 0.001;

  // Throttle keys (enforce ATC flight-plan + flaps + takeoff clearance hold on Runway 36 in ALL modes!)
  if (started && !physics.crashed) {
    const holdingOnRunway = physics.onGround && world.isOnRunway(physics.position.x, physics.position.z, 2) && atc.phase === 'HOLDING';
    if (holdingOnRunway && (physics.throttle > 0.18 || physics.isBoosting)) {
      physics.throttle = Math.min(physics.throttle, 0.16);
      physics.isBoosting = false;
      atc.warnNotClearedForTakeoff(now);
      showBanner(
        !atc.flightPlan
          ? 'HOLD POSITION! FILE FLIGHT PLAN (P) BEFORE TAKEOFF CLEARANCE'
          : 'HOLD POSITION! SET FLAPS (F) & PRESS T FOR TAKEOFF CLEARANCE',
        2000
      );
    }
    if (keys.has('KeyW')) {
      if (holdingOnRunway && physics.throttle >= 0.16) {
        atc.warnNotClearedForTakeoff(now);
        showBanner(
          !atc.flightPlan
            ? 'HOLD POSITION! FILE FLIGHT PLAN (P) BEFORE TAKEOFF CLEARANCE'
            : 'HOLD POSITION! SET FLAPS (F) & PRESS T FOR TAKEOFF CLEARANCE',
          2000
        );
      } else {
        physics.adjustThrottle(dt * 0.55);
      }
    }
    if (keys.has('KeyS')) physics.adjustThrottle(-dt * 0.55);
  }

  // Compute steering inputs
  let steerX = 0;
  let steerY = 0;
  let gazeHUDState = {
    smoothX: 0,
    smoothY: 0,
    deadzone: eyeTracker.deadzone,
    isBlinking: false
  };

  if (controlSource === 'eye' && eyeTracker.isRunning) {
    eyeTracker.update(now);
    steerX = eyeTracker.steerX;
    steerY = eyeTracker.steerY;

    // Keyboard arrow nudge override if pressed
    if (keys.has('ArrowLeft') || keys.has('KeyA')) steerX = -0.85;
    if (keys.has('ArrowRight') || keys.has('KeyD')) steerX = 0.85;
    if (keys.has('ArrowUp')) steerY = 0.75;
    if (keys.has('ArrowDown')) steerY = -0.75;

    gazeHUDState.smoothX = eyeTracker.smoothX;
    gazeHUDState.smoothY = eyeTracker.smoothY;
    gazeHUDState.isBlinking = eyeTracker.isBlinking;

    // Update PiP telemetry
    pipFps.textContent = `${eyeTracker.fps} FPS`;
    gazeReadout.textContent = `X: ${eyeTracker.smoothX.toFixed(2)}  Y: ${eyeTracker.smoothY.toFixed(2)}`;
    blinkIndicator.classList.toggle('active', eyeTracker.isBlinking);
    trackingDot.classList.toggle('active', eyeTracker.faceDetected);
    pipStatusText.textContent = eyeTracker.faceDetected
      ? (eyeTracker.mode === 'head-only' ? 'HEAD LOCKED' : 'IRIS LOCKED')
      : 'SEARCHING FACE...';
  } else {
    // Smooth mouse steering + arrow/AD override
    mouseInput.smoothX += (mouseInput.x - mouseInput.smoothX) * 0.16;
    mouseInput.smoothY += (mouseInput.y - mouseInput.smoothY) * 0.16;

    const dz = eyeTracker.deadzone;
    const applyDz = (v) => (Math.abs(v) <= dz ? 0 : Math.sign(v) * ((Math.abs(v) - dz) / (1 - dz)));

    const inFreeCam = world.cameraMode === 'freecam';
    steerX = (started && !inFreeCam) ? applyDz(mouseInput.smoothX) : 0;
    steerY = (started && !inFreeCam) ? applyDz(mouseInput.smoothY) : 0;

    if (started) {
      if (keys.has('ArrowLeft') || keys.has('KeyA')) steerX = -0.85;
      if (keys.has('ArrowRight') || keys.has('KeyD')) steerX = 0.85;
      if (keys.has('ArrowUp')) steerY = 0.75;
      if (keys.has('ArrowDown')) steerY = -0.75;
    }

    gazeHUDState.smoothX = started ? mouseInput.smoothX : 0;
    gazeHUDState.smoothY = started ? mouseInput.smoothY : 0;
    gazeReadout.textContent = `X: ${gazeHUDState.smoothX.toFixed(2)}  Y: ${gazeHUDState.smoothY.toFixed(2)}`;
  }

  // Update flight physics (auto-cruise gently on title screen)
  if (started) {
    physics.update(
      dt,
      steerX,
      steerY,
      keys.has('Space'),
      keys.has('KeyB'),
      world
    );

    // Check sky ring pass
    if (!physics.onGround && world.checkRingCollision(physics.position)) {
      ringsCleared++;
      score += 100 * streak;
      streak = Math.min(streak + 1, 10);
      physics.boostEnergy = Math.min(1, physics.boostEnergy + 0.35);

      hudScore.textContent = String(score);
      hudRings.textContent = String(ringsCleared);
      hudStreak.textContent = `x${streak}`;

      audio.playRingChime(streak);
      showBanner(`RING CLEARED! +${100 * (streak - 1 || 1)} PTS`, 1600);
    }
  } else {
    // Gentle scenic orbit while briefing modal is open
    physics.update(dt, 0.14, 0, false, false, world);
  }

  // Update 3D world & render (with SAM missile lock / decoy / impact callbacks)
  world.update(dt, physics, timeSec, started, (mEvent, info) => {
    if (mEvent === 'launch') {
      audio.playMissileWarning();
      showBanner(`⚠ SAM LAUNCHED FROM ${info.source} — DEPLOY FLARES!`, 2400);
    } else if (mEvent === 'decoyed') {
      score += 250;
      hudScore.textContent = String(score);
      audio.playAirBurst();
      showBanner('💥 MISSILE DESTROYED BY FLARES! +250 PTS', 2200);
    } else if (mEvent === 'stronghold-destroyed') {
      const clearBonus = info.remaining === 0 ? 2000 : 0;
      score += 750 + clearBonus;
      hudScore.textContent = String(score);
      audio.playExplosion('TERRAIN');
      const msg = info.remaining === 0
        ? `🏆 FIGHTER MISSION COMPLETE! ALL STRONGHOLDS DESTROYED! +${750 + clearBonus} PTS`
        : `💥 ${info.id} DESTROYED! +750 PTS (${info.remaining} LEFT)`;
      showBanner(msg, 3200);
    } else if (mEvent === 'depot-destroyed') {
      const clearBonus = info.remaining === 0 ? 2000 : 0;
      score += 900 + clearBonus;
      hudScore.textContent = String(score);
      audio.playExplosion('TERRAIN');
      const msg = info.remaining === 0
        ? `🏆 BOMBER MISSION COMPLETE! ALL DEPOTS DESTROYED! +${900 + clearBonus} PTS`
        : `💣 ${info.id} OBLITERATED! +900 PTS (${info.remaining} LEFT)`;
      showBanner(msg, 3200);
    } else if (mEvent === 'bomb-impact') {
      audio.playAirBurst();
    } else if (mEvent === 'troops-supplied') {
      const clearBonus = info.remaining === 0 ? 2000 : 0;
      score += 800 + clearBonus;
      hudScore.textContent = String(score);
      audio.playRingChime(5);
      const msg = info.remaining === 0
        ? `🏆 CARGO MISSION COMPLETE! ALL TROOPS RESUPPLIED! +${800 + clearBonus} PTS`
        : `📦 ${info.id} RESUPPLIED! +800 PTS (${info.remaining} LEFT)`;
      showBanner(msg, 3200);
    } else if (mEvent === 'hit' && !physics.crashed) {
      physics.crashed = true;
      physics.speed = 0;
      physics.onEvent?.('crash', { reason: `SAM HIT (${info.source})` });
    }
  });
  world.render();

  // Periodic RWR warning chirp while an undiverted missile is locked onto player
  if (started && !physics.crashed && world.getActiveMissiles().some((m) => !m.divertedFlare)) {
    if (!window._lastRwrTime || now - window._lastRwrTime > 650) {
      window._lastRwrTime = now;
      audio.playMissileWarning();
    }
  }

  // Update HUD & audio when flying
  if (started && !physics.crashed) {
    const mClass = getActiveMilitaryClass();
    const strongposts = world.getStrongpostMarkers();
    const bombTargets = world.getBombTargetMarkers();
    const dropZones = world.getDropZoneMarkers();
    let assignedTarget = null;
    if (gameMode === 'military' && atc.flightPlan?.target?.id) {
      const tid = atc.flightPlan.target.id;
      const found = strongposts.find((s) => s.id === tid)
        || bombTargets.find((b) => b.id === tid)
        || dropZones.find((d) => d.id === tid);
      if (found) assignedTarget = { id: found.id, pos: found.pos };
    }
    const classOverlays = gameMode === 'military'
      ? {
          militaryClass: mClass,
          mission: world.getMissionStatus(mClass),
          bombTargets,
          bombImpact: mClass === 'bomber' ? world.getBombImpactPoint(physics) : null,
          dropZones,
          rearmPadPos: world.getRearmPadPosition(),
          assignedTarget
        }
      : null;

    hud.draw(
      physics,
      world.camera,
      world.getActiveRingPosition(),
      world.getAirportMarkers(),
      world.getNearestParkingPosition(physics.position.x, physics.position.z),
      gazeHUDState,
      controlSource === 'eye',
      world.getActiveMissiles(),
      strongposts,
      world.getRadarData(),
      classOverlays
    );

    // Update ATC phase transitions (climb-out confirmation, approach prompt & contextual Tow button)
    const distToRwy = physics.position.distanceTo(world.getRunwayCenterPosition());
    atc.update(physics, distToRwy);
    syncTowButtonUI();

    // Update Time-of-Day clock button in toolbar
    const h = world.timeOfDay;
    const tIcon = (h >= 6.5 && h < 17.5) ? '☀' : ((h >= 17.5 && h < 19.5) || (h >= 5 && h < 6.5) ? '🌅' : '🌙');
    btnTime.innerHTML = `<span>${tIcon}</span> ${world.getTimeLabel()}`;

    // Update bottom-left gauges
    const tPct = Math.round(physics.throttle * 100);
    throttleBar.style.width = `${tPct}%`;
    throttlePct.textContent = `${tPct}%`;

    const bPct = Math.round(physics.boostEnergy * 100);
    boostBar.style.width = `${bPct}%`;
    boostStatus.textContent = physics.isBoosting ? 'BURN' : (bPct >= 25 ? 'RDY' : 'CHG');

    fuelRow.classList.toggle('hidden', gameMode !== 'military');
    if (gameMode === 'military') {
      const fPct = Math.round(physics.fuel * 100);
      fuelBar.style.width = `${fPct}%`;
      fuelPct.textContent = `${fPct}%`;
      fuelBar.style.background = fPct < 20
        ? 'linear-gradient(90deg, #dc2626, #f87171)'
        : 'linear-gradient(90deg, #059669, #34d399)';
    }

    const speedNorm = physics.speed / physics.maxSpeed;
    audio.update(Math.max(0, Math.min(1.4, speedNorm)), physics.isBoosting, physics.throttle);
  } else if (started && physics.crashed) {
    audio.update(0, false, 0);
  }
}

requestAnimationFrame(animate);
