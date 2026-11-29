import { FaceLandmarker, HandLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

const LEFT_EYE_OUTLINE = [362, 385, 387, 263, 373, 380];
const RIGHT_EYE_OUTLINE = [33, 160, 158, 133, 153, 144];
const LEFT_IRIS_IDX = 473;
const RIGHT_IRIS_IDX = 468;

export class EyeTracker {
  constructor(videoEl, overlayCanvas) {
    this.video = videoEl;
    this.canvas = overlayCanvas;
    this.ctx = overlayCanvas.getContext('2d');

    this.faceLandmarker = null;
    this.handLandmarker = null;
    this.stream = null;
    this.isRunning = false;
    this.isLoading = false;
    this.lastVideoTime = -1;
    this.enableHandPinch = true;

    // Finger-pinch detectors (thumb+index = flares, thumb+middle = fire missile)
    this.isPinching = false;
    this.lastPinchTime = 0;
    this.onFingerPinch = null;

    this.isMiddlePinching = false;
    this.lastMiddlePinchTime = 0;
    this.onMiddlePinch = null;

    // Tracking configuration
    this.mode = 'head-only'; // 'head-only' | 'hybrid' | 'eye-only' | 'mouse'
    this.sensitivityX = 1.4;
    this.sensitivityY = 1.5;
    this.deadzone = 0.12;
    this.smoothing = 0.24;
    this.blinkBoostEnabled = true;

    // Calibration offsets
    this.centerX = 0;
    this.centerY = 0;
    this.isCalibrating = false;
    this.calibrationSamples = [];
    this.calibrationTargetCount = 24;
    this.onCalibrationComplete = null;

    // Live output state (-1 to +1)
    this.rawX = 0;
    this.rawY = 0;
    this.smoothX = 0;
    this.smoothY = 0;
    this.steerX = 0;
    this.steerY = 0;
    this.faceDetected = false;
    this.isBlinking = false;
    this.fps = 0;

    // Blink hold detector
    this.blinkStartTime = 0;
    this.blinkTriggered = false;
    this.onBlinkBoost = null;

    // FPS tracking
    this._frameCount = 0;
    this._fpsTime = performance.now();
  }

  async init(onStatus) {
    if (this.faceLandmarker && this.stream) {
      this.isRunning = true;
      return true;
    }

    this.isLoading = true;
    try {
      onStatus?.('Requesting webcam permission...');
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
          frameRate: { ideal: 30 }
        },
        audio: false
      });

      this.video.srcObject = this.stream;
      await new Promise((resolve) => {
        this.video.onloadedmetadata = () => {
          this.video.play();
          resolve();
        };
      });

      if (!this.faceLandmarker) {
        onStatus?.('Loading MediaPipe head & hand tracking models...');
        const vision = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
        );
        this.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
            delegate: 'GPU'
          },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: false
        });

        try {
          this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
              delegate: 'GPU'
            },
            runningMode: 'VIDEO',
            numHands: 2
          });
        } catch (handErr) {
          console.warn('HandLandmarker optional init failed:', handErr);
        }
      }

      this.isRunning = true;
      this.isLoading = false;
      onStatus?.('Eye tracking ready!');
      return true;
    } catch (err) {
      this.isLoading = false;
      this.stop();
      throw err;
    }
  }

  stop() {
    this.isRunning = false;
    this.faceDetected = false;
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.video.srcObject = null;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  startCalibration(onComplete) {
    this.isCalibrating = true;
    this.calibrationSamples = [];
    this.onCalibrationComplete = onComplete;
  }

  update(now) {
    if (!this.isRunning || !this.faceLandmarker || this.video.readyState < 2) {
      return;
    }

    if (this.video.currentTime === this.lastVideoTime) {
      return;
    }
    this.lastVideoTime = this.video.currentTime;

    // Update FPS counter
    this._frameCount++;
    if (now - this._fpsTime >= 1000) {
      this.fps = Math.round((this._frameCount * 1000) / (now - this._fpsTime));
      this._frameCount = 0;
      this._fpsTime = now;
    }

    const result = this.faceLandmarker.detectForVideo(this.video, now);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Detect thumb + index finger touch (pinch) for military flare deployment
    if (this.enableHandPinch && this.handLandmarker) {
      this._detectHandPinch(now);
    }

    if (!result.faceLandmarks || result.faceLandmarks.length === 0) {
      this.faceDetected = false;
      // Gently decay steering to center if face leaves frame
      this.smoothX *= 0.92;
      this.smoothY *= 0.92;
      this._applyDeadzone();
      return;
    }

    this.faceDetected = true;
    const lm = result.faceLandmarks[0];
    const bsMap = {};
    if (result.faceBlendshapes && result.faceBlendshapes.length > 0) {
      for (const cat of result.faceBlendshapes[0].categories) {
        bsMap[cat.categoryName] = cat.score;
      }
    }

    // Blink detection
    const blinkL = bsMap.eyeBlinkLeft ?? 0;
    const blinkR = bsMap.eyeBlinkRight ?? 0;
    const blinkAvg = (blinkL + blinkR) * 0.5;
    this.isBlinking = blinkAvg > 0.44;

    if (this.blinkBoostEnabled && blinkL > 0.52 && blinkR > 0.52) {
      if (this.blinkStartTime === 0) {
        this.blinkStartTime = now;
        this.blinkTriggered = false;
      } else if (!this.blinkTriggered && now - this.blinkStartTime >= 260) {
        this.blinkTriggered = true;
        this.onBlinkBoost?.();
      }
    } else {
      this.blinkStartTime = 0;
      this.blinkTriggered = false;
    }

    // 1. Blendshape eye gaze
    const lookRight = ((bsMap.eyeLookInLeft ?? 0) + (bsMap.eyeLookOutRight ?? 0)) * 0.5;
    const lookLeft = ((bsMap.eyeLookOutLeft ?? 0) + (bsMap.eyeLookInRight ?? 0)) * 0.5;
    const bsGazeX = lookRight - lookLeft;

    const lookUp = ((bsMap.eyeLookUpLeft ?? 0) + (bsMap.eyeLookUpRight ?? 0)) * 0.5;
    const lookDown = ((bsMap.eyeLookDownLeft ?? 0) + (bsMap.eyeLookDownRight ?? 0)) * 0.5;
    const bsGazeY = lookUp - lookDown;

    // 2. Iris landmark offset inside eye sockets (extra precision)
    let irisX = 0;
    let irisY = 0;
    if (lm.length > 475) {
      // Anatomical right eye (left side of raw frame): 33 outer, 133 inner, 159 top, 145 bottom
      const rMidX = (lm[33].x + lm[133].x) * 0.5;
      const rWidth = Math.max(0.01, Math.abs(lm[133].x - lm[33].x));
      const rOffsetX = (rMidX - lm[RIGHT_IRIS_IDX].x) / (rWidth * 0.5);

      const rMidY = (lm[159].y + lm[145].y) * 0.5;
      const rHeight = Math.max(0.005, Math.abs(lm[145].y - lm[159].y));
      const rOffsetY = (rMidY - lm[RIGHT_IRIS_IDX].y) / (rHeight * 0.5);

      // Anatomical left eye (right side of raw frame): 362 inner, 263 outer, 386 top, 374 bottom
      const lMidX = (lm[362].x + lm[263].x) * 0.5;
      const lWidth = Math.max(0.01, Math.abs(lm[263].x - lm[362].x));
      const lOffsetX = (lMidX - lm[LEFT_IRIS_IDX].x) / (lWidth * 0.5);

      const lMidY = (lm[386].y + lm[374].y) * 0.5;
      const lHeight = Math.max(0.005, Math.abs(lm[374].y - lm[386].y));
      const lOffsetY = (lMidY - lm[LEFT_IRIS_IDX].y) / (lHeight * 0.5);

      irisX = (rOffsetX + lOffsetX) * 0.5;
      irisY = (rOffsetY + lOffsetY) * 0.5;
    }

    // 3. Head orientation (yaw + roll tilt + pitch) — keeps eyes free to watch screen
    const nose = lm[1];
    const leftFace = lm[234];
    const rightFace = lm[454];
    const forehead = lm[10];
    const chin = lm[152];

    const faceMidX = (leftFace.x + rightFace.x) * 0.5;
    const faceW = Math.max(0.05, Math.abs(rightFace.x - leftFace.x));
    const headYaw = (faceMidX - nose.x) / faceW; // positive = turn right

    const eyeDx = lm[263].x - lm[33].x;
    const eyeDy = lm[263].y - lm[33].y;
    const headRoll = -Math.atan2(eyeDy, eyeDx); // positive = tilt right ear down

    const faceMidY = (forehead.y + chin.y) * 0.5;
    const faceH = Math.max(0.05, Math.abs(chin.y - forehead.y));
    const headPitch = (faceMidY - nose.y) / faceH; // positive = tilt chin up

    let combinedX = 0;
    let combinedY = 0;

    if (this.mode === 'head-only') {
      // Turn head OR tilt head like wings to bank & steer; nod gently to climb/dive
      combinedX = headYaw * 2.8 + headRoll * 1.45;
      combinedY = headPitch * 4.2;
    } else if (this.mode === 'hybrid') {
      combinedX = bsGazeX * 0.65 + irisX * 0.3 + headYaw * 1.8 + headRoll * 0.6;
      combinedY = bsGazeY * 0.65 + irisY * 0.25 + headPitch * 2.4;
    } else {
      // 'eye-only'
      combinedX = bsGazeX * 1.15 + irisX * 0.65;
      combinedY = bsGazeY * 1.25 + irisY * 0.45;
    }

    // Freeze updates while blinking ONLY when eye gaze is part of steering
    const freezeForBlink = this.mode !== 'head-only' && this.isBlinking;
    if (!freezeForBlink) {
      this.rawX = combinedX;
      this.rawY = combinedY;

      if (this.isCalibrating) {
        this.calibrationSamples.push({ x: this.rawX, y: this.rawY });
        if (this.calibrationSamples.length >= this.calibrationTargetCount) {
          const sum = this.calibrationSamples.reduce(
            (acc, s) => ({ x: acc.x + s.x, y: acc.y + s.y }),
            { x: 0, y: 0 }
          );
          this.centerX = sum.x / this.calibrationSamples.length;
          this.centerY = sum.y / this.calibrationSamples.length;
          this.isCalibrating = false;
          this.smoothX = 0;
          this.smoothY = 0;
          this.onCalibrationComplete?.();
        }
      }

      const calX = (this.rawX - this.centerX) * this.sensitivityX;
      const calY = (this.rawY - this.centerY) * this.sensitivityY;

      const clampedX = Math.max(-1, Math.min(1, calX));
      const clampedY = Math.max(-1, Math.min(1, calY));

      const alpha = this.smoothing;
      this.smoothX += (clampedX - this.smoothX) * alpha;
      this.smoothY += (clampedY - this.smoothY) * alpha;
      this._applyDeadzone();
    }

    this._drawOverlay(lm);
  }

  _detectHandPinch(now) {
    const handResult = this.handLandmarker.detectForVideo(this.video, now);
    if (!handResult?.landmarks || handResult.landmarks.length === 0) {
      this.isPinching = false;
      this.isMiddlePinching = false;
      return;
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;
    let indexPinchedAny = false;
    let middlePinchedAny = false;

    for (const hlm of handResult.landmarks) {
      const thumb = hlm[4];
      const index = hlm[8];
      const middle = hlm[12];
      const wrist = hlm[0];
      const midMcp = hlm[9];

      const handScale = Math.max(0.05, Math.hypot(midMcp.x - wrist.x, midMcp.y - wrist.y));
      const indexRatio = Math.hypot(thumb.x - index.x, thumb.y - index.y) / handScale;
      const middleRatio = Math.hypot(thumb.x - middle.x, thumb.y - middle.y) / handScale;

      // Pick whichever pinch is closer when touching so thumb+middle doesn't accidentally fire flares
      const isIndexTouching = indexRatio < 0.28 && indexRatio <= middleRatio + 0.04;
      const isMiddleTouching = middleRatio < 0.28 && middleRatio < indexRatio;

      if (isIndexTouching) indexPinchedAny = true;
      if (isMiddleTouching) middlePinchedAny = true;

      const tx = (1 - thumb.x) * w;
      const ty = thumb.y * h;
      const ix = (1 - index.x) * w;
      const iy = index.y * h;
      const mx = (1 - middle.x) * w;
      const my = middle.y * h;

      // Index pinch visual (amber = flares)
      ctx.strokeStyle = isIndexTouching ? '#fbbf24' : 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = isIndexTouching ? 2.5 : 1.1;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(ix, iy);
      ctx.stroke();

      // Middle pinch visual (red = fire missile)
      ctx.strokeStyle = isMiddleTouching ? '#ef4444' : 'rgba(248, 113, 113, 0.45)';
      ctx.lineWidth = isMiddleTouching ? 2.5 : 1.1;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(mx, my);
      ctx.stroke();

      ctx.fillStyle = isIndexTouching ? '#fbbf24' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(tx, ty, 3.5, 0, Math.PI * 2);
      ctx.arc(ix, iy, isIndexTouching ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isMiddleTouching ? '#ef4444' : '#f87171';
      ctx.beginPath();
      ctx.arc(mx, my, isMiddleTouching ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();
    }

    if (indexPinchedAny && !this.isPinching && now - this.lastPinchTime > 450) {
      this.isPinching = true;
      this.lastPinchTime = now;
      this.onFingerPinch?.();
    } else if (!indexPinchedAny) {
      this.isPinching = false;
    }

    if (middlePinchedAny && !this.isMiddlePinching && now - this.lastMiddlePinchTime > 520) {
      this.isMiddlePinching = true;
      this.lastMiddlePinchTime = now;
      this.onMiddlePinch?.();
    } else if (!middlePinchedAny) {
      this.isMiddlePinching = false;
    }
  }

  _applyDeadzone() {
    const dz = this.deadzone;
    const shape = (v) => {
      const abs = Math.abs(v);
      if (abs <= dz) return 0;
      const norm = (abs - dz) / (1 - dz);
      // Slight quadratic curve for fine center control + strong edge authority
      return Math.sign(v) * Math.pow(norm, 1.25);
    };

    this.steerX = shape(this.smoothX);
    this.steerY = shape(this.smoothY);
  }

  _drawOverlay(lm) {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;

    const toPt = (idx) => ({
      x: (1 - lm[idx].x) * w, // mirrored to match video display
      y: lm[idx].y * h
    });

    // Draw head tilt axis & nose lock when in head-only mode
    if (this.mode === 'head-only') {
      const pL = toPt(234);
      const pR = toPt(454);
      const pTop = toPt(10);
      const pBot = toPt(152);
      const pNose = toPt(1);

      ctx.strokeStyle = 'rgba(52, 211, 153, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pL.x, pL.y);
      ctx.lineTo(pR.x, pR.y);
      ctx.moveTo(pTop.x, pTop.y);
      ctx.lineTo(pBot.x, pBot.y);
      ctx.stroke();

      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.arc(pNose.x, pNose.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Draw eye contours
      ctx.strokeStyle = this.isBlinking ? '#fbbf24' : 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 1.5;

      for (const outline of [LEFT_EYE_OUTLINE, RIGHT_EYE_OUTLINE]) {
        ctx.beginPath();
        outline.forEach((idx, i) => {
          const p = toPt(idx);
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.closePath();
        ctx.stroke();
      }

      // Draw glowing iris centers
      if (lm.length > 475) {
        for (const irisIdx of [LEFT_IRIS_IDX, RIGHT_IRIS_IDX]) {
          const p = toPt(irisIdx);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.fillStyle = this.isBlinking ? '#fbbf24' : '#34d399';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }

    // Mini gaze vector indicator at center of PiP
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.stroke();

    const gx = cx + this.smoothX * 42;
    const gy = cy - this.smoothY * 34;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(gx, gy);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(gx, gy, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
}
