export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.muted = false;
    this.initialized = false;
    this.aircraftId = 'f22';

    // Continuous engine synthesis nodes
    this.coreOsc = null;
    this.coreOsc2 = null;
    this.coreFilter = null;
    this.coreGain = null;

    this.whineOsc = null;
    this.whineGain = null;

    this.propLfo = null;
    this.propLfoGain = null;

    this.jetFilter = null;
    this.jetGain = null;

    this.burnerFilter = null;
    this.burnerGain = null;

    this.noiseBuffer = null;
  }

  init() {
    if (this.initialized) {
      if (this.ctx?.state === 'suspended') this.ctx.resume();
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.4;
    this.masterGain.connect(this.ctx.destination);

    // Shared 2-second white noise buffer for jet exhaust, wind, flares & explosions
    const bufferSize = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // 1. Core Engine Body (dual detuned oscillators + lowpass + optional prop chop LFO)
    this.coreOsc = this.ctx.createOscillator();
    this.coreOsc.type = 'sawtooth';
    this.coreOsc.frequency.value = 82;

    this.coreOsc2 = this.ctx.createOscillator();
    this.coreOsc2.type = 'triangle';
    this.coreOsc2.frequency.value = 164;

    this.coreFilter = this.ctx.createBiquadFilter();
    this.coreFilter.type = 'lowpass';
    this.coreFilter.frequency.value = 340;
    this.coreFilter.Q.value = 1.4;

    this.coreGain = this.ctx.createGain();
    this.coreGain.gain.value = 0.14;

    // Propeller blade-pass amplitude modulation (active for C-130 Hercules)
    this.propLfo = this.ctx.createOscillator();
    this.propLfo.type = 'sine';
    this.propLfo.frequency.value = 24;
    this.propLfoGain = this.ctx.createGain();
    this.propLfoGain.gain.value = 0; // 0 for jets, >0 for turboprop
    this.propLfo.connect(this.propLfoGain);
    this.propLfoGain.connect(this.coreGain.gain);

    this.coreOsc.connect(this.coreFilter);
    this.coreOsc2.connect(this.coreFilter);
    this.coreFilter.connect(this.coreGain);
    this.coreGain.connect(this.masterGain);

    this.coreOsc.start();
    this.coreOsc2.start();
    this.propLfo.start();

    // 2. Turbine Compressor Whine / A-10 Whistle
    this.whineOsc = this.ctx.createOscillator();
    this.whineOsc.type = 'sine';
    this.whineOsc.frequency.value = 1200;
    this.whineGain = this.ctx.createGain();
    this.whineGain.gain.value = 0.03;
    this.whineOsc.connect(this.whineGain);
    this.whineGain.connect(this.masterGain);
    this.whineOsc.start();

    // 3. Jet Exhaust / Airflow Rush
    const jetNoise = this.ctx.createBufferSource();
    jetNoise.buffer = this.noiseBuffer;
    jetNoise.loop = true;

    this.jetFilter = this.ctx.createBiquadFilter();
    this.jetFilter.type = 'bandpass';
    this.jetFilter.frequency.value = 520;
    this.jetFilter.Q.value = 0.65;

    this.jetGain = this.ctx.createGain();
    this.jetGain.gain.value = 0.12;

    jetNoise.connect(this.jetFilter);
    this.jetFilter.connect(this.jetGain);
    this.jetGain.connect(this.masterGain);
    jetNoise.start();

    // 4. Deep Afterburner / Ramjet Rumble Layer
    const burnerNoise = this.ctx.createBufferSource();
    burnerNoise.buffer = this.noiseBuffer;
    burnerNoise.loop = true;

    this.burnerFilter = this.ctx.createBiquadFilter();
    this.burnerFilter.type = 'lowpass';
    this.burnerFilter.frequency.value = 210;

    this.burnerGain = this.ctx.createGain();
    this.burnerGain.gain.value = 0.0;

    burnerNoise.connect(this.burnerFilter);
    this.burnerFilter.connect(this.burnerGain);
    this.burnerGain.connect(this.masterGain);
    burnerNoise.start();

    this.initialized = true;
    this.setAircraftProfile(this.aircraftId);
  }

  setAircraftProfile(id) {
    this.aircraftId = id;
    if (!this.initialized) return;

    if (id === 'c130') {
      this.coreOsc.type = 'sawtooth';
      this.coreOsc2.type = 'square';
      this.whineOsc.type = 'triangle';
    } else if (id === 'b2') {
      this.coreOsc.type = 'sine';
      this.coreOsc2.type = 'triangle';
      this.whineOsc.type = 'sine';
    } else if (id === 'b1b') {
      this.coreOsc.type = 'sawtooth';
      this.coreOsc2.type = 'sawtooth';
      this.whineOsc.type = 'sine';
    } else {
      // f22, a10
      this.coreOsc.type = 'sawtooth';
      this.coreOsc2.type = 'triangle';
      this.whineOsc.type = 'sine';
    }
  }

  update(speedNorm, isBoosting, throttle = 0.5) {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const s = Math.max(0, Math.min(1.4, speedNorm));
    const t = Math.max(0, Math.min(1, throttle));
    const id = this.aircraftId;

    if (id === 'c130' || id === 'extra330') {
      // Turboprop / aerobatic piston-prop chop
      const isStunt = id === 'extra330';
      const baseFreq = (isStunt ? 68 : 46) + t * (isStunt ? 62 : 44) + s * 18;
      this.coreOsc.frequency.setTargetAtTime(baseFreq, now, 0.07);
      this.coreOsc2.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.07);
      this.coreFilter.frequency.setTargetAtTime((isStunt ? 360 : 220) + t * 280, now, 0.07);
      this.coreGain.gain.setTargetAtTime(0.18 + t * 0.14, now, 0.07);

      this.propLfo.frequency.setTargetAtTime((isStunt ? 24 : 16) + t * 24 + (isBoosting ? 10 : 0), now, 0.07);
      this.propLfoGain.gain.setTargetAtTime(0.08 + t * 0.07, now, 0.07);

      this.whineOsc.frequency.setTargetAtTime(420 + t * 280, now, 0.08);
      this.whineGain.gain.setTargetAtTime(0.015, now, 0.08);

      this.jetFilter.frequency.setTargetAtTime(280 + s * 420, now, 0.08);
      this.jetGain.gain.setTargetAtTime(0.06 + s * 0.1, now, 0.08);
      this.burnerGain.gain.setTargetAtTime(isBoosting ? 0.24 : 0.02, now, 0.08);

    } else if (id === 'b747' || id === 'a320') {
      // Commercial high-bypass airliner: deep smooth cabin turbofan hum
      const baseFreq = 62 + t * 44 + s * 16;
      this.coreOsc.frequency.setTargetAtTime(baseFreq, now, 0.1);
      this.coreOsc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.1);
      this.coreFilter.frequency.setTargetAtTime(260 + t * 220, now, 0.1);
      this.coreGain.gain.setTargetAtTime(0.11 + t * 0.09, now, 0.1);
      this.propLfoGain.gain.setTargetAtTime(0, now, 0.05);

      this.whineOsc.frequency.setTargetAtTime(520 + t * 480, now, 0.1);
      this.whineGain.gain.setTargetAtTime(0.022 + t * 0.025, now, 0.1);

      this.jetFilter.frequency.setTargetAtTime(340 + s * 620, now, 0.1);
      this.jetGain.gain.setTargetAtTime(0.1 + s * 0.12, now, 0.1);
      this.burnerGain.gain.setTargetAtTime(isBoosting ? 0.24 : 0.05, now, 0.1);

    } else if (id === 'a10') {
      // A-10 Warthog: famous high-bypass TF34 resonant whistle
      const baseFreq = 66 + t * 52 + s * 22;
      this.coreOsc.frequency.setTargetAtTime(baseFreq, now, 0.08);
      this.coreOsc2.frequency.setTargetAtTime(baseFreq * 2.02, now, 0.08);
      this.coreFilter.frequency.setTargetAtTime(340 + t * 320, now, 0.08);
      this.coreGain.gain.setTargetAtTime(0.1 + t * 0.1, now, 0.08);
      this.propLfoGain.gain.setTargetAtTime(0, now, 0.05);

      // Iconic hollow whistle around 680 - 1350 Hz
      this.whineOsc.frequency.setTargetAtTime(680 + t * 520 + s * 180, now, 0.08);
      this.whineGain.gain.setTargetAtTime(0.045 + t * 0.045, now, 0.08);

      this.jetFilter.frequency.setTargetAtTime(440 + s * 780, now, 0.08);
      this.jetGain.gain.setTargetAtTime(0.09 + s * 0.14, now, 0.08);
      this.burnerGain.gain.setTargetAtTime(isBoosting ? 0.26 : 0.03, now, 0.08);

    } else if (id === 'sr71') {
      // SR-71 Blackbird: thunderous J58 ramjet low rumble + searing Mach hiss
      const baseFreq = 52 + t * 48 + s * 36 + (isBoosting ? 24 : 0);
      this.coreOsc.frequency.setTargetAtTime(baseFreq, now, 0.08);
      this.coreOsc2.frequency.setTargetAtTime(baseFreq * 1.49, now, 0.08);
      this.coreFilter.frequency.setTargetAtTime(280 + s * 420 + (isBoosting ? 320 : 0), now, 0.08);
      this.coreGain.gain.setTargetAtTime(0.16 + t * 0.12 + (isBoosting ? 0.1 : 0), now, 0.08);
      this.propLfoGain.gain.setTargetAtTime(0, now, 0.05);

      this.whineOsc.frequency.setTargetAtTime(1400 + s * 950, now, 0.08);
      this.whineGain.gain.setTargetAtTime(0.02 + s * 0.03, now, 0.08);

      this.jetFilter.frequency.setTargetAtTime(620 + s * 1350 + (isBoosting ? 700 : 0), now, 0.08);
      this.jetGain.gain.setTargetAtTime(0.12 + s * 0.18 + (isBoosting ? 0.12 : 0), now, 0.08);
      this.burnerFilter.frequency.setTargetAtTime(isBoosting ? 320 : 180, now, 0.08);
      this.burnerGain.gain.setTargetAtTime(isBoosting ? 0.42 : 0.12 + t * 0.1, now, 0.08);

    } else if (id === 'b2') {
      // B-2 Spirit: hushed, deep stealth whoosh
      const baseFreq = 58 + t * 34 + s * 18;
      this.coreOsc.frequency.setTargetAtTime(baseFreq, now, 0.1);
      this.coreOsc2.frequency.setTargetAtTime(baseFreq * 2, now, 0.1);
      this.coreFilter.frequency.setTargetAtTime(180 + t * 140, now, 0.1);
      this.coreGain.gain.setTargetAtTime(0.1 + t * 0.07, now, 0.1);
      this.propLfoGain.gain.setTargetAtTime(0, now, 0.05);

      this.whineOsc.frequency.setTargetAtTime(750 + t * 240, now, 0.1);
      this.whineGain.gain.setTargetAtTime(0.008, now, 0.1);

      this.jetFilter.frequency.setTargetAtTime(260 + s * 460, now, 0.1);
      this.jetGain.gain.setTargetAtTime(0.1 + s * 0.12, now, 0.1);
      this.burnerGain.gain.setTargetAtTime(isBoosting ? 0.22 : 0.04, now, 0.1);

    } else {
      // F-22 Raptor: crisp high-performance twin fighter turbine + fierce afterburner
      const baseFreq = 78 + t * 64 + s * 38 + (isBoosting ? 35 : 0);
      this.coreOsc.frequency.setTargetAtTime(baseFreq, now, 0.07);
      this.coreOsc2.frequency.setTargetAtTime(baseFreq * 2.01, now, 0.07);
      this.coreFilter.frequency.setTargetAtTime(360 + t * 380 + (isBoosting ? 420 : 0), now, 0.07);
      this.coreGain.gain.setTargetAtTime(0.12 + t * 0.1 + (isBoosting ? 0.09 : 0), now, 0.07);
      this.propLfoGain.gain.setTargetAtTime(0, now, 0.05);

      this.whineOsc.frequency.setTargetAtTime(1150 + t * 720 + s * 450, now, 0.07);
      this.whineGain.gain.setTargetAtTime(0.025 + t * 0.03, now, 0.07);

      this.jetFilter.frequency.setTargetAtTime(480 + s * 980 + (isBoosting ? 650 : 0), now, 0.07);
      this.jetGain.gain.setTargetAtTime(0.09 + s * 0.14 + (isBoosting ? 0.12 : 0), now, 0.07);
      this.burnerFilter.frequency.setTargetAtTime(isBoosting ? 290 : 160, now, 0.07);
      this.burnerGain.gain.setTargetAtTime(isBoosting ? 0.36 : 0.03, now, 0.07);
    }
  }

  playFlareSalvo() {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    // 4 rapid pneumatic dispenser pops + magnesium sizzle
    for (let i = 0; i < 4; i++) {
      const t = now + i * 0.09;
      const pop = this.ctx.createOscillator();
      const popGain = this.ctx.createGain();
      pop.type = 'triangle';
      pop.frequency.setValueAtTime(320, t);
      pop.frequency.exponentialRampToValueAtTime(95, t + 0.07);
      popGain.gain.setValueAtTime(0.28, t);
      popGain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      pop.connect(popGain);
      popGain.connect(this.masterGain);
      pop.start(t);
      pop.stop(t + 0.09);

      // Sizzling flare hiss
      const hiss = this.ctx.createBufferSource();
      hiss.buffer = this.noiseBuffer;
      const hFilt = this.ctx.createBiquadFilter();
      hFilt.type = 'highpass';
      hFilt.frequency.value = 2600;
      const hGain = this.ctx.createGain();
      hGain.gain.setValueAtTime(0.14, t);
      hGain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      hiss.connect(hFilt);
      hFilt.connect(hGain);
      hGain.connect(this.masterGain);
      hiss.start(t);
      hiss.stop(t + 0.26);
    }
  }

  playRingChime(streak = 1) {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const baseFreq = 523.25 * Math.pow(1.06, Math.min(streak - 1, 10));

    [1, 1.25, 1.5].forEach((mult, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq * mult, now + idx * 0.055);

      gain.gain.setValueAtTime(0.001, now + idx * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.24, now + idx * 0.055 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.32);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.35);
    });
  }

  playBoostIgnition() {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.24);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  playTouchdown() {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const chirp = this.ctx.createOscillator();
    const chirpGain = this.ctx.createGain();
    chirp.type = 'sawtooth';
    chirp.frequency.setValueAtTime(1150, now);
    chirp.frequency.exponentialRampToValueAtTime(620, now + 0.14);
    chirpGain.gain.setValueAtTime(0.16, now);
    chirpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    chirp.connect(chirpGain);
    chirpGain.connect(this.masterGain);
    chirp.start(now);
    chirp.stop(now + 0.18);

    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(95, now);
    thump.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    thumpGain.gain.setValueAtTime(0.32, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thump.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.25);
  }

  playGearToggle() {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.linearRampToValueAtTime(310, now + 0.25);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  playExplosion(reason = '') {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const isWater = reason.toUpperCase().includes('OCEAN');

    // Stage 1: Initial metallic airframe crunch (or heavy water splash)
    if (isWater) {
      const splash = this.ctx.createBufferSource();
      splash.buffer = this.noiseBuffer;
      const spFilt = this.ctx.createBiquadFilter();
      spFilt.type = 'bandpass';
      spFilt.frequency.setValueAtTime(1600, now);
      spFilt.frequency.exponentialRampToValueAtTime(320, now + 0.9);
      const spGain = this.ctx.createGain();
      spGain.gain.setValueAtTime(0.7, now);
      spGain.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
      splash.connect(spFilt);
      spFilt.connect(spGain);
      spGain.connect(this.masterGain);
      splash.start(now);
      splash.stop(now + 1.05);
    } else {
      // Metallic tearing clang (inharmonic FM-like burst)
      [185, 278, 430, 690].forEach((freq) => {
        const clang = this.ctx.createOscillator();
        const cGain = this.ctx.createGain();
        clang.type = 'sawtooth';
        clang.frequency.setValueAtTime(freq, now);
        clang.frequency.exponentialRampToValueAtTime(freq * 0.32, now + 0.28);
        cGain.gain.setValueAtTime(0.18, now);
        cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
        clang.connect(cGain);
        cGain.connect(this.masterGain);
        clang.start(now);
        clang.stop(now + 0.35);
      });
    }

    // Stage 2: Deep shockwave sub-bass boom
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, now + 0.03);
    sub.frequency.exponentialRampToValueAtTime(22, now + 1.25);
    subGain.gain.setValueAtTime(0.85, now + 0.03);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now + 0.03);
    sub.stop(now + 1.45);

    // Stage 3: Fuel fireball lowpass roar
    const roar = this.ctx.createBufferSource();
    roar.buffer = this.noiseBuffer;
    const rFilter = this.ctx.createBiquadFilter();
    rFilter.type = 'lowpass';
    rFilter.frequency.setValueAtTime(1800, now + 0.04);
    rFilter.frequency.exponentialRampToValueAtTime(110, now + 1.8);

    const rGain = this.ctx.createGain();
    rGain.gain.setValueAtTime(0.9, now + 0.04);
    rGain.gain.exponentialRampToValueAtTime(0.001, now + 1.9);

    roar.connect(rFilter);
    rFilter.connect(rGain);
    rGain.connect(this.masterGain);
    roar.start(now + 0.04);
    roar.stop(now + 1.95);

    // Stage 4: Secondary crackling debris pops
    for (let i = 0; i < 6; i++) {
      const dt = 0.22 + i * 0.16 + Math.random() * 0.08;
      const crack = this.ctx.createBufferSource();
      crack.buffer = this.noiseBuffer;
      const cFilt = this.ctx.createBiquadFilter();
      cFilt.type = 'bandpass';
      cFilt.frequency.value = 900 + Math.random() * 1400;
      const cGain = this.ctx.createGain();
      cGain.gain.setValueAtTime(0.28 * (1 - i * 0.12), now + dt);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + dt + 0.14);
      crack.connect(cFilt);
      cFilt.connect(cGain);
      cGain.connect(this.masterGain);
      crack.start(now + dt);
      crack.stop(now + dt + 0.16);
    }
  }

  playRadioSquelch(isStart = true) {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;

    // VHF mic-key static burst (crisp bandpass hiss)
    const staticSrc = this.ctx.createBufferSource();
    staticSrc.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = isStart ? 2100 : 1750;
    bp.Q.value = 1.8;

    const sGain = this.ctx.createGain();
    const dur = isStart ? 0.085 : 0.11;
    sGain.gain.setValueAtTime(0.22, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    staticSrc.connect(bp);
    bp.connect(sGain);
    sGain.connect(this.masterGain);
    staticSrc.start(now);
    staticSrc.stop(now + dur + 0.02);

    // Subtle squelch carrier tone click
    const click = this.ctx.createOscillator();
    const cGain = this.ctx.createGain();
    click.type = 'sine';
    click.frequency.setValueAtTime(isStart ? 1320 : 940, now);
    cGain.gain.setValueAtTime(0.09, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    click.connect(cGain);
    cGain.connect(this.masterGain);
    click.start(now);
    click.stop(now + 0.05);
  }

  playMissileWarning() {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    // Urgent RWR radar missile-lock double-chirp
    [0, 0.14].forEach((offset) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1480, now + offset);
      osc.frequency.setValueAtTime(1920, now + offset + 0.05);
      gain.gain.setValueAtTime(0.14, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.11);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.12);
    });
  }

  playCannonBurst(isHeavyA10 = false) {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    // Authentic rotary cannon BRRRRT rapid buzz!
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isHeavyA10 ? 68 : 96, now);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playBombRelease() {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    // Heavy bay clunk + falling whistle
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(170, now + 0.45);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  playMissileLaunch() {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    // Sharp rocket ignition whoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(1800, now);
    filt.frequency.exponentialRampToValueAtTime(420, now + 0.55);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.42, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    src.connect(filt);
    filt.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.62);

    const tone = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    tone.type = 'sawtooth';
    tone.frequency.setValueAtTime(520, now);
    tone.frequency.exponentialRampToValueAtTime(160, now + 0.3);
    tGain.gain.setValueAtTime(0.16, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    tone.connect(tGain);
    tGain.connect(this.masterGain);
    tone.start(now);
    tone.stop(now + 0.34);
  }

  playAirBurst() {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const burst = this.ctx.createBufferSource();
    burst.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(1200, now);
    filt.frequency.exponentialRampToValueAtTime(180, now + 0.65);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    burst.connect(filt);
    filt.connect(gain);
    gain.connect(this.masterGain);
    burst.start(now);
    burst.stop(now + 0.72);
  }

  playBeep(freq = 880) {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.4, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }
}
