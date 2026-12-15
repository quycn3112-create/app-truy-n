/**
 * Phát âm thanh chuông nhắc lịch phát tin truyền thanh (3 nốt êm trang trọng bằng Web Audio API)
 */
export function playBroadcastReminderChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 - E5 - G5 - C6
    const now = ctx.currentTime;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.18);

      gain.gain.setValueAtTime(0.001, now + idx * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.18 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + idx * 0.18 + 0.65);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.18);
      osc.stop(now + idx * 0.18 + 0.7);
    });

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1800);
  } catch {
    // ignore audio autoplay block
  }
}
