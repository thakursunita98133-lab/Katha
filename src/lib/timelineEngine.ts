import {
  CameraMotion,
  ExportResolution,
  TimelineClip,
  TimelineTrack,
} from '../types/studio';

export const DEFAULT_FPS = 24;
export const MIN_CLIP_DURATION = 0.5;

export function formatTimecode(seconds: number, fps = DEFAULT_FPS): string {
  const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalFrames = Math.round(safeSeconds * fps);
  const frames = totalFrames % fps;
  const totalWholeSeconds = Math.floor(totalFrames / fps);
  const secs = totalWholeSeconds % 60;
  const mins = Math.floor(totalWholeSeconds / 60) % 60;
  const hours = Math.floor(totalWholeSeconds / 3600);

  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

export function formatShortSeconds(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function getProjectDuration(clips: TimelineClip[]): number {
  if (clips.length === 0) return 0;
  return clips.reduce(
    (max, clip) => Math.max(max, clip.startTime + clip.duration),
    0
  );
}

export function getActiveClipsAtTime(
  clips: TimelineClip[],
  tracks: TimelineTrack[],
  time: number
): TimelineClip[] {
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  return clips.filter((clip) => {
    const track = trackMap.get(clip.trackId);
    if (track && !track.visible) return false;
    return time >= clip.startTime && time < clip.startTime + clip.duration;
  });
}

export function splitClipAtTime(
  clips: TimelineClip[],
  clipId: string,
  splitTime: number,
  generateId: () => string = () =>
    `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
): TimelineClip[] {
  const target = clips.find((c) => c.id === clipId);
  if (!target) return clips;

  const relativeOffset = splitTime - target.startTime;
  if (
    relativeOffset < MIN_CLIP_DURATION ||
    target.duration - relativeOffset < MIN_CLIP_DURATION
  ) {
    return clips;
  }

  const ratio = relativeOffset / target.duration;
  const firstDuration = Number(relativeOffset.toFixed(3));
  const secondDuration = Number((target.duration - firstDuration).toFixed(3));

  let firstDialogue = target.dialogueText;
  let secondDialogue = target.dialogueText;
  if (target.dialogueText && target.dialogueText.trim().length > 0) {
    const words = target.dialogueText.trim().split(/\s+/);
    const splitWordIdx = Math.max(1, Math.round(words.length * ratio));
    firstDialogue = words.slice(0, splitWordIdx).join(' ');
    secondDialogue = words.slice(splitWordIdx).join(' ');
  }

  const leftClip: TimelineClip = {
    ...target,
    duration: firstDuration,
    dialogueText: firstDialogue,
  };

  const rightClip: TimelineClip = {
    ...target,
    id: generateId(),
    title: `${target.title} (Part 2)`,
    startTime: Number((target.startTime + firstDuration).toFixed(3)),
    duration: secondDuration,
    mediaOffset: Number((target.mediaOffset + firstDuration).toFixed(3)),
    transitionIn: 'cut',
    dialogueText: secondDialogue,
  };

  return clips.flatMap((c) => (c.id === clipId ? [leftClip, rightClip] : [c]));
}

export function trimClipEdge(
  clip: TimelineClip,
  edge: 'left' | 'right',
  deltaSeconds: number,
  minDuration = MIN_CLIP_DURATION
): TimelineClip {
  if (edge === 'right') {
    const nextDuration = Math.max(
      minDuration,
      Number((clip.duration + deltaSeconds).toFixed(3))
    );
    return { ...clip, duration: nextDuration };
  }

  // Left edge trim adjusts startTime, duration, and mediaOffset inversely
  const maxDelta = clip.duration - minDuration;
  const clampedDelta = Math.min(maxDelta, Math.max(-clip.startTime, deltaSeconds));
  const nextStart = Math.max(0, Number((clip.startTime + clampedDelta).toFixed(3)));
  const actualDelta = nextStart - clip.startTime;
  const nextDuration = Math.max(
    minDuration,
    Number((clip.duration - actualDelta).toFixed(3))
  );
  const nextMediaOffset = Math.max(
    0,
    Number((clip.mediaOffset + actualDelta).toFixed(3))
  );

  return {
    ...clip,
    startTime: nextStart,
    duration: nextDuration,
    mediaOffset: nextMediaOffset,
  };
}

export function snapTimeToTargets(
  candidateTime: number,
  targets: number[],
  thresholdSeconds = 0.2
): number {
  let closest = candidateTime;
  let minDiff = thresholdSeconds;

  for (const target of targets) {
    const diff = Math.abs(candidateTime - target);
    if (diff <= minDiff) {
      minDiff = diff;
      closest = target;
    }
  }
  return Math.max(0, Number(closest.toFixed(3)));
}

export function moveClipWithSnap(
  clips: TimelineClip[],
  clipId: string,
  proposedStartTime: number,
  targetTrackId: string,
  playheadTime: number,
  enableSnap = true,
  snapThreshold = 0.2
): TimelineClip[] {
  const moving = clips.find((c) => c.id === clipId);
  if (!moving) return clips;

  let nextStart = Math.max(0, proposedStartTime);
  if (enableSnap) {
    const snapTargets = [0, playheadTime];
    for (const c of clips) {
      if (c.id === clipId) continue;
      snapTargets.push(c.startTime, c.startTime + c.duration);
    }
    const snappedHead = snapTimeToTargets(nextStart, snapTargets, snapThreshold);
    const tailTime = nextStart + moving.duration;
    const snappedTailEnd = snapTimeToTargets(tailTime, snapTargets, snapThreshold);
    const headSnapped = snappedHead !== nextStart;
    const tailSnapped = snappedTailEnd !== tailTime && snappedTailEnd - moving.duration >= 0;

    if (headSnapped && tailSnapped) {
      const headDist = Math.abs(snappedHead - nextStart);
      const tailDist = Math.abs(snappedTailEnd - tailTime);
      nextStart = headDist <= tailDist ? snappedHead : snappedTailEnd - moving.duration;
    } else if (headSnapped) {
      nextStart = snappedHead;
    } else if (tailSnapped) {
      nextStart = snappedTailEnd - moving.duration;
    }
  }

  return clips.map((c) =>
    c.id === clipId
      ? {
          ...c,
          startTime: Number(Math.max(0, nextStart).toFixed(3)),
          trackId: targetTrackId,
        }
      : c
  );
}

export interface CameraTransform {
  scale: number;
  translateXPercent: number;
  translateYPercent: number;
}

export function computeCameraTransform(
  motion: CameraMotion,
  progress: number
): CameraTransform {
  const t = Math.max(0, Math.min(1, progress));
  // Smooth ease-in-out
  const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

  switch (motion) {
    case 'dolly-in':
      return {
        scale: 1 + 0.14 * eased,
        translateXPercent: 0,
        translateYPercent: -1.5 * eased,
      };
    case 'dolly-out':
      return {
        scale: 1.14 - 0.14 * eased,
        translateXPercent: 0,
        translateYPercent: 0,
      };
    case 'pan-left':
      return {
        scale: 1.1,
        translateXPercent: 3.5 - 7 * eased,
        translateYPercent: 0,
      };
    case 'pan-right':
      return {
        scale: 1.1,
        translateXPercent: -3.5 + 7 * eased,
        translateYPercent: 0,
      };
    case 'crane-up':
      return {
        scale: 1.1,
        translateXPercent: 0,
        translateYPercent: 3.5 - 7 * eased,
      };
    case 'handheld':
      return {
        scale: 1.06,
        translateXPercent: Math.sin(t * Math.PI * 4) * 1.1,
        translateYPercent: Math.cos(t * Math.PI * 3) * 0.9,
      };
    case 'static':
    default:
      return { scale: 1, translateXPercent: 0, translateYPercent: 0 };
  }
}

export function calculateExportDimensions(resolution: ExportResolution): {
  width: number;
  height: number;
  label: string;
} {
  switch (resolution) {
    case '4k':
      return { width: 3840, height: 2160, label: '4K UHD (3840×2160)' };
    case '2k':
      return { width: 2560, height: 1440, label: '2K QHD (2560×1440)' };
    case 'vertical-4k':
      return { width: 2160, height: 3840, label: '4K Vertical (2160×3840)' };
    case '1080p':
    default:
      return { width: 1920, height: 1080, label: '1080p Full HD (1920×1080)' };
  }
}

export function computeTrackTimeToPixels(
  seconds: number,
  pixelsPerSecond: number
): number {
  return Math.max(0, seconds * pixelsPerSecond);
}

export function computePixelsToTrackTime(
  pixels: number,
  pixelsPerSecond: number
): number {
  if (pixelsPerSecond <= 0) return 0;
  return Math.max(0, Number((pixels / pixelsPerSecond).toFixed(3)));
}

export function computeRulerStepSeconds(pixelsPerSecond: number): number {
  if (pixelsPerSecond >= 70) return 1;
  if (pixelsPerSecond >= 42) return 2;
  if (pixelsPerSecond >= 20) return 5;
  if (pixelsPerSecond >= 10) return 10;
  if (pixelsPerSecond >= 5) return 30;
  return 60;
}

export function scaleShotsToDuration<T extends { durationSeconds: number }>(
  shots: T[],
  targetDurationSeconds: number
): T[] {
  if (shots.length === 0) return [];
  const safeTarget = Math.max(
    shots.length * MIN_CLIP_DURATION,
    Number.isFinite(targetDurationSeconds) ? targetDurationSeconds : 15
  );
  const currentTotal = shots.reduce(
    (sum, s) => sum + Math.max(MIN_CLIP_DURATION, s.durationSeconds || 1),
    0
  );
  if (currentTotal <= 0) return shots;

  const factor = safeTarget / currentTotal;
  const scaled = shots.map((s) => ({
    ...s,
    durationSeconds: Math.max(
      MIN_CLIP_DURATION,
      Number((Math.max(MIN_CLIP_DURATION, s.durationSeconds || 1) * factor).toFixed(1))
    ),
  }));

  // Adjust last shot slightly so sum matches targetDurationSeconds cleanly
  const sumWithoutLast = scaled
    .slice(0, -1)
    .reduce((acc, s) => acc + s.durationSeconds, 0);
  const lastIdx = scaled.length - 1;
  scaled[lastIdx] = {
    ...scaled[lastIdx],
    durationSeconds: Math.max(
      MIN_CLIP_DURATION,
      Number((safeTarget - sumWithoutLast).toFixed(1))
    ),
  };
  return scaled;
}

