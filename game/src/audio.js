// Tiny procedural sound effects through WebAudio: no audio files, everything is
// synthesised from oscillators and filtered noise at the moment it happens.
export function createAudio() {
  let ctx = null;
  let muted = false;
  function ensure() {
    if (ctx) return ctx;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    } catch {
      return null;
    }
    return ctx;
  }
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    const ac = ensure();
    if (!ac) return;
    try {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, ac.currentTime);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), ac.currentTime + dur);
      gain.gain.setValueAtTime(vol || 0.08, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      osc.connect(gain).connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + dur + 0.02);
    } catch { /* audio is decoration; never break the game */ }
  }
  function noise(dur, vol, filterFreq) {
    if (muted) return;
    const ac = ensure();
    if (!ac) return;
    try {
      const len = Math.max(1, Math.floor(ac.sampleRate * dur));
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ac.createBufferSource();
      src.buffer = buf;
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterFreq || 1200;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(vol || 0.1, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      src.connect(filter).connect(gain).connect(ac.destination);
      src.start();
    } catch { /* audio is decoration */ }
  }
  return {
    unlock() { ensure(); },
    toggleMute() { muted = !muted; return muted; },
    chop() { noise(0.09, 0.16, 900); tone(140, 0.08, 'triangle', 0.1, 70); },
    pickup() { tone(620, 0.09, 'sine', 0.09, 940); },
    eat() { tone(420, 0.07, 'sine', 0.08, 300); tone(520, 0.08, 'sine', 0.07, 380); },
    build() { noise(0.15, 0.14, 700); tone(220, 0.12, 'triangle', 0.09, 160); },
    hurt() { tone(180, 0.25, 'sawtooth', 0.1, 60); },
    wolfDie() { tone(320, 0.3, 'square', 0.06, 90); },
    howl() { tone(520, 0.9, 'sine', 0.05, 760); tone(780, 0.7, 'sine', 0.03, 980); },
    dawn() { tone(392, 0.4, 'sine', 0.07, 523); tone(523, 0.5, 'sine', 0.06, 659); },
    denied() { tone(160, 0.12, 'square', 0.06, 120); },
    click() { tone(700, 0.05, 'sine', 0.05); },
  };
}
