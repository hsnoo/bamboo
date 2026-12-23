/** One in-game day runs in eight real minutes by default. All rooms share the same epoch. */
export const DEFAULT_DAY_LENGTH_MS = 480_000;
export const CLOCK_SYNC_INTERVAL_MS = 5_000;

export function resolveDayLengthMs(seconds?: string) {
  const value = Number(seconds);
  return Number.isFinite(value) && value >= 300 && value <= 600
    ? Math.round(value * 1000) : DEFAULT_DAY_LENGTH_MS;
}

export function dayTimeMs(timeMs: number, dayLengthMs: number) {
  return ((timeMs % dayLengthMs) + dayLengthMs) % dayLengthMs;
}

export function wrapPhase(phase: number) {
  return ((phase % 1) + 1) % 1;
}

export function describeWorldTime(phase: number) {
  const p = wrapPhase(phase);
  // Phase zero is 06:00, and phase 0.5 is sunset at 18:00.
  const minutes = Math.floor((p * 1440 + 360) % 1440);
  const hour = Math.floor(minutes / 60).toString().padStart(2, '0');
  const minute = (minutes % 60).toString().padStart(2, '0');
  const period = p >= 0.95 || p < 0.05 ? '새벽' : p < 0.22 ? '아침'
    : p < 0.40 ? '낮' : p < 0.58 ? '노을' : '밤';
  return { time: `${hour}:${minute}`, period };
}

/** Client-side smooth clock. Network samples correct phase without ticking React every frame. */
export class WorldClock {
  private anchorPhase: number;
  private anchorTime: number;
  private length: number;
  private correction = 0;
  private readonly correctionDuration = 1_500;

  constructor(wallTime = Date.now(), monotonicTime = performance.now(), length = DEFAULT_DAY_LENGTH_MS) {
    this.length = length;
    this.anchorTime = monotonicTime;
    this.anchorPhase = dayTimeMs(wallTime, length) / length;
  }

  phaseAt(now = performance.now()) {
    const t = Math.min(1, Math.max(0, (now - this.anchorTime) / this.correctionDuration));
    const eased = t * t * (3 - 2 * t);
    return wrapPhase(this.anchorPhase + (now - this.anchorTime) / this.length + this.correction * eased);
  }

  synchronize(serverDayTime: number, dayLength: number, now = performance.now()) {
    if (!Number.isFinite(serverDayTime) || !Number.isFinite(dayLength) || dayLength < 300_000 || dayLength > 600_000) return;
    const current = this.phaseAt(now);
    const target = dayTimeMs(serverDayTime, dayLength) / dayLength;
    const difference = wrapPhase(target - current + 0.5) - 0.5;
    this.length = dayLength;
    this.anchorTime = now;
    // Large changes, such as joining a server with a different day length, align immediately.
    this.anchorPhase = Math.abs(difference) > 0.05 ? target : current;
    this.correction = Math.abs(difference) > 0.05 ? 0 : difference;
  }
}
