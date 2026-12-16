import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { ClipInspector } from './components/ClipInspector';
import { ExportModal } from './components/ExportModal';
import { SidebarTab, StudioSidebar } from './components/StudioSidebar';
import { StudioMonitor } from './components/StudioMonitor';
import { TimelineEditor, TimelineTool } from './components/TimelineEditor';
import { TopBar } from './components/TopBar';
import { OfflineIndicator } from './components/PWAInstallButton';
import {
  createDeterministicWaveform,
  SEED_CHARACTERS,
  SEED_CLIPS,
  SEED_MEDIA_ASSETS,
  SEED_TRACKS,
  SEED_VOICE_PROFILES,
} from './data/seedProject';
import { AmbientBedSynth, extractWaveformFromUrl } from './lib/audioEngine';
import { AI_FILTER_PRESETS, DEFAULT_FILTER_ADJUSTMENTS } from './lib/filters';
import {
  DEFAULT_FPS,
  getProjectDuration,
  moveClipWithSnap,
  splitClipAtTime,
  trimClipEdge,
} from './lib/timelineEngine';
import {
  AspectRatio,
  AvatarStyle,
  CharacterProfile,
  CloudRenderJob,
  FilterAdjustments,
  MediaAsset,
  TimelineClip,
  TimelineTrack,
  VoiceCloneProfile,
} from './types/studio';

export default function App() {
  const [projectTitle, setProjectTitle] = useState('Lanterns Over Kyoto');
  const [tracks, setTracks] = useState<TimelineTrack[]>(SEED_TRACKS);
  const [clips, setClips] = useState<TimelineClip[]>(SEED_CLIPS);
  const [past, setPast] = useState<TimelineClip[][]>([]);
  const [future, setFuture] = useState<TimelineClip[][]>([]);

  const [assets, setAssets] = useState<MediaAsset[]>(SEED_MEDIA_ASSETS);
  const [characters, setCharacters] = useState<CharacterProfile[]>(SEED_CHARACTERS);
  const [voiceProfiles, setVoiceProfiles] = useState<VoiceCloneProfile[]>(SEED_VOICE_PROFILES);

  const [selectedClipId, setSelectedClipId] = useState<string | null>(SEED_CLIPS[0].id);
  const [playheadTime, setPlayheadTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [isMuted, setIsMuted] = useState(false);

  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('scenes');
  const [timelineTool, setTimelineTool] = useState<TimelineTool>('select');
  const [pixelsPerSecond, setPixelsPerSecond] = useState(56);
  const [snapEnabled, setSnapEnabled] = useState(true);

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportInitialTab, setExportInitialTab] = useState<'export' | 'queue'>('export');
  const [cloudJobs, setCloudJobs] = useState<CloudRenderJob[]>([]);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const ambientSynthRef = useRef<AmbientBedSynth | null>(null);
  const triggeredAudioRef = useRef<Set<string>>(new Set());
  const activeAudiosRef = useRef<HTMLAudioElement[]>([]);

  const duration = useMemo(() => Math.max(8, getProjectDuration(clips)), [clips]);
  const selectedClip = useMemo(
    () => clips.find((c) => c.id === selectedClipId) || null,
    [clips, selectedClipId]
  );

  const commitClips = useCallback((next: TimelineClip[] | ((prev: TimelineClip[]) => TimelineClip[])) => {
    setClips((prev) => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      setPast((p) => [...p.slice(-24), prev]);
      setFuture([]);
      return resolved;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setClips((curr) => {
        setFuture((f) => [curr, ...f]);
        return previous;
      });
      return p.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setClips((curr) => {
        setPast((p) => [...p, curr]);
        return next;
      });
      return f.slice(1);
    });
  }, []);

  const refreshCloudJobs = useCallback(async () => {
    try {
      const res = await fetch('/api/render/jobs');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.jobs)) setCloudJobs(data.jobs);
    } catch {
      // ignore initial poll failure
    }
  }, []);

  useEffect(() => {
    refreshCloudJobs();
  }, [refreshCloudJobs]);

  // Playback engine + audio synchronization
  useEffect(() => {
    if (!isPlaying) {
      ambientSynthRef.current?.stop();
      ambientSynthRef.current = null;
      activeAudiosRef.current.forEach((a) => a.pause());
      activeAudiosRef.current = [];
      triggeredAudioRef.current.clear();
      return;
    }

    if (!isMuted) {
      const a2Track = tracks.find((t) => t.id === 'a2');
      const hasExternalMusic = clips.some(
        (c) => c.trackId === 'a2' && c.sourceUrl && playheadTime >= c.startTime && playheadTime < c.startTime + c.duration
      );
      if (!a2Track?.muted && !hasExternalMusic) {
        const synth = new AmbientBedSynth();
        synth.start(0.32);
        ambientSynthRef.current = synth;
      }
    }

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      setPlayheadTime((prev) => {
        const next = prev + dt;
        if (next >= duration) {
          setIsPlaying(false);
          return 0;
        }

        // Trigger real audio files (synthesized character dialogue or Lyria music) when playhead enters clip
        if (!isMuted) {
          for (const clip of clips) {
            const track = tracks.find((t) => t.id === clip.trackId);
            if (track?.muted) continue;
            const audioUrl = clip.dialogueAudioUrl || (clip.mediaType === 'audio' ? clip.sourceUrl : '');
            if (!audioUrl) continue;
            if (
              next >= clip.startTime &&
              next < clip.startTime + clip.duration &&
              !triggeredAudioRef.current.has(clip.id)
            ) {
              triggeredAudioRef.current.add(clip.id);
              const audio = new Audio(audioUrl);
              audio.volume = clip.volume;
              audio.currentTime = Math.max(0, next - clip.startTime);
              audio.play().catch(() => {});
              activeAudiosRef.current.push(audio);
            }
          }
        }

        return next;
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      ambientSynthRef.current?.stop();
      ambientSynthRef.current = null;
      activeAudiosRef.current.forEach((a) => a.pause());
      activeAudiosRef.current = [];
    };
  }, [isPlaying, duration, clips, tracks, isMuted]);

  const handleSeek = useCallback((time: number) => {
    triggeredAudioRef.current.clear();
    activeAudiosRef.current.forEach((a) => a.pause());
    activeAudiosRef.current = [];
    setPlayheadTime(Math.max(0, Math.min(duration, time)));
  }, [duration]);

  const handleStepFrame = useCallback(
    (dir: -1 | 1) => {
      setIsPlaying(false);
      handleSeek(playheadTime + dir / DEFAULT_FPS);
    },
    [playheadTime, handleSeek]
  );

  const handleSplitAtPlayhead = useCallback(
    (clipId: string, splitTime: number) => {
      commitClips((prev) => splitClipAtTime(prev, clipId, splitTime));
    },
    [commitClips]
  );

  const handleDeleteClip = useCallback(
    (clipId: string) => {
      commitClips((prev) => prev.filter((c) => c.id !== clipId));
      if (selectedClipId === clipId) setSelectedClipId(null);
    },
    [commitClips, selectedClipId]
  );

  // Studio keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (isInput) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key.toLowerCase() === 's' && selectedClipId) {
        e.preventDefault();
        handleSplitAtPlayhead(selectedClipId, playheadTime);
      } else if (e.key.toLowerCase() === 'v') {
        setTimelineTool('select');
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedClipId) {
          e.preventDefault();
          handleDeleteClip(selectedClipId);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleStepFrame(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleStepFrame(1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        handleSeek(0);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedClipId,
    playheadTime,
    handleUndo,
    handleRedo,
    handleSplitAtPlayhead,
    handleDeleteClip,
    handleStepFrame,
    handleSeek,
  ]);

  const handleAddAssetToTimeline = (asset: MediaAsset) => {
    const v1Clips = clips.filter((c) => c.trackId === 'v1');
    const endOfV1 = v1Clips.reduce(
      (max, c) => Math.max(max, c.startTime + c.duration),
      0
    );
    const defaultPreset =
      asset.style === 'ghibli' ? AI_FILTER_PRESETS[1] : AI_FILTER_PRESETS[2];

    const newClip: TimelineClip = {
      id: `clip_${Date.now()}`,
      trackId: 'v1',
      title: asset.title,
      kind: asset.mediaType === 'video' ? 'video' : 'scene',
      startTime: Number(endOfV1.toFixed(2)),
      duration: asset.duration || 5,
      mediaOffset: 0,
      sourceUrl: asset.url,
      mediaType: asset.mediaType,
      cameraMotion: 'dolly-in',
      transitionIn: 'cross-dissolve',
      filterId: defaultPreset.id,
      filterAdjustments: { ...defaultPreset.adjustments },
      volume: 1,
      opacity: 1,
      style: asset.style,
      prompt: asset.prompt,
      interactionId: asset.interactionId,
    };

    commitClips((prev) => [...prev, newClip]);
    setSelectedClipId(newClip.id);
    setPlayheadTime(newClip.startTime);
  };

  const handleAddGeneratedShots = (
    shots: Array<{
      title: string;
      visualPrompt: string;
      dialogue: string;
      durationSeconds: number;
      cameraMotion: TimelineClip['cameraMotion'];
      filterId: string;
      characterId?: string;
    }>,
    style: AvatarStyle,
    characterId?: string,
    replaceTimeline = false
  ) => {
    const baseClips = replaceTimeline ? [] : clips;
    const v1Clips = baseClips.filter((c) => c.trackId === 'v1');
    let cursor = v1Clips.reduce(
      (max, c) => Math.max(max, c.startTime + c.duration),
      0
    );

    const fallbackPool = assets.filter((a) => a.style === style);

    const newClips: TimelineClip[] = [];
    shots.forEach((shot, idx) => {
      const shotCharId = shot.characterId || characterId;
      const matchingChar = characters.find((c) => c.id === shotCharId);
      const fallbackImage =
        matchingChar?.avatarUrl ||
        fallbackPool[0]?.url ||
        assets[0]?.url ||
        '';

      const preset =
        AI_FILTER_PRESETS.find((p) => p.id === shot.filterId) ||
        AI_FILTER_PRESETS[style === 'ghibli' ? 1 : 2];
      const dur = Math.max(0.5, Number(shot.durationSeconds) || 5);
      const visualUrl =
        fallbackPool[idx % Math.max(1, fallbackPool.length)]?.url || fallbackImage;

      const videoClip: TimelineClip = {
        id: `shot_${Date.now()}_${idx}`,
        trackId: 'v1',
        title: shot.title,
        kind: 'scene',
        startTime: Number(cursor.toFixed(2)),
        duration: dur,
        mediaOffset: 0,
        sourceUrl: visualUrl,
        mediaType: 'image',
        characterId: shotCharId,
        dialogueText: shot.dialogue,
        cameraMotion: shot.cameraMotion || 'dolly-in',
        transitionIn: idx === 0 && replaceTimeline ? 'cut' : 'cross-dissolve',
        filterId: preset.id,
        filterAdjustments: { ...preset.adjustments },
        volume: 1,
        opacity: 1,
        style,
        prompt: shot.visualPrompt,
      };
      newClips.push(videoClip);

      if (shot.dialogue && shot.dialogue.trim()) {
        newClips.push({
          id: `dlg_${Date.now()}_${idx}`,
          trackId: 'a1',
          title: `${matchingChar?.name || 'Cast'} · ${shot.title}`,
          kind: 'dialogue',
          startTime: Number((cursor + Math.min(0.25, dur * 0.1)).toFixed(2)),
          duration: Math.max(0.5, Number((dur - Math.min(0.5, dur * 0.2)).toFixed(2))),
          mediaOffset: 0,
          sourceUrl: '',
          mediaType: 'audio',
          characterId: shotCharId,
          dialogueText: shot.dialogue,
          cameraMotion: 'static',
          transitionIn: 'cut',
          filterId: 'original',
          filterAdjustments: { ...DEFAULT_FILTER_ADJUSTMENTS },
          volume: 0.95,
          opacity: 1,
          waveform: createDeterministicWaveform(36, idx + 1.5),
        });
      }

      cursor += dur;
    });

    commitClips(replaceTimeline ? newClips : (prev) => [...prev, ...newClips]);
    if (newClips[0]) {
      setSelectedClipId(newClips[0].id);
      setPlayheadTime(newClips[0].startTime);
    }
  };

  const handleUpdateClip = (clipId: string, patch: Partial<TimelineClip>) => {
    setClips((prev) =>
      prev.map((c) => (c.id === clipId ? { ...c, ...patch } : c))
    );
  };

  const handleAttachDialogueAudio = async (
    targetClip: TimelineClip,
    audioUrl: string,
    text: string,
    characterId: string
  ) => {
    const peaks = await extractWaveformFromUrl(audioUrl, 40);
    const char = characters.find((c) => c.id === characterId);

    commitClips((prev) => {
      const updated = prev.map((c) =>
        c.id === targetClip.id
          ? {
              ...c,
              dialogueText: text,
              dialogueAudioUrl: audioUrl,
              characterId: characterId || c.characterId,
              waveform: c.mediaType === 'audio' ? peaks : c.waveform,
            }
          : c
      );

      // If synthesized on a visual V1 clip, also attach/update a synced A1 dialogue clip
      if (targetClip.trackId !== 'a1') {
        const existingLinked = updated.find(
          (c) =>
            c.trackId === 'a1' &&
            Math.abs(c.startTime - targetClip.startTime) < 0.6
        );
        if (existingLinked) {
          return updated.map((c) =>
            c.id === existingLinked.id
              ? {
                  ...c,
                  title: `${char?.name || 'Cast'} · Dialogue`,
                  dialogueText: text,
                  dialogueAudioUrl: audioUrl,
                  characterId,
                  waveform: peaks,
                }
              : c
          );
        }
        const dialogueClip: TimelineClip = {
          id: `dlg_${Date.now()}`,
          trackId: 'a1',
          title: `${char?.name || 'Cast'} · Dialogue`,
          kind: 'dialogue',
          startTime: targetClip.startTime,
          duration: targetClip.duration,
          mediaOffset: 0,
          sourceUrl: audioUrl,
          mediaType: 'audio',
          characterId,
          dialogueText: text,
          dialogueAudioUrl: audioUrl,
          cameraMotion: 'static',
          transitionIn: 'cut',
          filterId: 'original',
          filterAdjustments: { ...DEFAULT_FILTER_ADJUSTMENTS },
          volume: 0.95,
          opacity: 1,
          waveform: peaks,
        };
        return [...updated, dialogueClip];
      }

      return updated;
    });
  };

  const handleExtendVideoClip = (
    clip: TimelineClip,
    videoUrl: string,
    interactionId?: string
  ) => {
    const extendedClip: TimelineClip = {
      ...clip,
      id: `ext_${Date.now()}`,
      title: `${clip.title} · Flow Video`,
      kind: 'video',
      mediaType: 'video',
      sourceUrl: videoUrl,
      interactionId,
      startTime: Number((clip.startTime + clip.duration).toFixed(2)),
      duration: 5,
    };
    commitClips((prev) => [...prev, extendedClip]);
    setSelectedClipId(extendedClip.id);
    setPlayheadTime(extendedClip.startTime);
  };

  const handleApplyFilterPreset = (presetId: string, applyAll = false) => {
    const preset =
      AI_FILTER_PRESETS.find((p) => p.id === presetId) || AI_FILTER_PRESETS[0];
    commitClips((prev) =>
      prev.map((c) => {
        if (applyAll && c.mediaType !== 'audio') {
          return {
            ...c,
            filterId: preset.id,
            filterAdjustments: { ...preset.adjustments },
          };
        }
        if (!applyAll && c.id === selectedClipId) {
          return {
            ...c,
            filterId: preset.id,
            filterAdjustments: { ...preset.adjustments },
          };
        }
        return c;
      })
    );
  };

  const handleUpdateFilterAdjustment = (
    key: keyof FilterAdjustments,
    value: number
  ) => {
    if (!selectedClipId) return;
    setClips((prev) =>
      prev.map((c) =>
        c.id === selectedClipId
          ? {
              ...c,
              filterId: 'custom',
              filterAdjustments: {
                ...c.filterAdjustments,
                [key]: value,
              },
            }
          : c
      )
    );
  };

  const handleApplyCustomFilter = (adjustments: FilterAdjustments) => {
    const targetId = selectedClipId || clips.find((c) => c.trackId === 'v1')?.id;
    if (!targetId) return;
    commitClips((prev) =>
      prev.map((c) =>
        c.id === targetId
          ? { ...c, filterId: 'ai-custom', filterAdjustments: adjustments }
          : c
      )
    );
  };

  const handleAddMusicToTimeline = async (
    title: string,
    audioUrl: string,
    musicDuration = 15
  ) => {
    const peaks = await extractWaveformFromUrl(audioUrl, 64);
    const a2Clips = clips.filter((c) => c.trackId === 'a2');
    const start =
      a2Clips.length === 1 && !a2Clips[0].sourceUrl
        ? 0
        : a2Clips.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);

    const newMusic: TimelineClip = {
      id: `bgm_${Date.now()}`,
      trackId: 'a2',
      title,
      kind: 'music',
      startTime: Number(start.toFixed(2)),
      duration: musicDuration,
      mediaOffset: 0,
      sourceUrl: audioUrl,
      mediaType: 'audio',
      cameraMotion: 'static',
      transitionIn: 'cut',
      filterId: 'original',
      filterAdjustments: { ...DEFAULT_FILTER_ADJUSTMENTS },
      volume: 0.45,
      opacity: 1,
      waveform: peaks,
    };

    commitClips((prev) => {
      // Replace silent seed placeholder if this is the first real generated track at 0s
      if (prev.some((c) => c.id === 'clip-bgm' && !c.sourceUrl) && start === 0) {
        return [...prev.filter((c) => c.id !== 'clip-bgm'), newMusic];
      }
      return [...prev, newMusic];
    });
    setSelectedClipId(newMusic.id);
  };

  const handleDuplicateSelected = () => {
    if (!selectedClip) return;
    const dup: TimelineClip = {
      ...selectedClip,
      id: `dup_${Date.now()}`,
      title: `${selectedClip.title} (Copy)`,
      startTime: Number((selectedClip.startTime + selectedClip.duration).toFixed(2)),
    };
    commitClips((prev) => [...prev, dup]);
    setSelectedClipId(dup.id);
  };

  const activeJobsCount = cloudJobs.filter((j) => j.status !== 'completed' && j.status !== 'failed').length;

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0B0D10] text-slate-100">
      <TopBar
        projectTitle={projectTitle}
        onProjectTitleChange={setProjectTitle}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onOpenExport={() => {
          setExportInitialTab('export');
          setExportModalOpen(true);
        }}
        onOpenCloudQueue={() => {
          refreshCloudJobs();
          setExportInitialTab('queue');
          setExportModalOpen(true);
        }}
        activeJobCount={activeJobsCount}
      />

      {errorBanner && (
        <div
          role="alert"
          className="shrink-0 bg-rose-500/15 border-b border-rose-500/30 px-4 py-2 flex items-center justify-between gap-3 text-xs text-rose-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="truncate">{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            aria-label="Dismiss error"
            className="p-1 rounded hover:bg-white/10 text-rose-200 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Workspace Split */}
      <main className="flex-1 min-h-0 flex overflow-hidden">
        <StudioSidebar
          activeTab={sidebarTab}
          onTabChange={setSidebarTab}
          assets={assets}
          characters={characters}
          voiceProfiles={voiceProfiles}
          selectedClip={selectedClip}
          aspectRatio={aspectRatio}
          onAddAssetToTimeline={handleAddAssetToTimeline}
          onAddGeneratedShots={handleAddGeneratedShots}
          onAddAsset={(asset) => setAssets((prev) => [asset, ...prev])}
          onAddCharacter={(char) => setCharacters((prev) => [char, ...prev])}
          onAddVoiceProfile={(vp) => setVoiceProfiles((prev) => [vp, ...prev])}
          onApplyFilterPreset={handleApplyFilterPreset}
          onUpdateFilterAdjustment={handleUpdateFilterAdjustment}
          onApplyCustomFilter={handleApplyCustomFilter}
          onAddMusicToTimeline={handleAddMusicToTimeline}
          onError={(msg) => setErrorBanner(msg)}
        />

        <StudioMonitor
          clips={clips}
          tracks={tracks}
          characters={characters}
          playheadTime={playheadTime}
          duration={duration}
          isPlaying={isPlaying}
          aspectRatio={aspectRatio}
          showSubtitles={showSubtitles}
          isMuted={isMuted}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onSeek={handleSeek}
          onStepFrame={handleStepFrame}
          onToggleAspectRatio={setAspectRatio}
          onToggleSubtitles={() => setShowSubtitles((s) => !s)}
          onToggleMute={() => setIsMuted((m) => !m)}
        />

        <ClipInspector
          clip={selectedClip}
          characters={characters}
          voiceProfiles={voiceProfiles}
          onUpdateClip={handleUpdateClip}
          onAttachDialogueAudio={handleAttachDialogueAudio}
          onExtendVideoClip={handleExtendVideoClip}
          onSplitSelected={() => {
            if (selectedClipId) handleSplitAtPlayhead(selectedClipId, playheadTime);
          }}
          onDuplicateSelected={handleDuplicateSelected}
          onDeleteSelected={() => {
            if (selectedClipId) handleDeleteClip(selectedClipId);
          }}
          onError={(msg) => setErrorBanner(msg)}
        />
      </main>

      <TimelineEditor
        tracks={tracks}
        clips={clips}
        selectedClipId={selectedClipId}
        playheadTime={playheadTime}
        duration={duration}
        pixelsPerSecond={pixelsPerSecond}
        snapEnabled={snapEnabled}
        activeTool={timelineTool}
        onSelectClip={setSelectedClipId}
        onSeek={handleSeek}
        onMoveClip={(clipId, newStart, targetTrackId) =>
          setClips((prev) =>
            moveClipWithSnap(
              prev,
              clipId,
              newStart,
              targetTrackId,
              playheadTime,
              snapEnabled
            )
          )
        }
        onTrimClip={(clipId, edge, deltaSec) =>
          setClips((prev) =>
            prev.map((c) =>
              c.id === clipId ? trimClipEdge(c, edge, deltaSec) : c
            )
          )
        }
        onSplitClipAt={handleSplitAtPlayhead}
        onDeleteClip={handleDeleteClip}
        onToggleTrackFlag={(trackId, flag) =>
          setTracks((prev) =>
            prev.map((t) =>
              t.id === trackId ? { ...t, [flag]: !t[flag] } : t
            )
          )
        }
        onZoomChange={setPixelsPerSecond}
        onToggleSnap={() => setSnapEnabled((s) => !s)}
        onToolChange={setTimelineTool}
      />

      <ExportModal
        isOpen={exportModalOpen}
        initialTab={exportInitialTab}
        projectTitle={projectTitle}
        clips={clips}
        tracks={tracks}
        characters={characters}
        includeSubtitles={showSubtitles}
        jobs={cloudJobs}
        onRefreshJobs={refreshCloudJobs}
        onClose={() => setExportModalOpen(false)}
        onError={(msg) => setErrorBanner(msg)}
      />

      <OfflineIndicator />
    </div>
  );
}
