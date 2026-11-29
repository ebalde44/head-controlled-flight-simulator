export class SnapDetector {
  constructor() {
    this.ctx = null;
    this.stream = null;
    this.hpAnalyser = null;
    this.rawAnalyser = null;
    this.hpTimeData = null;
    this.rawTimeData = null;
    this.isRunning = false;
    this.onSnap = null;

    // Adaptive ambient level & cooldown
    this.bgPeak = 0.025;
    this.lastSnapTime = 0;
    this.cooldownMs = 420;
    this.sensitivity = 1.0;
    this._rafId = null;
  }

  async start() {
    if (this.isRunning) {
      if (this.ctx?.state === 'suspended') await this.ctx.resume();
      return true;
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: false,
        autoGainControl: true
      },
      video: false
    });

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    const source = this.ctx.createMediaStreamSource(this.stream);

    // High-pass filter isolates crisp finger-snap crack (> 1100 Hz) from voice & bass rumble
    const hpFilter = this.ctx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.value = 1100;
    hpFilter.Q.value = 0.7;

    this.hpAnalyser = this.ctx.createAnalyser();
    this.hpAnalyser.fftSize = 1024; // ~21ms window at 48kHz — captures every 15ms snap!
    this.hpAnalyser.smoothingTimeConstant = 0.0;

    this.rawAnalyser = this.ctx.createAnalyser();
    this.rawAnalyser.fftSize = 1024;
    this.rawAnalyser.smoothingTimeConstant = 0.0;

    source.connect(hpFilter);
    hpFilter.connect(this.hpAnalyser);
    source.connect(this.rawAnalyser);

    this.hpTimeData = new Float32Array(this.hpAnalyser.fftSize);
    this.rawTimeData = new Float32Array(this.rawAnalyser.fftSize);

    this.isRunning = true;
    this.bgPeak = 0.025;
    this._loop();
    return true;
  }

  stop() {
    this.isRunning = false;
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.hpAnalyser = null;
    this.rawAnalyser = null;
  }

  _loop() {
    if (!this.isRunning || !this.hpAnalyser) return;
    this._rafId = requestAnimationFrame(() => this._loop());

    this.hpAnalyser.getFloatTimeDomainData(this.hpTimeData);
    this.rawAnalyser.getFloatTimeDomainData(this.rawTimeData);

    let hpPeak = 0;
    let hpSumSq = 0;
    let rawSumSq = 0;

    for (let i = 0; i < this.hpTimeData.length; i++) {
      const v = Math.abs(this.hpTimeData[i]);
      if (v > hpPeak) hpPeak = v;
      hpSumSq += v * v;
      const r = this.rawTimeData[i];
      rawSumSq += r * r;
    }

    const hpRms = Math.sqrt(hpSumSq / this.hpTimeData.length);
    const rawRms = Math.sqrt(rawSumSq / this.rawTimeData.length);

    // Crest factor (peak / rms): finger snaps are super sharp impulses (crest > 3.2)
    const crest = hpRms > 0.0005 ? hpPeak / hpRms : 0;
    // High-frequency ratio ensures bass thumps/speech don't trigger flares
    const hfRatio = rawRms > 0.0005 ? hpRms / rawRms : 0;

    const now = performance.now();
    const minPeak = Math.max(0.065, this.bgPeak * (2.6 / this.sensitivity));

    const isSnap =
      hpPeak > minPeak &&
      crest > 3.0 &&
      hfRatio > 0.28;

    if (isSnap && now - this.lastSnapTime > this.cooldownMs) {
      this.lastSnapTime = now;
      this.onSnap?.();
    } else {
      // Gently track background ambient peak
      this.bgPeak = this.bgPeak * 0.96 + Math.min(hpPeak, 0.12) * 0.04;
    }
  }
}
