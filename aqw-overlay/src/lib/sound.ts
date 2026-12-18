// The card's attack warning: two short square-wave blips, made on the spot (no sound files).
// Its switch and volume are shared picks (Settings, Card), so both windows agree.

let ctx: AudioContext | null = null;

/** Play the warning at `volume` (0 to 100). `now` is the higher pair, for an attack landing this second. */
export function beep(volume: number, now = false) {
  if (volume <= 0) return;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  const peak = 0.22 * (volume / 100);
  const start = ctx.currentTime + 0.01;
  (now ? [988, 1319] : [659, 880]).forEach((freq, i) => {
    const t = start + i * 0.11;
    const osc = ctx!.createOscillator(), gain = ctx!.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.005);
    gain.gain.setValueAtTime(peak, t + 0.07);
    gain.gain.linearRampToValueAtTime(0, t + 0.09);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  });
}

/** The warning sound's picks, as Settings and the card read them. */
export const SOUND_ON = 'attackSound';
export const SOUND_VOL = 'attackVolume';
