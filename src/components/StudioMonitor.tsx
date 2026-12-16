import React, { useEffect, useRef } from 'react';
import {
  Captions,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  createMediaCache,
  preloadProjectMedia,
  renderTimelineFrame,
} from '../lib/canvasRenderer';
import { formatTimecode } from '../lib/timelineEngine';
import {
  AspectRatio,
  CharacterProfile,
  TimelineClip,
  TimelineTrack,
} from '../types/studio';

interface StudioMonitorProps {
  clips: TimelineClip[];
  tracks: TimelineTrack[];
  characters: CharacterProfile[];
  playheadTime: number;
  duration: number;
  isPlaying: boolean;
  aspectRatio: AspectRatio;
  showSubtitles: boolean;
  isMuted: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onStepFrame: (direction: -1 | 1) => void;
  onToggleAspectRatio: (ratio: AspectRatio) => void;
  onToggleSubtitles: () => void;
  onToggleMute: () => void;
}

export const StudioMonitor: React.FC<StudioMonitorProps> = ({
  clips,
  tracks,
  characters,
  playheadTime,
  duration,
  isPlaying,
  aspectRatio,
  showSubtitles,
  isMuted,
  onTogglePlay,
  onSeek,
  onStepFrame,
  onToggleAspectRatio,
  onToggleSubtitles,
  onToggleMute,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cacheRef = useRef(createMediaCache());
  const [mediaTick, setMediaTick] = React.useState(0);

  useEffect(() => {
    let active = true;
    preloadProjectMedia(cacheRef.current, clips, characters).then(() => {
      if (active) setMediaTick((t) => t + 1);
    });
    return () => {
      active = false;
    };
  }, [clips, characters]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderTimelineFrame({
      ctx,
      width: canvas.width,
      height: canvas.height,
      time: playheadTime,
      clips,
      tracks,
      characters,
      cache: cacheRef.current,
      showSubtitles,
      isPlaying,
    });
  }, [clips, tracks, characters, playheadTime, showSubtitles, isPlaying, aspectRatio, mediaTick]);

  const canvasWidth = aspectRatio === '16:9' ? 1280 : 540;
  const canvasHeight = aspectRatio === '16:9' ? 720 : 960;

  return (
    <section
      aria-label="Program monitor"
      className="flex-1 min-w-0 flex flex-col bg-[#090B0E] border-r border-white/[0.08]"
    >
      {/* Monitor Top Info Bar */}
      <div className="h-9 shrink-0 px-4 border-b border-white/[0.06] flex items-center justify-between text-xs text-slate-400">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-medium text-slate-200 whitespace-nowrap">
            Program Monitor
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-amber-400 whitespace-nowrap">
            {formatTimecode(playheadTime)}
          </span>
          <span aria-hidden="true">/</span>
          <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap">
            {formatTimecode(duration)}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center bg-[#14171E] rounded-md p-0.5 border border-white/[0.08]">
            <button
              type="button"
              onClick={() => onToggleAspectRatio('16:9')}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                aspectRatio === '16:9'
                  ? 'bg-white/10 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              16:9
            </button>
            <button
              type="button"
              onClick={() => onToggleAspectRatio('9:16')}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                aspectRatio === '9:16'
                  ? 'bg-white/10 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              9:16
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleSubtitles}
            aria-label={showSubtitles ? 'Hide subtitles' : 'Show subtitles'}
            title="Toggle dialogue subtitles"
            className={`p-1.5 rounded-md border transition-colors ${
              showSubtitles
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Captions className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas Viewport */}
      <div className="flex-1 min-h-0 p-3 flex items-center justify-center overflow-hidden">
        <div
          className={`relative bg-black rounded-lg overflow-hidden border border-white/[0.08] flex items-center justify-center ${
            aspectRatio === '16:9' ? 'w-full max-w-[780px] aspect-video' : 'h-full max-h-[380px] aspect-[9/16]'
          }`}
        >
          <canvas
            ref={canvasRef}
            width={canvasWidth}
            height={canvasHeight}
            data-testid="studio-preview-canvas"
            data-playhead={playheadTime.toFixed(2)}
            className="w-full h-full object-contain block"
          />
        </div>
      </div>

      {/* Transport Controls Bar */}
      <div className="h-11 shrink-0 px-4 border-t border-white/[0.06] bg-[#0F1116] flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSeek(0)}
            aria-label="Jump to start"
            title="Jump to start (Home)"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onStepFrame(-1)}
            aria-label="Previous frame"
            title="Previous frame (Left Arrow)"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Play timeline'}
            title="Play / Pause (Space)"
            className="px-3.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5 fill-current" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Play</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => onStepFrame(1)}
            aria-label="Next frame"
            title="Next frame (Right Arrow)"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Scrub slider */}
        <div className="flex-1 flex items-center gap-3 max-w-md">
          <input
            type="range"
            min={0}
            max={Math.max(1, duration)}
            step={0.04}
            value={Math.min(playheadTime, Math.max(1, duration))}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Scrub timeline playhead"
            className="w-full accent-amber-500 cursor-pointer h-1.5 bg-white/10 rounded-lg"
          />
        </div>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Unmute studio audio' : 'Mute studio audio'}
          className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors"
        >
          {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
        </button>
      </div>
    </section>
  );
};
