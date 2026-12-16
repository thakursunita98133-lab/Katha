import React, { useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  Magnet,
  MousePointer2,
  Scissors,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computePixelsToTrackTime,
  computeRulerStepSeconds,
  computeTrackTimeToPixels,
  formatShortSeconds,
} from '../lib/timelineEngine';
import { TimelineClip, TimelineTrack } from '../types/studio';

export type TimelineTool = 'select' | 'razor';

interface TimelineEditorProps {
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  selectedClipId: string | null;
  playheadTime: number;
  duration: number;
  pixelsPerSecond: number;
  snapEnabled: boolean;
  activeTool: TimelineTool;
  onSelectClip: (clipId: string | null) => void;
  onSeek: (time: number) => void;
  onMoveClip: (clipId: string, newStartTime: number, targetTrackId: string) => void;
  onTrimClip: (clipId: string, edge: 'left' | 'right', deltaSeconds: number) => void;
  onSplitClipAt: (clipId: string, splitTime: number) => void;
  onDeleteClip: (clipId: string) => void;
  onToggleTrackFlag: (trackId: string, flag: 'muted' | 'locked' | 'visible') => void;
  onZoomChange: (pps: number) => void;
  onToggleSnap: () => void;
  onToolChange: (tool: TimelineTool) => void;
}

export const TimelineEditor: React.FC<TimelineEditorProps> = ({
  tracks,
  clips,
  selectedClipId,
  playheadTime,
  duration,
  pixelsPerSecond,
  snapEnabled,
  activeTool,
  onSelectClip,
  onSeek,
  onMoveClip,
  onTrimClip,
  onSplitClipAt,
  onDeleteClip,
  onToggleTrackFlag,
  onZoomChange,
  onToggleSnap,
  onToolChange,
}) => {
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const [dragInfo, setDragInfo] = useState<{
    clipId: string;
    mode: 'move' | 'trim-left' | 'trim-right';
    startX: number;
    origStart: number;
    origTrackId: string;
  } | null>(null);

  const totalTimelineSeconds = Math.max(30, Math.ceil(duration + 8));
  const trackWidthPx = computeTrackTimeToPixels(totalTimelineSeconds, pixelsPerSecond);
  const playheadPx = computeTrackTimeToPixels(playheadTime, pixelsPerSecond);

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const updateFromClientX = (clientX: number) => {
      const x = Math.max(0, clientX - rect.left);
      onSeek(computePixelsToTrackTime(x, pixelsPerSecond));
    };
    updateFromClientX(e.clientX);

    const onMove = (ev: PointerEvent) => updateFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startClipDrag = (
    e: React.PointerEvent,
    clip: TimelineClip,
    mode: 'move' | 'trim-left' | 'trim-right'
  ) => {
    e.stopPropagation();
    const track = tracks.find((t) => t.id === clip.trackId);
    if (track?.locked) return;

    if (activeTool === 'razor' && mode === 'move') {
      const rect = e.currentTarget.parentElement?.getBoundingClientRect();
      if (rect) {
        const localX = e.clientX - rect.left;
        const clickTime = computePixelsToTrackTime(localX, pixelsPerSecond);
        onSplitClipAt(clip.id, clickTime);
      }
      return;
    }

    onSelectClip(clip.id);
    const startX = e.clientX;
    let lastX = startX;
    setDragInfo({
      clipId: clip.id,
      mode,
      startX,
      origStart: clip.startTime,
      origTrackId: clip.trackId,
    });

    const onMove = (ev: PointerEvent) => {
      const dxTotal = ev.clientX - startX;
      const dxStep = ev.clientX - lastX;
      lastX = ev.clientX;

      if (mode === 'move') {
        const deltaSec = dxTotal / pixelsPerSecond;
        onMoveClip(clip.id, Math.max(0, clip.startTime + deltaSec), clip.trackId);
      } else if (mode === 'trim-left') {
        const stepSec = dxStep / pixelsPerSecond;
        onTrimClip(clip.id, 'left', stepSec);
      } else if (mode === 'trim-right') {
        const stepSec = dxStep / pixelsPerSecond;
        onTrimClip(clip.id, 'right', stepSec);
      }
    };

    const onUp = () => {
      setDragInfo(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Generate ruler seconds ticks scaled cleanly for any timeline duration
  const stepSeconds = computeRulerStepSeconds(pixelsPerSecond);
  const ticks: number[] = [];
  for (let s = 0; s <= totalTimelineSeconds; s += stepSeconds) {
    ticks.push(s);
  }

  return (
    <section
      aria-label="Multi-track timeline"
      className="h-[268px] shrink-0 border-t border-white/[0.08] bg-[#0D0F14] flex flex-col select-none"
    >
      {/* Timeline Toolbar */}
      <div className="h-10 shrink-0 px-3 border-b border-white/[0.08] bg-[#11131A] flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5">
          <div className="flex items-center bg-[#181B24] rounded-md p-0.5 border border-white/[0.08]">
            <button
              type="button"
              onClick={() => onToolChange('select')}
              aria-label="Select and move tool"
              title="Select & Move (V)"
              className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                activeTool === 'select'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              <span>Select</span>
            </button>
            <button
              type="button"
              onClick={() => onToolChange('razor')}
              aria-label="Razor split tool"
              title="Razor Tool — Click clip to split"
              className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                activeTool === 'razor'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Razor</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (selectedClipId) onSplitClipAt(selectedClipId, playheadTime);
            }}
            disabled={!selectedClipId}
            className="px-2.5 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-35 disabled:pointer-events-none flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Scissors className="w-3.5 h-3.5 text-amber-400" />
            <span>Split at Playhead</span>
          </button>

          <button
            type="button"
            onClick={onToggleSnap}
            aria-pressed={snapEnabled}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              snapEnabled
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>Snap</span>
          </button>

          {selectedClipId && (
            <button
              type="button"
              onClick={() => onDeleteClip(selectedClipId)}
              aria-label="Delete selected clip"
              className="px-2.5 py-1 rounded-md text-xs font-medium text-rose-300 hover:text-rose-200 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 flex items-center gap-1 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap">
            {clips.length} clips · {formatShortSeconds(duration)}
          </span>
          <div className="flex items-center gap-1.5 border-l border-white/[0.08] pl-3">
            <button
              type="button"
              onClick={() =>
                onZoomChange(
                  Math.max(4, Math.min(120, Math.floor(820 / Math.max(10, duration))))
                )
              }
              title="Fit entire video in view"
              className="px-2 py-0.5 rounded text-[11px] font-medium text-slate-300 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] whitespace-nowrap"
            >
              Fit
            </button>
            <button
              type="button"
              onClick={() => onZoomChange(Math.max(4, pixelsPerSecond - 10))}
              aria-label="Zoom out timeline"
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/[0.06]"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={4}
              max={120}
              value={pixelsPerSecond}
              onChange={(e) => onZoomChange(Number(e.target.value))}
              aria-label="Timeline zoom"
              className="w-24 accent-amber-500 h-1 bg-white/10 rounded-lg cursor-pointer"
            />
            <button
              type="button"
              onClick={() => onZoomChange(Math.min(120, pixelsPerSecond + 10))}
              aria-label="Zoom in timeline"
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/[0.06]"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Track Grid */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Track Headers */}
        <div className="w-[168px] shrink-0 border-r border-white/[0.08] bg-[#101218] flex flex-col">
          <div className="h-7 shrink-0 border-b border-white/[0.08] px-3 flex items-center text-[11px] font-medium text-slate-500">
            Tracks
          </div>
          <div className="flex-1 overflow-hidden divide-y divide-white/[0.06]">
            {tracks.map((track) => (
              <div
                key={track.id}
                className="h-12 px-2.5 flex items-center justify-between gap-1"
              >
                <span className="text-xs font-medium text-slate-200 truncate">
                  {track.name}
                </span>
                <div className="flex items-center gap-0.5 shrink-0">
                  {(track.type === 'video' || track.type === 'overlay') && (
                    <button
                      type="button"
                      onClick={() => onToggleTrackFlag(track.id, 'visible')}
                      aria-label={`Toggle visibility for ${track.name}`}
                      className="p-1 rounded text-slate-400 hover:text-slate-100"
                    >
                      {track.visible ? (
                        <Eye className="w-3 h-3" />
                      ) : (
                        <EyeOff className="w-3 h-3 text-slate-600" />
                      )}
                    </button>
                  )}
                  {(track.type === 'dialogue' || track.type === 'audio') && (
                    <button
                      type="button"
                      onClick={() => onToggleTrackFlag(track.id, 'muted')}
                      aria-label={`Toggle mute for ${track.name}`}
                      className="p-1 rounded text-slate-400 hover:text-slate-100"
                    >
                      {track.muted ? (
                        <VolumeX className="w-3 h-3 text-rose-400" />
                      ) : (
                        <Volume2 className="w-3 h-3" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onToggleTrackFlag(track.id, 'locked')}
                    aria-label={`Toggle lock for ${track.name}`}
                    className="p-1 rounded text-slate-400 hover:text-slate-100"
                  >
                    {track.locked ? (
                      <Lock className="w-3 h-3 text-amber-400" />
                    ) : (
                      <Unlock className="w-3 h-3" />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Scrollable Ruler + Lanes */}
        <div
          ref={scrollAreaRef}
          className="flex-1 overflow-x-auto overflow-y-hidden relative bg-[#0B0D11]"
        >
          <div style={{ width: `${trackWidthPx}px` }} className="relative h-full flex flex-col">
            {/* Time Ruler */}
            <div
              onPointerDown={handleRulerPointerDown}
              role="slider"
              aria-label="Timeline ruler scrubber"
              aria-valuemin={0}
              aria-valuemax={totalTimelineSeconds}
              aria-valuenow={Math.round(playheadTime)}
              tabIndex={0}
              className="h-7 shrink-0 border-b border-white/[0.08] bg-[#12151C] relative cursor-ew-resize"
            >
              {ticks.map((sec) => {
                const left = computeTrackTimeToPixels(sec, pixelsPerSecond);
                return (
                  <div
                    key={sec}
                    style={{ left: `${left}px` }}
                    className="absolute top-0 bottom-0 border-l border-white/[0.12] pl-1 flex items-center text-[10px] font-mono tabular-nums text-slate-400 pointer-events-none"
                  >
                    {sec}s
                  </div>
                );
              })}
            </div>

            {/* Track Lanes */}
            <div
              className={`flex-1 divide-y divide-white/[0.06] relative ${
                activeTool === 'razor' ? 'cursor-crosshair' : ''
              }`}
              data-testid="timeline-lanes"
            >
              {tracks.map((track) => {
                const laneClips = clips.filter((c) => c.trackId === track.id);
                const isAudioLane = track.type === 'dialogue' || track.type === 'audio';
                return (
                  <div
                    key={track.id}
                    className={`h-12 relative ${
                      track.locked ? 'opacity-65' : ''
                    }`}
                  >
                    {laneClips.map((clip) => {
                      const left = computeTrackTimeToPixels(
                        clip.startTime,
                        pixelsPerSecond
                      );
                      const width = Math.max(
                        24,
                        computeTrackTimeToPixels(clip.duration, pixelsPerSecond)
                      );
                      const isSelected = clip.id === selectedClipId;
                      const isDragging = dragInfo?.clipId === clip.id;

                      const clipTone =
                        track.type === 'video'
                          ? 'bg-[#1A2638] border-sky-500/40'
                          : track.type === 'overlay'
                            ? 'bg-[#262038] border-violet-400/40'
                            : track.type === 'dialogue'
                              ? 'bg-[#152923] border-emerald-500/40'
                              : 'bg-[#282115] border-amber-500/40';

                      return (
                        <div
                          key={clip.id}
                          style={{ left: `${left}px`, width: `${width}px` }}
                          onPointerDown={(e) => startClipDrag(e, clip, 'move')}
                          data-testid={`timeline-clip-${clip.id}`}
                          className={`absolute top-1 bottom-1 rounded-md border overflow-hidden flex items-center group transition-shadow ${clipTone} ${
                            isSelected
                              ? 'ring-2 ring-amber-400 border-amber-400 z-10'
                              : 'hover:border-white/40'
                          } ${isDragging ? 'opacity-85' : ''}`}
                        >
                          {/* Left Trim Handle */}
                          <div
                            onPointerDown={(e) => startClipDrag(e, clip, 'trim-left')}
                            title="Drag to trim in-point"
                            className="w-1.5 h-full shrink-0 cursor-ew-resize bg-white/0 hover:bg-amber-400/70 transition-colors z-20"
                          />

                          {/* Thumbnail or Audio Waveform */}
                          {!isAudioLane && clip.sourceUrl && clip.mediaType === 'image' && (
                            <img
                              src={clip.sourceUrl}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="h-full w-10 object-cover shrink-0 opacity-80 pointer-events-none"
                            />
                          )}

                          <div className="flex-1 min-w-0 px-1.5 flex flex-col justify-center overflow-hidden pointer-events-none">
                            <span className="text-[11px] font-medium text-slate-100 truncate">
                              {clip.title}
                            </span>
                            {isAudioLane && clip.waveform && clip.waveform.length > 0 ? (
                              <svg
                                viewBox={`0 0 ${clip.waveform.length * 4} 20`}
                                preserveAspectRatio="none"
                                className="w-full h-3.5 mt-0.5 opacity-80"
                                aria-hidden="true"
                              >
                                {clip.waveform.map((peak, idx) => {
                                  const h = Math.max(2, Math.round(peak * 18));
                                  return (
                                    <rect
                                      key={idx}
                                      x={idx * 4}
                                      y={20 - h}
                                      width={2.5}
                                      height={h}
                                      rx={0.5}
                                      fill={track.type === 'dialogue' ? '#34D399' : '#FBBF24'}
                                    />
                                  );
                                })}
                              </svg>
                            ) : (
                              <span className="text-[10px] font-mono tabular-nums text-slate-400 truncate">
                                {clip.duration.toFixed(1)}s · {clip.cameraMotion}
                              </span>
                            )}
                          </div>

                          {/* Right Trim Handle */}
                          <div
                            onPointerDown={(e) => startClipDrag(e, clip, 'trim-right')}
                            title="Drag to trim out-point"
                            className="w-1.5 h-full shrink-0 cursor-ew-resize bg-white/0 hover:bg-amber-400/70 transition-colors z-20"
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {/* Playhead Needle */}
            <div
              style={{ left: `${playheadPx}px` }}
              className="absolute top-0 bottom-0 w-px bg-amber-400 pointer-events-none z-30"
            >
              <div className="w-2.5 h-2.5 -ml-[4.5px] bg-amber-400 rotate-45 translate-y-1" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
