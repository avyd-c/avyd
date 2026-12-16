/**
 * The ready cue's sound (#203): two short ascending tones, synthesised with
 * WebAudio so the app ships no audio asset and adds no dependency.
 *
 * Every failure is silent on purpose: a kiosk tablet without an audio device,
 * or a browser that blocks audio before a user gesture, must never break the
 * board. The visual cue (the ready banner) is always rendered, and this only
 * ever adds to it.
 */
export function playReadyChime(): void {
  if (typeof window === "undefined") return;
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return;

    const ctx = new Ctor();
    // A tab that has not been interacted with starts the context suspended;
    // `resume` is best-effort and a rejected promise is the same as no sound.
    void ctx.resume?.().catch(() => {});
    const start = ctx.currentTime;

    [880, 1174.66].forEach((frequency, index) => {
      const at = start + index * 0.18;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.18, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.17);
    });

    // The context is one-shot: close it once the second tone has finished.
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 700);
  } catch {
    // Silent by design; the visual cue carries the information.
  }
}
