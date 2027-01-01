/** Short sine chimes. The audio context starts with the first sound, which always follows a click. */
export class Sound {
  on = true;
  private context: AudioContext | undefined;

  private tone(hz: number, after: number): void {
    const c = (this.context ??= new AudioContext());
    const start = c.currentTime + after;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.07, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0004, start + 0.9);
    gain.connect(c.destination);
    for (const [ratio, level] of [[1, 1], [2.76, 0.18]]) {
      const osc = c.createOscillator();
      const part = c.createGain();
      osc.frequency.value = hz * ratio;
      part.gain.value = level;
      osc.connect(part).connect(gain);
      osc.start(start);
      osc.stop(start + 0.95);
    }
  }

  /** One sensor lit. */
  lock(): void {
    if (this.on) this.tone(880, 0);
  }
  /** Level complete. */
  solved(): void {
    if (this.on) [659.3, 880, 1108.7, 1318.5].forEach((hz, i) => this.tone(hz, 0.12 + i * 0.09));
  }
}
