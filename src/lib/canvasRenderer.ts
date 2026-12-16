import { buildCanvasFilterString } from './filters';
import { computeCameraTransform, getActiveClipsAtTime, getProjectDuration } from './timelineEngine';
import { CharacterProfile, ExportSettings, TimelineClip, TimelineTrack } from '../types/studio';

export interface MediaCache {
  images: Map<string, HTMLImageElement>;
  videos: Map<string, HTMLVideoElement>;
}

export function createMediaCache(): MediaCache {
  return {
    images: new Map(),
    videos: new Map(),
  };
}

export function getOrLoadImage(cache: MediaCache, url: string): HTMLImageElement | null {
  if (!url) return null;
  const existing = cache.images.get(url);
  if (existing) {
    return existing.complete && existing.naturalWidth > 0 ? existing : null;
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  cache.images.set(url, img);
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function getOrLoadVideo(cache: MediaCache, url: string): HTMLVideoElement | null {
  if (!url) return null;
  const existing = cache.videos.get(url);
  if (existing) return existing;
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  cache.videos.set(url, video);
  return video;
}

export function preloadProjectMedia(cache: MediaCache, clips: TimelineClip[], characters: CharacterProfile[]): Promise<void> {
  const promises: Promise<void>[] = [];
  const imageUrls = new Set<string>();
  const videoUrls = new Set<string>();

  for (const clip of clips) {
    if (clip.mediaType === 'image' && clip.sourceUrl) imageUrls.add(clip.sourceUrl);
    if (clip.mediaType === 'video' && clip.sourceUrl) videoUrls.add(clip.sourceUrl);
  }
  for (const char of characters) {
    if (char.avatarUrl) imageUrls.add(char.avatarUrl);
  }

  imageUrls.forEach((url) => {
    const existing = cache.images.get(url);
    if (existing && existing.complete) return;
    promises.push(
      new Promise((resolve) => {
        const img = existing || new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve();
        img.onerror = () => resolve();
        if (!existing) {
          img.src = url;
          cache.images.set(url, img);
        }
      })
    );
  });

  videoUrls.forEach((url) => {
    const existing = cache.videos.get(url);
    if (existing && existing.readyState >= 2) return;
    promises.push(
      new Promise((resolve) => {
        const vid = existing || document.createElement('video');
        vid.crossOrigin = 'anonymous';
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = 'auto';
        const done = () => resolve();
        vid.onloadeddata = done;
        vid.onerror = done;
        if (!existing) {
          vid.src = url;
          cache.videos.set(url, vid);
        }
        setTimeout(done, 3000);
      })
    );
  });

  return Promise.all(promises).then(() => {});
}

function drawCoverMedia(
  ctx: CanvasRenderingContext2D,
  media: HTMLImageElement | HTMLVideoElement,
  width: number,
  height: number,
  scale: number,
  txPct: number,
  tyPct: number
) {
  const mediaW =
    media instanceof HTMLVideoElement ? media.videoWidth || 1280 : media.naturalWidth || 1280;
  const mediaH =
    media instanceof HTMLVideoElement ? media.videoHeight || 720 : media.naturalHeight || 720;

  const targetRatio = width / height;
  const mediaRatio = mediaW / mediaH;

  let drawW = width;
  let drawH = height;
  if (mediaRatio > targetRatio) {
    drawH = height;
    drawW = height * mediaRatio;
  } else {
    drawW = width;
    drawH = width / mediaRatio;
  }

  ctx.save();
  ctx.translate(
    width / 2 + (txPct / 100) * width,
    height / 2 + (tyPct / 100) * height
  );
  ctx.scale(scale, scale);
  ctx.drawImage(media, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

export interface RenderFrameOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  time: number;
  clips: TimelineClip[];
  tracks: TimelineTrack[];
  characters: CharacterProfile[];
  cache: MediaCache;
  showSubtitles: boolean;
  isPlaying: boolean;
}

export function renderTimelineFrame({
  ctx,
  width,
  height,
  time,
  clips,
  tracks,
  characters,
  cache,
  showSubtitles,
}: RenderFrameOptions) {
  ctx.save();
  ctx.fillStyle = '#060709';
  ctx.fillRect(0, 0, width, height);

  const activeClips = getActiveClipsAtTime(clips, tracks, time);
  const v1Clip = activeClips.find((c) => c.trackId === 'v1') || activeClips.find((c) => c.mediaType !== 'audio');
  const v2Clip = activeClips.find((c) => c.trackId === 'v2');
  const activeDialogueClip =
    activeClips.find((c) => c.trackId === 'a1' && c.dialogueText) ||
    (v1Clip?.dialogueText ? v1Clip : undefined);

  if (v1Clip) {
    const localTime = Math.max(0, time - v1Clip.startTime);
    const progress = v1Clip.duration > 0 ? localTime / v1Clip.duration : 0;
    const transform = computeCameraTransform(v1Clip.cameraMotion, progress);

    // Transition-in alpha or slide offset
    let alpha = v1Clip.opacity;
    let slideOffset = 0;
    const transitionWindow = Math.min(0.65, v1Clip.duration * 0.25);

    if (localTime < transitionWindow) {
      const tNorm = localTime / transitionWindow;
      if (v1Clip.transitionIn === 'cross-dissolve' || v1Clip.transitionIn === 'dip-black') {
        alpha = v1Clip.opacity * tNorm;
      } else if (v1Clip.transitionIn === 'slide-left') {
        slideOffset = (1 - tNorm) * width * 0.25;
      }
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.filter = buildCanvasFilterString(v1Clip.filterAdjustments);
    ctx.translate(slideOffset, 0);

    if (v1Clip.mediaType === 'video') {
      const video = getOrLoadVideo(cache, v1Clip.sourceUrl);
      if (video && video.readyState >= 2) {
        const srcDur = video.duration && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : v1Clip.duration;
        const targetTime = (v1Clip.mediaOffset + localTime) % srcDur;
        if (Math.abs(video.currentTime - targetTime) > 0.12) {
          video.currentTime = targetTime;
        }
        drawCoverMedia(
          ctx,
          video,
          width,
          height,
          transform.scale,
          transform.translateXPercent,
          transform.translateYPercent
        );
      }
    } else {
      const img = getOrLoadImage(cache, v1Clip.sourceUrl);
      if (img) {
        drawCoverMedia(
          ctx,
          img,
          width,
          height,
          transform.scale,
          transform.translateXPercent,
          transform.translateYPercent
        );
      } else {
        const grad = ctx.createLinearGradient(0, 0, width, height);
        grad.addColorStop(0, '#161b26');
        grad.addColorStop(1, '#0b0d12');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }
    }
    ctx.restore();

    // Halation / warm bloom pass
    if (v1Clip.filterAdjustments.halation > 0) {
      const strength = (v1Clip.filterAdjustments.halation / 100) * 0.22;
      const rad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.38,
        width * 0.05,
        width * 0.5,
        height * 0.45,
        width * 0.68
      );
      rad.addColorStop(0, `rgba(255, 206, 138, ${strength.toFixed(3)})`);
      rad.addColorStop(1, 'rgba(255, 206, 138, 0)');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, width, height);
    }

    // Cel-outline soft warm edge framing
    if (v1Clip.filterAdjustments.celOutline > 0) {
      ctx.save();
      ctx.strokeStyle = `rgba(20, 16, 14, ${(v1Clip.filterAdjustments.celOutline / 100) * 0.35})`;
      ctx.lineWidth = Math.max(2, width * 0.003);
      ctx.strokeRect(0, 0, width, height);
      ctx.restore();
    }

    // Cinema vignette
    if (v1Clip.filterAdjustments.vignette > 0) {
      const vigAlpha = (v1Clip.filterAdjustments.vignette / 100) * 0.68;
      const vig = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        width * 0.28,
        width * 0.5,
        height * 0.5,
        width * 0.72
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, `rgba(0,0,0,${vigAlpha.toFixed(3)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);
    }

    // Subtle procedural film grain
    if (v1Clip.filterAdjustments.grain > 5) {
      const grainOpacity = (v1Clip.filterAdjustments.grain / 100) * 0.08;
      ctx.save();
      ctx.fillStyle = `rgba(255,255,255,${grainOpacity.toFixed(3)})`;
      const dots = Math.min(240, Math.round(width * 0.12));
      const seed = Math.floor(time * 24);
      for (let i = 0; i < dots; i++) {
        const rx = ((Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453) % 1 + 1) % 1;
        const ry = ((Math.sin(i * 93.9898 + seed * 19.133) * 24634.6345) % 1 + 1) % 1;
        ctx.fillRect(rx * width, ry * height, Math.max(1, width / 640), Math.max(1, width / 640));
      }
      ctx.restore();
    }
  } else {
    // Empty timeline region frame
    ctx.fillStyle = '#090b0f';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.font = `500 ${Math.round(height * 0.032)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('No active clip at playhead', width / 2, height / 2);
  }

  // Optional V2 Character Overlay Layer (PiP)
  if (v2Clip) {
    const pipW = width * 0.24;
    const pipH = (pipW * 9) / 16;
    const pipX = width - pipW - width * 0.035;
    const pipY = height * 0.05;
    const img = getOrLoadImage(cache, v2Clip.sourceUrl);
    if (img) {
      ctx.save();
      ctx.filter = buildCanvasFilterString(v2Clip.filterAdjustments);
      ctx.beginPath();
      ctx.roundRect(pipX, pipY, pipW, pipH, width * 0.01);
      ctx.clip();
      drawCoverMedia(ctx, img, pipW, pipH, 1.04, 0, 0);
      ctx.restore();

      ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
      ctx.lineWidth = Math.max(2, width * 0.002);
      ctx.beginPath();
      ctx.roundRect(pipX, pipY, pipW, pipH, width * 0.01);
      ctx.stroke();
    }
  }

  // Talking Character Lip-Sync / Voice Cadence Badge + Cinema Subtitles
  if (activeDialogueClip && activeDialogueClip.dialogueText && showSubtitles) {
    const speaker = characters.find((c) => c.id === activeDialogueClip.characterId);
    const padX = width * 0.04;
    const bottomY = height - height * 0.07;

    // Subtle bottom cinema scrim
    const scrim = ctx.createLinearGradient(0, height * 0.66, 0, height);
    scrim.addColorStop(0, 'rgba(5, 7, 10, 0)');
    scrim.addColorStop(1, 'rgba(5, 7, 10, 0.84)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, height * 0.66, width, height * 0.34);

    if (speaker) {
      const avatarSize = Math.round(height * 0.075);
      const avatarX = padX;
      const avatarY = bottomY - avatarSize - height * 0.045;
      const avatarImg = getOrLoadImage(cache, speaker.avatarUrl);

      // Voice cadence pulse amplitude
      const pulse = 0.5 + 0.5 * Math.sin(time * 18);

      ctx.save();
      if (avatarImg) {
        ctx.beginPath();
        ctx.arc(
          avatarX + avatarSize / 2,
          avatarY + avatarSize / 2,
          avatarSize / 2,
          0,
          Math.PI * 2
        );
        ctx.clip();
        ctx.drawImage(avatarImg, avatarX, avatarY, avatarSize, avatarSize);
      }
      ctx.restore();

      // Active speaking ring
      ctx.save();
      ctx.strokeStyle = `rgba(245, 158, 11, ${(0.55 + pulse * 0.45).toFixed(2)})`;
      ctx.lineWidth = Math.max(2, width * 0.0022);
      ctx.beginPath();
      ctx.arc(
        avatarX + avatarSize / 2,
        avatarY + avatarSize / 2,
        avatarSize / 2 + 2,
        0,
        Math.PI * 2
      );
      ctx.stroke();

      // Speaker label + animated voice equalizer bars
      const textX = avatarX + avatarSize + width * 0.015;
      ctx.fillStyle = '#F59E0B';
      ctx.font = `600 ${Math.round(height * 0.025)}px "Outfit", sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(
        `${speaker.name} · ${speaker.style === 'ghibli' ? 'Ghibli Cast' : 'Realistic Avatar'}`,
        textX,
        avatarY + avatarSize * 0.42
      );

      // Animated audio-reactive mouth/waveform bars
      const barCount = 10;
      const barW = Math.max(2, width * 0.003);
      const gap = Math.max(2, width * 0.003);
      for (let b = 0; b < barCount; b++) {
        const wave = 0.25 + 0.75 * Math.abs(Math.sin(time * 14 + b * 0.8));
        const barH = Math.max(3, height * 0.022 * wave);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.fillRect(
          textX + b * (barW + gap),
          avatarY + avatarSize * 0.78 - barH,
          barW,
          barH
        );
      }
      ctx.restore();
    }

    // Wrapped dialogue subtitle line
    ctx.save();
    const fontSize = Math.round(height * 0.036);
    ctx.font = `500 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#F8FAFC';
    const maxLineWidth = width - padX * 2;
    const words = activeDialogueClip.dialogueText.split(' ');
    const lines: string[] = [];
    let currentLine = '';

    for (const word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(testLine).width > maxLineWidth && currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine) lines.push(currentLine);

    const lineHeight = fontSize * 1.3;
    const startY = bottomY - (lines.length - 1) * lineHeight;
    lines.forEach((line, idx) => {
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = Math.max(4, width * 0.006);
      ctx.fillText(line, padX, startY + idx * lineHeight);
    });
    ctx.restore();
  }

  ctx.restore();
}

export async function exportTimelineVideo(
  clips: TimelineClip[],
  tracks: TimelineTrack[],
  characters: CharacterProfile[],
  settings: ExportSettings,
  dimensions: { width: number; height: number },
  onProgress: (progress: number, stage: string) => void
): Promise<Blob> {
  const duration = Math.max(1, getProjectDuration(clips));
  const canvas = document.createElement('canvas');
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable for export.');

  const cache = createMediaCache();
  onProgress(6, 'Preloading media assets & character layers');
  await preloadProjectMedia(cache, clips, characters);

  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
    ? 'video/webm;codecs=vp9,opus'
    : MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm;codecs=vp8,opus'
      : 'video/webm';

  const stream = canvas.captureStream(settings.fps);

  // Mix active audio buffers if available
  let audioCtx: AudioContext | null = null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
      const dest = audioCtx.createMediaStreamDestination();
      const audioClips = clips.filter(
        (c) => (c.dialogueAudioUrl || (c.mediaType === 'audio' && c.sourceUrl)) && c.volume > 0
      );

      for (const aClip of audioClips) {
        const srcUrl = aClip.dialogueAudioUrl || aClip.sourceUrl;
        if (!srcUrl) continue;
        try {
          const res = await fetch(srcUrl);
          const arrBuf = await res.arrayBuffer();
          const decoded = await audioCtx.decodeAudioData(arrBuf);
          const source = audioCtx.createBufferSource();
          source.buffer = decoded;
          const gain = audioCtx.createGain();
          gain.gain.value = aClip.volume;
          source.connect(gain);
          gain.connect(dest);
          source.start(audioCtx.currentTime + aClip.startTime, 0, aClip.duration);
        } catch {
          // Skip undecodable external clip
        }
      }
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    }
  } catch {
    // Proceed video-only if audio mixer unavailable
  }

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: settings.bitrateMbps * 1_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopped = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      audioCtx?.close().catch(() => {});
      resolve(new Blob(chunks, { type: mimeType }));
    };
    recorder.onerror = (e) => {
      audioCtx?.close().catch(() => {});
      reject(e);
    };
  });

  recorder.start(250);

  // Step through timeline frames cleanly (accelerated 2x frame cadence for responsive 4K mastering)
  const stepSeconds = 1 / Math.min(settings.fps, 24);
  const frameDelayMs = 24;
  let currentTime = 0;

  while (currentTime <= duration) {
    renderTimelineFrame({
      ctx,
      width: dimensions.width,
      height: dimensions.height,
      time: currentTime,
      clips,
      tracks,
      characters,
      cache,
      showSubtitles: settings.includeSubtitles,
      isPlaying: true,
    });

    const pct = Math.min(92, Math.round(10 + (currentTime / duration) * 82));
    onProgress(pct, `Compositing ${dimensions.width}×${dimensions.height} · ${currentTime.toFixed(1)}s / ${duration.toFixed(1)}s`);
    currentTime += stepSeconds;
    await new Promise((r) => setTimeout(r, frameDelayMs));
  }

  onProgress(95, 'Finalizing WebM stream');
  recorder.stop();
  return stopped;
}
