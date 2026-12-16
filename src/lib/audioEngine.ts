// Web Audio utilities for waveform peak extraction, voice cloning sample capture, and studio playback

export async function extractWaveformFromUrl(
  url: string,
  bars = 48
): Promise<number[]> {
  if (!url) return [];
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const res = await fetch(url);
    const buffer = await res.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(buffer);
    const channelData = audioBuffer.getChannelData(0);
    const step = Math.max(1, Math.floor(channelData.length / bars));
    const peaks: number[] = [];

    for (let i = 0; i < bars; i++) {
      let max = 0;
      const start = i * step;
      const end = Math.min(channelData.length, start + step);
      for (let j = start; j < end; j += 4) {
        const abs = Math.abs(channelData[j]);
        if (abs > max) max = abs;
      }
      peaks.push(Number(Math.min(1, Math.max(0.12, max)).toFixed(2)));
    }
    await ctx.close().catch(() => {});
    return peaks;
  } catch {
    return Array.from({ length: bars }, (_, idx) =>
      Number((0.22 + Math.abs(Math.sin(idx * 0.45)) * 0.65).toFixed(2))
    );
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Plays subtle ambient studio tone bed during timeline preview when no external BGM file is attached
export class AmbientBedSynth {
  private ctx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;

  start(volume = 0.08) {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(0.18, volume * 0.14));

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 380;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.value = 174.61; // F3 warm pad

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 261.63; // C4 fifth

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc1.start();
    osc2.start();

    this.ctx = ctx;
    this.gainNode = gain;
    this.osc1 = osc1;
    this.osc2 = osc2;
  }

  setVolume(volume: number) {
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(
        Math.max(0, Math.min(0.18, volume * 0.14)),
        this.ctx.currentTime,
        0.08
      );
    }
  }

  stop() {
    try {
      this.osc1?.stop();
      this.osc2?.stop();
      this.ctx?.close();
    } catch {
      // ignore teardown errors
    } finally {
      this.ctx = null;
      this.gainNode = null;
      this.osc1 = null;
      this.osc2 = null;
    }
  }
}
