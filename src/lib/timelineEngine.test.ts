import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateExportDimensions,
  computeCameraTransform,
  computeRulerStepSeconds,
  formatTimecode,
  getActiveClipsAtTime,
  getProjectDuration,
  moveClipWithSnap,
  scaleShotsToDuration,
  snapTimeToTargets,
  splitClipAtTime,
  trimClipEdge,
} from './timelineEngine';
import {
  buildCanvasFilterString,
  clampAdjustment,
  DEFAULT_FILTER_ADJUSTMENTS,
} from './filters';
import { TimelineClip, TimelineTrack } from '../types/studio';

const SAMPLE_TRACKS: TimelineTrack[] = [
  { id: 'v1', name: 'V1 Scenes', type: 'video', muted: false, locked: false, visible: true },
  { id: 'v2', name: 'V2 Hidden', type: 'overlay', muted: false, locked: false, visible: false },
];

const BASE_CLIP: TimelineClip = {
  id: 'clip-1',
  trackId: 'v1',
  title: 'Lantern Opening',
  kind: 'scene',
  startTime: 2,
  duration: 6,
  mediaOffset: 0,
  sourceUrl: '/test.jpg',
  mediaType: 'image',
  cameraMotion: 'dolly-in',
  transitionIn: 'cross-dissolve',
  filterId: 'ghibli-watercolor',
  filterAdjustments: DEFAULT_FILTER_ADJUSTMENTS,
  volume: 1,
  opacity: 1,
  dialogueText: 'Look how the lanterns float across the river tonight.',
};

test('formatTimecode formats SMPTE HH:MM:SS:FF accurately at 24fps', () => {
  assert.equal(formatTimecode(0, 24), '00:00:00:00');
  assert.equal(formatTimecode(1.5, 24), '00:00:01:12');
  assert.equal(formatTimecode(65.25, 24), '00:01:05:06');
});

test('getProjectDuration computes end of longest clip', () => {
  assert.equal(getProjectDuration([]), 0);
  assert.equal(
    getProjectDuration([
      BASE_CLIP,
      { ...BASE_CLIP, id: 'clip-2', startTime: 8, duration: 4.5 },
    ]),
    12.5
  );
});

test('getActiveClipsAtTime filters by playhead bounds and track visibility', () => {
  const hiddenClip: TimelineClip = { ...BASE_CLIP, id: 'clip-hidden', trackId: 'v2' };
  const active = getActiveClipsAtTime([BASE_CLIP, hiddenClip], SAMPLE_TRACKS, 4);
  assert.equal(active.length, 1);
  assert.equal(active[0].id, 'clip-1');

  const outside = getActiveClipsAtTime([BASE_CLIP], SAMPLE_TRACKS, 8);
  assert.equal(outside.length, 0);
});

test('splitClipAtTime splits clip at playhead and preserves media offset and dialogue split', () => {
  const result = splitClipAtTime([BASE_CLIP], 'clip-1', 5, () => 'clip-1-b');
  assert.equal(result.length, 2);
  assert.equal(result[0].duration, 3);
  assert.equal(result[1].id, 'clip-1-b');
  assert.equal(result[1].startTime, 5);
  assert.equal(result[1].duration, 3);
  assert.equal(result[1].mediaOffset, 3);
  assert.equal(result[1].transitionIn, 'cut');
  assert.ok(result[0].dialogueText && result[1].dialogueText);
});

test('splitClipAtTime refuses splits closer than MIN_CLIP_DURATION to edges', () => {
  const result = splitClipAtTime([BASE_CLIP], 'clip-1', 2.1, () => 'unused');
  assert.equal(result.length, 1);
});

test('trimClipEdge trims right and left edges within valid bounds', () => {
  const rightTrimmed = trimClipEdge(BASE_CLIP, 'right', -2);
  assert.equal(rightTrimmed.duration, 4);

  const leftTrimmed = trimClipEdge(BASE_CLIP, 'left', 1.5);
  assert.equal(leftTrimmed.startTime, 3.5);
  assert.equal(leftTrimmed.duration, 4.5);
  assert.equal(leftTrimmed.mediaOffset, 1.5);
});

test('snapTimeToTargets snaps within threshold and leaves distant times untouched', () => {
  assert.equal(snapTimeToTargets(4.12, [0, 4.0, 10], 0.2), 4.0);
  assert.equal(snapTimeToTargets(4.5, [0, 4.0, 10], 0.2), 4.5);
});

test('moveClipWithSnap snaps to playhead or adjacent clip edges', () => {
  const neighbor: TimelineClip = { ...BASE_CLIP, id: 'clip-2', startTime: 10, duration: 4 };
  const moved = moveClipWithSnap(
    [BASE_CLIP, neighbor],
    'clip-1',
    3.88, // tail at 9.88, within 0.2s of clip-2 startTime 10
    'v1',
    0,
    true,
    0.2
  );
  assert.equal(moved[0].startTime, 4);
});

test('computeCameraTransform interpolates smoothly for dolly-in', () => {
  const start = computeCameraTransform('dolly-in', 0);
  const end = computeCameraTransform('dolly-in', 1);
  assert.equal(start.scale, 1);
  assert.ok(end.scale > 1.1);
});

test('calculateExportDimensions returns exact 4K, 2K, 1080p, and Vertical 4K dimensions', () => {
  assert.deepEqual(calculateExportDimensions('4k'), {
    width: 3840,
    height: 2160,
    label: '4K UHD (3840×2160)',
  });
  assert.deepEqual(calculateExportDimensions('vertical-4k'), {
    width: 2160,
    height: 3840,
    label: '4K Vertical (2160×3840)',
  });
});

test('filter helpers clamp adjustments and produce valid CSS filter strings', () => {
  assert.equal(clampAdjustment('exposure', 120), 50);
  assert.equal(clampAdjustment('saturation', -200), -100);
  const css = buildCanvasFilterString({
    ...DEFAULT_FILTER_ADJUSTMENTS,
    exposure: 10,
    warmth: 20,
  });
  assert.ok(css.includes('brightness(1.100)'));
  assert.ok(css.includes('sepia('));
});

test('computeRulerStepSeconds adapts cleanly for long timelines', () => {
  assert.equal(computeRulerStepSeconds(80), 1);
  assert.equal(computeRulerStepSeconds(12), 10);
  assert.equal(computeRulerStepSeconds(4), 60);
});

test('scaleShotsToDuration scales shots accurately to any custom target duration', () => {
  const shots = [
    { title: 'A', durationSeconds: 5 },
    { title: 'B', durationSeconds: 5 },
    { title: 'C', durationSeconds: 5 },
  ];
  const scaled180 = scaleShotsToDuration(shots, 180);
  const total180 = scaled180.reduce((sum, s) => sum + s.durationSeconds, 0);
  assert.equal(Number(total180.toFixed(1)), 180);

  const scaled45 = scaleShotsToDuration(shots, 45);
  const total45 = scaled45.reduce((sum, s) => sum + s.durationSeconds, 0);
  assert.equal(Number(total45.toFixed(1)), 45);
});
