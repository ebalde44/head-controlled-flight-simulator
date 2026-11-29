export class ATCController {
  constructor(audio) {
    this.audio = audio;
    this.phase = 'HOLDING'; // HOLDING | CLEARED_TAKEOFF | AIRBORNE | CLEARED_LANDING | TAXI_TO_PARK | PARKED
    this.callsign = 'VIPER 1';
    this.freq = '118.70';
    this.station = 'OCULUS TOWER';
    this.lastMessage = 'File flight plan (P), then call tow tug (U).';
    this.flightPlan = null; // { callsign, depRunway, dest, mission, altitude }
    this.takeoffCleared = false;
    this.landingCleared = false;
    this.departureAcked = false;
    this.approachPrompted = false;
    this.lastHoldWarnTime = 0;
    this.onUpdateUI = null;
  }

  setCallsignForMode(mode, aircraftId) {
    if (mode === 'commercial') {
      const commMap = { b747: 'OCULUS 747', b747f: 'OCULUS 74F', a320: 'OCULUS 320', cessna172: 'SKYHAWK 1' };
      this.callsign = commMap[aircraftId] || 'OCULUS 320';
    } else if (mode === 'trick') {
      this.callsign = aircraftId === 'trainer' ? 'TRAINER 1' : 'SHOWTIME 1';
    } else {
      const milMap = { f22: 'RAPTOR 1', a10: 'HOG 1', b1b: 'BONE 1', b2: 'SPIRIT 1', c130: 'HERKY 4' };
      this.callsign = milMap[aircraftId] || 'VIPER 1';
    }
    this.onUpdateUI?.();
  }

  resetForRunway(mode, aircraftId) {
    this.setCallsignForMode(mode, aircraftId);
    this.phase = 'HOLDING';
    this.station = 'OCULUS GROUND';
    this.freq = '121.90';
    this.flightPlan = null;
    this.takeoffCleared = false;
    this.landingCleared = false;
    this.departureAcked = false;
    this.approachPrompted = false;
    this.lastHoldWarnTime = 0;

    this.transmit(
      `${this.callsign}, Oculus Ground on 121.9. File your flight plan with P, then press U for the tow tug.`,
      false
    );
  }

  fileFlightPlan(plan) {
    this.flightPlan = plan;
    if (plan.callsign) this.callsign = plan.callsign.toUpperCase();
    this.station = 'OCULUS TOWER';
    this.freq = '118.70';
    const tgtPart = plan.target ? ` Primary target: ${plan.target.id}.` : '';
    this.transmit(
      `${this.callsign}, flight plan approved for ${plan.mission}.${tgtPart} Depart ${plan.depRunway}, destination ${plan.dest}, cruise ${plan.altitude}.`
    );
  }

  transmit(text, speak = true) {
    this.lastMessage = text;
    this.onUpdateUI?.();

    this.audio?.playRadioSquelch(true);

    if (speak && !this.audio?.muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = 1.12;
        utter.pitch = 0.96;
        utter.volume = 0.85;
        utter.onend = () => {
          this.audio?.playRadioSquelch(false);
        };
        window.speechSynthesis.speak(utter);
      } catch {
        // Fallback if speech synthesis is unavailable
      }
    }
  }

  requestRadioAction(physics, trafficAdvisory = null) {
    if (this.phase === 'HOLDING') {
      if (!this.flightPlan) {
        this.transmit(`${this.callsign}, no flight plan on file! Press P to file your flight plan before requesting takeoff.`);
        return { ok: false, needFlightPlan: true, msg: 'FILE FLIGHT PLAN (P) BEFORE TAKEOFF CLEARANCE!' };
      }
      if (!physics.flapsDown) {
        this.transmit(`${this.callsign}, check takeoff configuration — lower flaps with F first, then call ready.`);
        return { ok: false, msg: 'LOWER FLAPS (F) BEFORE TAKEOFF CLEARANCE' };
      }
      if (trafficAdvisory?.holdShort) {
        this.transmit(`${this.callsign}, ${trafficAdvisory.text}`);
        return { ok: false, msg: `ATC HOLD SHORT — ${trafficAdvisory.text.toUpperCase()}` };
      }
      this.takeoffCleared = true;
      this.phase = 'CLEARED_TAKEOFF';
      const depRwy = this.flightPlan.depRunway || 'Runway 36';
      const advPart = trafficAdvisory?.text ? ` ${trafficAdvisory.text}` : '';
      this.transmit(`${this.callsign}, wind calm, ${depRwy}, cleared for takeoff! Mission: ${this.flightPlan.mission}.${advPart}`);
      return { ok: true, msg: `CLEARED FOR TAKEOFF — ${depRwy}` };
    }

    if (this.phase === 'CLEARED_TAKEOFF') {
      this.transmit(`${this.callsign}, you are cleared for takeoff Runway 36. Hold W to roll.`);
      return { ok: true, msg: 'ALREADY CLEARED FOR TAKEOFF' };
    }

    if (this.phase === 'AIRBORNE') {
      this.landingCleared = true;
      this.phase = 'CLEARED_LANDING';
      this.station = 'OCULUS TOWER';
      this.freq = '118.70';
      const advPart = trafficAdvisory?.text ? ` ${trafficAdvisory.text}` : '';
      this.transmit(`${this.callsign}, Runway 36, cleared to land. Confirm gear down with G and flaps down with F on final.${advPart}`);
      return { ok: true, msg: 'CLEARED TO LAND — RUNWAY 36' };
    }

    if (this.phase === 'CLEARED_LANDING') {
      const checks = [];
      if (!physics.gearDown) checks.push('lower landing gear');
      if (!physics.flapsDown) checks.push('deploy flaps');
      const extra = checks.length > 0 ? ` Reminder: ${checks.join(' and ')}.` : ' Gear and flaps verified green.';
      this.transmit(`${this.callsign}, cleared to land Runway 36.${extra}`);
      return { ok: true, msg: 'CLEARED TO LAND — CHECK GEAR & FLAPS' };
    }

    if (this.phase === 'TAXI_TO_PARK') {
      this.transmit(`${this.callsign}, Oculus Ground. Exit right on yellow taxiway and park in Bay 1 or Bay 2.`);
      return { ok: true, msg: 'TAXI EAST TO PARKING BAY 1 OR 2' };
    }

    if (this.phase === 'PARKED') {
      this.phase = 'HOLDING';
      this.takeoffCleared = false;
      this.landingCleared = false;
      this.transmit(`${this.callsign}, cleared to taxi back to Runway 36. Call ready when lined up.`);
      return { ok: true, msg: 'CLEARED TO TAXI TO RUNWAY 36' };
    }
    return { ok: true, msg: '' };
  }

  requestEmergencyScramble() {
    this.station = 'OCULUS TOWER';
    this.freq = '118.70';
    if (!this.flightPlan) {
      this.flightPlan = {
        callsign: this.callsign,
        depRunway: 'RWY 36',
        dest: 'OCULUS AFB · RWY 36',
        mission: 'PRIORITY SCRAMBLE',
        altitude: '1,200 FT',
        target: null
      };
    }
    this.takeoffCleared = true;
    this.landingCleared = false;
    this.phase = 'CLEARED_TAKEOFF';
    this.transmit(
      `PRIORITY SCRAMBLE! ${this.callsign}, ATC checks expedited — Runway 36 cleared for immediate takeoff at your discretion!`
    );
  }

  warnNotClearedForTakeoff(now) {
    if (now - this.lastHoldWarnTime > 3800) {
      this.lastHoldWarnTime = now;
      const msg = !this.flightPlan
        ? `${this.callsign}, hold position! You must file a flight plan with P before takeoff.`
        : `${this.callsign}, hold position! Set flaps with F and press T for takeoff clearance.`;
      this.transmit(msg);
    }
  }

  onTakeoff() {
    this.phase = 'AIRBORNE';
    this.station = 'OCULUS DEPARTURE';
    this.freq = '124.30';
    this.departureAcked = false;
    this.approachPrompted = false;
    this.transmit(`${this.callsign}, airborne. Contact Departure 124.3. Retract gear with G and flaps with F.`);
  }

  onTouchdown(physics) {
    const compliant = this.landingCleared && physics.gearDown && physics.flapsDown;
    this.phase = 'TAXI_TO_PARK';
    this.station = 'OCULUS GROUND';
    this.freq = '121.90';
    this.takeoffCleared = false;

    if (!this.landingCleared) {
      this.transmit(`${this.callsign}, unauthorized landing! Always request clearance with T. Exit right to parking.`);
    } else if (!physics.flapsDown) {
      this.transmit(`${this.callsign}, touchdown Runway 36 — flaps were up. Contact Ground 121.9, taxi east to parking.`);
    } else {
      this.transmit(`${this.callsign}, textbook landing! Contact Ground 121.9, exit right on yellow taxiway to Bay 1 or Bay 2.`);
    }
    this.landingCleared = false;
    return compliant;
  }

  onParked(bayId) {
    this.phase = 'PARKED';
    this.station = 'OCULUS GROUND';
    this.freq = '121.90';
    this.transmit(`${this.callsign}, blocks in at ${bayId}. Engine shutdown confirmed. Welcome home!`);
  }

  update(physics, distToRunway) {
    if (this.phase === 'AIRBORNE') {
      // Acknowledge once pilot cleans up gear & flaps after takeoff
      if (!this.departureAcked && !physics.gearDown && !physics.flapsDown && physics.position.y > 48) {
        this.departureAcked = true;
        this.transmit(`${this.callsign}, radar contact. Clean configuration confirmed, climb at pilot's discretion.`);
      }
      // Helpful approach prompt when returning near Runway 36
      if (this.departureAcked && !this.approachPrompted && distToRunway < 680 && physics.position.y < 210) {
        this.approachPrompted = true;
        this.station = 'OCULUS TOWER';
        this.freq = '118.70';
        this.transmit(`${this.callsign}, entering Tower airspace. Press T to request landing clearance for Runway 36.`);
      }
    }
  }

  getChecklist(physics) {
    if (this.phase === 'HOLDING' || this.phase === 'CLEARED_TAKEOFF') {
      return {
        title: 'PRE-TAKEOFF CHECKLIST',
        actionLabel: this.phase === 'HOLDING' ? '📻 Request Takeoff (T)' : '✓ Cleared Takeoff',
        items: [
          { label: 'Flight Plan (P)', done: !!this.flightPlan },
          { label: 'Flaps (F)', done: physics.flapsDown },
          { label: 'Clearance (T)', done: this.takeoffCleared }
        ]
      };
    }

    if (this.phase === 'AIRBORNE') {
      return {
        title: this.departureAcked ? 'CRUISE / APPROACH' : 'CLIMB-OUT CHECKLIST',
        actionLabel: '📻 Request Landing (T)',
        items: [
          { label: 'Retract Landing Gear (G)', done: !physics.gearDown },
          { label: 'Retract Flaps (F)', done: !physics.flapsDown },
          { label: 'Call Tower for Landing (T)', done: this.landingCleared }
        ]
      };
    }

    if (this.phase === 'CLEARED_LANDING') {
      return {
        title: 'PRE-LANDING CHECKLIST',
        actionLabel: '📻 Confirm Final (T)',
        items: [
          { label: 'Tower Landing Clearance', done: this.landingCleared },
          { label: 'Landing Gear Down (G)', done: physics.gearDown },
          { label: 'Landing Flaps Full (F)', done: physics.flapsDown }
        ]
      };
    }

    if (this.phase === 'TAXI_TO_PARK') {
      return {
        title: 'POST-LANDING / GROUND',
        actionLabel: '📻 Ground Instructions (T)',
        items: [
          { label: 'Slow Below 60 KTS (S / B)', done: physics.speed < 28 },
          { label: 'Taxi East via Yellow Line', done: physics.position.x > 30 },
          { label: 'Park & Idle in Bay 1 or 2', done: !!physics.parkedBay }
        ]
      };
    }

    return {
      title: 'GATE / PARKING COMPLETE',
      actionLabel: '📻 Request Taxi Out (T)',
      items: [
        { label: 'Engine Idle in Parking Bay', done: true },
        { label: 'Press T or R for Next Sortie', done: false }
      ]
    };
  }
}
