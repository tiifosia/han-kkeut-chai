let audioCtx: AudioContext | null = null;
let soundEnabled = true;

export function setSoundEnabled(enabled: boolean) {
  soundEnabled = enabled;
}

export function isSoundEnabled(): boolean {
  return soundEnabled;
}

function getCtx(): AudioContext | null {
  if (!soundEnabled || typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, duration: number, type: OscillatorType = 'sine', gainVal = 0.08, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function vibrate(ms: number | number[] = 15) {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    try {
      navigator.vibrate(ms);
    } catch {
      // Ignore on unsupported devices
    }
  }
}

export function playTap() {
  playTone(520, 0.05, 'triangle', 0.05);
  vibrate(10);
}

export function playLock() {
  playTone(440, 0.07, 'sine', 0.06, 0);
  playTone(660, 0.09, 'sine', 0.06, 0.06);
  vibrate(18);
}

export function playBeat(step: 1 | 2 | 3) {
  if (step < 3) {
    playTone(392, 0.1, 'triangle', 0.07);
    vibrate(15);
  } else {
    playTone(784, 0.16, 'triangle', 0.1);
    vibrate([25, 20, 25]);
  }
}

export function playOneDiffWin() {
  playTone(523.25, 0.14, 'triangle', 0.09, 0);
  playTone(659.25, 0.14, 'triangle', 0.09, 0.09);
  playTone(783.99, 0.16, 'triangle', 0.09, 0.18);
  playTone(1046.5, 0.28, 'sine', 0.1, 0.27);
  vibrate([20, 30, 40]);
}

export function playNormalWin() {
  playTone(523.25, 0.12, 'sine', 0.07, 0);
  playTone(659.25, 0.18, 'sine', 0.08, 0.1);
  vibrate(25);
}

export function playTie() {
  playTone(330, 0.14, 'sine', 0.06, 0);
  playTone(330, 0.14, 'sine', 0.05, 0.16);
}
