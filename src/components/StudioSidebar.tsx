import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Clock,
  Film,
  Mic,
  Music,
  Palette,
  Plus,
  Sliders,
  Square,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Video,
  Wand2,
} from 'lucide-react';
import { blobToBase64 } from '../lib/audioEngine';
import { AI_FILTER_PRESETS, sanitizeFilterAdjustments } from '../lib/filters';
import { formatShortSeconds, scaleShotsToDuration } from '../lib/timelineEngine';
import {
  AspectRatio,
  AvatarStyle,
  CameraMotion,
  CharacterProfile,
  FilterAdjustments,
  MediaAsset,
  TimelineClip,
  VoiceCloneProfile,
} from '../types/studio';

export type SidebarTab = 'scenes' | 'cast' | 'filters' | 'audio';

export interface DraftStoryShot {
  id: string;
  title: string;
  visualPrompt: string;
  dialogue: string;
  durationSeconds: number;
  cameraMotion: CameraMotion;
  filterId: string;
  characterId?: string;
}

interface StudioSidebarProps {
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  assets: MediaAsset[];
  characters: CharacterProfile[];
  voiceProfiles: VoiceCloneProfile[];
  selectedClip: TimelineClip | null;
  aspectRatio: AspectRatio;
  onAddAssetToTimeline: (asset: MediaAsset) => void;
  onAddGeneratedShots: (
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
    replaceTimeline?: boolean
  ) => void;
  onAddAsset: (asset: MediaAsset) => void;
  onAddCharacter: (char: CharacterProfile) => void;
  onAddVoiceProfile: (voice: VoiceCloneProfile) => void;
  onApplyFilterPreset: (presetId: string, applyAll?: boolean) => void;
  onUpdateFilterAdjustment: (key: keyof FilterAdjustments, value: number) => void;
  onApplyCustomFilter: (adjustments: FilterAdjustments) => void;
  onAddMusicToTimeline: (title: string, audioUrl: string, duration?: number) => void;
  onError: (msg: string) => void;
}

const DURATION_PRESETS = [
  { label: '15s', seconds: 15 },
  { label: '30s', seconds: 30 },
  { label: '60s', seconds: 60 },
  { label: '3m', seconds: 180 },
  { label: '5m', seconds: 300 },
];

export const StudioSidebar: React.FC<StudioSidebarProps> = ({
  activeTab,
  onTabChange,
  assets,
  characters,
  voiceProfiles,
  selectedClip,
  aspectRatio,
  onAddAssetToTimeline,
  onAddGeneratedShots,
  onAddAsset,
  onAddCharacter,
  onAddVoiceProfile,
  onApplyFilterPreset,
  onUpdateFilterAdjustment,
  onApplyCustomFilter,
  onAddMusicToTimeline,
  onError,
}) => {
  // Story & Flow Composer state
  const [scenePrompt, setScenePrompt] = useState(
    'A lantern maker boards a twilight train over mirror-calm water while sharing a quiet farewell.'
  );
  const [sceneStyle, setSceneStyle] = useState<AvatarStyle>('ghibli');
  const [sceneCharacterId, setSceneCharacterId] = useState<string>(characters[0]?.id || '');
  const [targetDurationSeconds, setTargetDurationSeconds] = useState<number>(30);
  const [singleClipDuration, setSingleClipDuration] = useState<number>(8);
  const [storyTone, setStoryTone] = useState('Cinematic Drama');
  const [storyLanguage, setStoryLanguage] = useState('English');
  const [customNotes, setCustomNotes] = useState('');
  const [showCustomOptions, setShowCustomOptions] = useState(true);
  const [draftShots, setDraftShots] = useState<DraftStoryShot[]>([]);
  const [showDraftEditor, setShowDraftEditor] = useState(false);

  const [isGeneratingStoryboard, setIsGeneratingStoryboard] = useState(false);
  const [isGeneratingVideo, setIsGeneratingVideo] = useState(false);
  const [isGeneratingFrame, setIsGeneratingFrame] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Cast & Voice Cloning tab state
  const [newCharName, setNewCharName] = useState('');
  const [newCharRole, setNewCharRole] = useState('');
  const [newCharStyle, setNewCharStyle] = useState<AvatarStyle>('ghibli');
  const [newCharVoiceId, setNewCharVoiceId] = useState(voiceProfiles[0]?.id || '');
  const [isCreatingChar, setIsCreatingChar] = useState(false);
  const [voiceCloneName, setVoiceCloneName] = useState('Director Reference Clone');
  const [isRecording, setIsRecording] = useState(false);
  const [isAnalyzingVoice, setIsAnalyzingVoice] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const voiceFileInputRef = useRef<HTMLInputElement | null>(null);

  // Filters tab state
  const [moodPrompt, setMoodPrompt] = useState('');
  const [isGradingAI, setIsGradingAI] = useState(false);

  // Audio tab state
  const [musicPrompt, setMusicPrompt] = useState(
    'Warm Studio Ghibli solo piano with soft cello strings and gentle rain ambience'
  );
  const [isGeneratingMusic, setIsGeneratingMusic] = useState(false);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);

  const draftTotalDuration = draftShots.reduce(
    (sum, s) => sum + Math.max(0.5, s.durationSeconds || 0),
    0
  );

  const handleGenerateStoryboard = async () => {
    if (!scenePrompt.trim()) {
      onError('Please write a story prompt first.');
      return;
    }
    setIsGeneratingStoryboard(true);
    try {
      const char = characters.find((c) => c.id === sceneCharacterId);
      const safeTarget = Math.max(2, Number(targetDurationSeconds) || 30);
      const res = await fetch('/api/ai/storyboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          concept: scenePrompt,
          style: sceneStyle,
          characterName: char?.name || 'Mei',
          targetDurationSeconds: safeTarget,
          tone: storyTone,
          language: storyLanguage,
          customInstructions: customNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Story generation failed');
      if (Array.isArray(data.shots) && data.shots.length > 0) {
        const mappedShots: DraftStoryShot[] = data.shots.map(
          (s: Partial<DraftStoryShot>, idx: number) => ({
            id: `draft_${Date.now()}_${idx}`,
            title: s.title || `Shot ${idx + 1}`,
            visualPrompt: s.visualPrompt || scenePrompt,
            dialogue: s.dialogue || '',
            durationSeconds: Number(s.durationSeconds) || 5,
            cameraMotion: (s.cameraMotion as CameraMotion) || 'dolly-in',
            filterId:
              s.filterId ||
              (sceneStyle === 'ghibli' ? 'ghibli-watercolor' : 'kodak-portra'),
            characterId: sceneCharacterId || undefined,
          })
        );
        const scaled = scaleShotsToDuration<DraftStoryShot>(
          mappedShots,
          safeTarget
        );
        setDraftShots(scaled);
        setShowDraftEditor(true);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Story generation failed');
    } finally {
      setIsGeneratingStoryboard(false);
    }
  };

  const handleOpenManualBuilder = () => {
    if (draftShots.length === 0) {
      const dur = Math.max(2, Number(targetDurationSeconds) || 30);
      const perShot = Number((dur / 2).toFixed(1));
      setDraftShots([
        {
          id: `draft_${Date.now()}_1`,
          title: 'Opening Scene',
          visualPrompt: scenePrompt.trim() || 'Opening establishing frame',
          dialogue: '',
          durationSeconds: perShot,
          cameraMotion: 'dolly-in',
          filterId: sceneStyle === 'ghibli' ? 'ghibli-watercolor' : 'kodak-portra',
          characterId: sceneCharacterId || undefined,
        },
        {
          id: `draft_${Date.now()}_2`,
          title: 'Closing Scene',
          visualPrompt: 'Character delivers closing dialogue under golden light',
          dialogue: '',
          durationSeconds: Number((dur - perShot).toFixed(1)),
          cameraMotion: 'pan-right',
          filterId: sceneStyle === 'ghibli' ? 'ghibli-watercolor' : 'kodak-portra',
          characterId: sceneCharacterId || undefined,
        },
      ]);
    }
    setShowDraftEditor((v) => !v);
  };

  const handleUpdateDraftShot = (
    id: string,
    patch: Partial<DraftStoryShot>
  ) => {
    setDraftShots((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...patch } : s))
    );
  };

  const handleAddCustomShot = () => {
    setDraftShots((prev) => [
      ...prev,
      {
        id: `draft_${Date.now()}`,
        title: `Custom Shot ${prev.length + 1}`,
        visualPrompt: scenePrompt.trim() || 'New custom scene',
        dialogue: '',
        durationSeconds: 5,
        cameraMotion: 'dolly-in',
        filterId: sceneStyle === 'ghibli' ? 'ghibli-watercolor' : 'kodak-portra',
        characterId: sceneCharacterId || undefined,
      },
    ]);
  };

  const handleDeleteDraftShot = (id: string) => {
    setDraftShots((prev) => prev.filter((s) => s.id !== id));
  };

  const handleMatchDraftDuration = () => {
    const safeTarget = Math.max(1, Number(targetDurationSeconds) || 30);
    setDraftShots((prev) => scaleShotsToDuration(prev, safeTarget));
  };

  const handleApplyDraftToTimeline = (replace: boolean) => {
    if (draftShots.length === 0) return;
    onAddGeneratedShots(draftShots, sceneStyle, sceneCharacterId || undefined, replace);
  };

  const handleGenerateFrame = async () => {
    if (!scenePrompt.trim()) return;
    setIsGeneratingFrame(true);
    try {
      const res = await fetch('/api/ai/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: scenePrompt,
          style: sceneStyle,
          aspectRatio,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Image generation failed');
      const asset: MediaAsset = {
        id: `asset_${Date.now()}`,
        title: scenePrompt.slice(0, 34),
        mediaType: 'image',
        url: data.imageUrl,
        duration: Math.max(1, Number(singleClipDuration) || 5),
        style: sceneStyle,
        prompt: scenePrompt,
        createdAt: Date.now(),
      };
      onAddAsset(asset);
      onAddAssetToTimeline(asset);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Frame generation failed');
    } finally {
      setIsGeneratingFrame(false);
    }
  };

  const handleGenerateVideo = async () => {
    if (!scenePrompt.trim()) return;
    setIsGeneratingVideo(true);
    try {
      const requestedDur = Math.max(3, Number(singleClipDuration) || 5);
      const veoDur = `${Math.min(15, Math.max(3, Math.round(requestedDur)))}s`;
      const res = await fetch('/api/ai/generate-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: scenePrompt,
          style: sceneStyle,
          aspectRatio,
          duration: veoDur,
          resolution: '720p',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Video generation failed');
      const asset: MediaAsset = {
        id: `vid_${Date.now()}`,
        title: `Flow · ${scenePrompt.slice(0, 26)}`,
        mediaType: 'video',
        url: data.videoUrl,
        duration: requestedDur,
        style: sceneStyle,
        prompt: scenePrompt,
        interactionId: data.interactionId,
        createdAt: Date.now(),
      };
      onAddAsset(asset);
      onAddAssetToTimeline(asset);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Video generation failed');
    } finally {
      setIsGeneratingVideo(false);
    }
  };

  const handleUploadMedia = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const isVideo = file.type.startsWith('video/');
    const isAudio = file.type.startsWith('audio/');
    if (isAudio) {
      onAddMusicToTimeline(
        file.name.replace(/\.[^.]+$/, ''),
        url,
        Math.max(5, Number(singleClipDuration) || 10)
      );
    } else {
      const asset: MediaAsset = {
        id: `upload_${Date.now()}`,
        title: file.name.replace(/\.[^.]+$/, ''),
        mediaType: isVideo ? 'video' : 'image',
        url,
        duration: Math.max(1, Number(singleClipDuration) || 5),
        style: sceneStyle,
        createdAt: Date.now(),
      };
      onAddAsset(asset);
      onAddAssetToTimeline(asset);
    }
    e.target.value = '';
  };

  const analyzeVoiceBlob = async (blob: Blob) => {
    setIsAnalyzingVoice(true);
    try {
      const audioBase64 = await blobToBase64(blob);
      const res = await fetch('/api/ai/analyze-voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: blob.type || 'audio/webm',
          voiceName: voiceCloneName.trim() || 'Cloned Voice',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice analysis failed');
      const newVoice: VoiceCloneProfile = {
        id: `voice_${Date.now()}`,
        name: data.name || voiceCloneName,
        baseVoice: data.baseVoice || 'Kore',
        stylePrompt: data.stylePrompt || 'Natural expressive cloned voice persona',
        pitchLabel: data.pitchLabel || 'Mid · Balanced',
        cadenceLabel: data.cadenceLabel || 'Conversational',
        accentLabel: data.accentLabel || 'Studio Neutral',
        sampleTranscript: data.sampleTranscript,
        isCloned: true,
      };
      onAddVoiceProfile(newVoice);
      setNewCharVoiceId(newVoice.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Voice cloning failed');
    } finally {
      setIsAnalyzingVoice(false);
    }
  };

  const handleToggleRecordVoice = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, { type: 'audio/webm' });
        await analyzeVoiceBlob(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      onError('Microphone access was blocked or unavailable. You can upload a .wav or .mp3 voice sample instead.');
    }
  };

  const handleVoiceSampleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await analyzeVoiceBlob(file);
    e.target.value = '';
  };

  const handleCreateCharacter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCharName.trim()) return;
    setIsCreatingChar(true);
    try {
      const prompt = `${newCharRole.trim() || 'Expressive film protagonist'} named ${newCharName.trim()}, facing camera for dialogue portrait`;
      const res = await fetch('/api/ai/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          style: newCharStyle,
          aspectRatio: '16:9',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Character portrait generation failed');
      const created: CharacterProfile = {
        id: `char_${Date.now()}`,
        name: newCharName.trim(),
        role: newCharRole.trim() || 'Featured Cast',
        style: newCharStyle,
        avatarUrl: data.imageUrl,
        voiceProfileId: newCharVoiceId || voiceProfiles[0]?.id || 'voice-mei',
        visualPrompt: prompt,
      };
      onAddCharacter(created);
      setNewCharName('');
      setNewCharRole('');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create character');
    } finally {
      setIsCreatingChar(false);
    }
  };

  const handleAIColorist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moodPrompt.trim()) return;
    setIsGradingAI(true);
    try {
      const res = await fetch('/api/ai/filter-grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moodPrompt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI grading failed');
      if (data.adjustments) {
        onApplyCustomFilter(sanitizeFilterAdjustments(data.adjustments));
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'AI grading failed');
    } finally {
      setIsGradingAI(false);
    }
  };

  const handleGenerateMusic = async () => {
    if (!musicPrompt.trim()) return;
    setIsGeneratingMusic(true);
    try {
      const res = await fetch('/api/ai/music', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: musicPrompt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Music generation failed');
      onAddMusicToTimeline(`Lyria · ${musicPrompt.slice(0, 24)}`, data.audioUrl, 15);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Soundtrack generation failed');
    } finally {
      setIsGeneratingMusic(false);
    }
  };

  const activeAdjustments =
    selectedClip?.filterAdjustments || AI_FILTER_PRESETS[0].adjustments;

  return (
    <aside
      aria-label="Studio creation tools"
      className="w-[360px] shrink-0 bg-[#101217] border-r border-white/[0.08] flex flex-col min-h-0"
    >
      {/* Tab Strip */}
      <nav
        aria-label="Tool categories"
        className="h-10 shrink-0 grid grid-cols-4 border-b border-white/[0.08] bg-[#0D0F14]"
      >
        {(
          [
            { id: 'scenes', label: 'Story', icon: Clapperboard },
            { id: 'cast', label: 'Cast', icon: Users },
            { id: 'filters', label: 'Filters', icon: Palette },
            { id: 'audio', label: 'Audio', icon: Music },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onTabChange(id)}
            className={`flex items-center justify-center gap-1.5 text-xs font-medium transition-colors border-b-2 whitespace-nowrap ${
              activeTab === id
                ? 'border-amber-500 text-amber-400 bg-white/[0.03]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* Panel Content */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {activeTab === 'scenes' && (
          <>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-['Outfit'] text-sm font-semibold text-slate-100">
                  Story & Custom Composer
                </h2>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs text-amber-400 hover:text-amber-300 flex items-center gap-1 font-medium whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Media</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*,audio/*"
                  onChange={handleUploadMedia}
                  className="hidden"
                />
              </div>

              {/* Style Toggle: Ghibli vs Realistic */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#161922] rounded-lg border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setSceneStyle('ghibli')}
                  className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    sceneStyle === 'ghibli'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Ghibli Style
                </button>
                <button
                  type="button"
                  onClick={() => setSceneStyle('realistic')}
                  className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    sceneStyle === 'realistic'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Realistic Avatar
                </button>
              </div>

              {/* Story Prompt Box */}
              <div>
                <label
                  htmlFor="flow-scene-prompt"
                  className="block text-[11px] font-medium text-slate-300 mb-1"
                >
                  Story Prompt / Script Idea
                </label>
                <textarea
                  id="flow-scene-prompt"
                  rows={3}
                  value={scenePrompt}
                  onChange={(e) => setScenePrompt(e.target.value)}
                  placeholder="Write your complete story prompt, scenes, or character emotions..."
                  className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60 resize-y"
                />
              </div>

              {/* Total Video Duration Selector (Any Length) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="target-video-duration"
                    className="text-[11px] font-medium text-slate-300 flex items-center gap-1"
                  >
                    <Clock className="w-3 h-3 text-amber-400" />
                    <span>Total Video Duration</span>
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-amber-400">
                    {formatShortSeconds(targetDurationSeconds)} ({targetDurationSeconds}s)
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 grid grid-cols-5 gap-1 bg-[#161922] p-0.5 rounded-lg border border-white/[0.06]">
                    {DURATION_PRESETS.map((preset) => (
                      <button
                        key={preset.seconds}
                        type="button"
                        onClick={() => setTargetDurationSeconds(preset.seconds)}
                        className={`py-1 rounded text-[11px] font-mono tabular-nums transition-colors ${
                          targetDurationSeconds === preset.seconds
                            ? 'bg-amber-500 text-slate-950 font-semibold'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <input
                    id="target-video-duration"
                    type="number"
                    min={1}
                    step={1}
                    value={targetDurationSeconds}
                    onChange={(e) =>
                      setTargetDurationSeconds(
                        Math.max(1, Number(e.target.value) || 1)
                      )
                    }
                    aria-label="Custom total video duration in seconds"
                    title="Enter any custom duration in seconds (e.g. 45, 120, 600)"
                    className="w-16 bg-[#161922] border border-white/[0.08] rounded-lg px-2 py-1 text-xs font-mono tabular-nums text-slate-100 focus:outline-none focus:border-amber-500/60"
                  />
                </div>
              </div>

              {/* Story Customization Options */}
              <div className="rounded-lg border border-white/[0.08] bg-[#141720] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowCustomOptions((v) => !v)}
                  aria-expanded={showCustomOptions}
                  className="w-full px-2.5 py-2 flex items-center justify-between text-xs font-medium text-slate-200 hover:bg-white/[0.03]"
                >
                  <span>Customize Story & Cast</span>
                  {showCustomOptions ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>
                {showCustomOptions && (
                  <div className="px-2.5 pb-2.5 pt-1 space-y-2 border-t border-white/[0.06]">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor="story-tone-select"
                          className="block text-[10px] text-slate-400 mb-0.5"
                        >
                          Tone / Genre
                        </label>
                        <select
                          id="story-tone-select"
                          value={storyTone}
                          onChange={(e) => setStoryTone(e.target.value)}
                          className="w-full bg-[#101217] border border-white/[0.08] rounded px-2 py-1 text-xs text-slate-200 focus:outline-none"
                        >
                          <option value="Cinematic Drama">Cinematic Drama</option>
                          <option value="Ghibli Adventure">Ghibli Adventure</option>
                          <option value="Sci-Fi Thriller">Sci-Fi Thriller</option>
                          <option value="Romantic Nostalgia">Romantic Nostalgia</option>
                          <option value="Documentary Narration">Documentary</option>
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="story-language-select"
                          className="block text-[10px] text-slate-400 mb-0.5"
                        >
                          Dialogue Language
                        </label>
                        <select
                          id="story-language-select"
                          value={storyLanguage}
                          onChange={(e) => setStoryLanguage(e.target.value)}
                          className="w-full bg-[#101217] border border-white/[0.08] rounded px-2 py-1 text-xs text-slate-200 focus:outline-none"
                        >
                          <option value="English">English</option>
                          <option value="Hinglish">Hinglish</option>
                          <option value="Hindi">Hindi</option>
                          <option value="Japanese">Japanese</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="scene-cast-select"
                        className="block text-[10px] text-slate-400 mb-0.5"
                      >
                        Featured Speaking Character
                      </label>
                      <select
                        id="scene-cast-select"
                        value={sceneCharacterId}
                        onChange={(e) => setSceneCharacterId(e.target.value)}
                        className="w-full bg-[#101217] border border-white/[0.08] rounded px-2 py-1 text-xs text-slate-200 focus:outline-none"
                      >
                        {characters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} · {c.style === 'ghibli' ? 'Ghibli' : 'Realistic'}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="story-custom-notes"
                        className="block text-[10px] text-slate-400 mb-0.5"
                      >
                        Custom Director Instructions (Optional)
                      </label>
                      <input
                        id="story-custom-notes"
                        type="text"
                        value={customNotes}
                        onChange={(e) => setCustomNotes(e.target.value)}
                        placeholder="e.g. Slow emotional ending, close-up shots..."
                        className="w-full bg-[#101217] border border-white/[0.08] rounded px-2 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Story Generation + Manual Custom Builder */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleGenerateStoryboard}
                  disabled={isGeneratingStoryboard}
                  className="col-span-2 py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>
                    {isGeneratingStoryboard
                      ? 'Writing Story...'
                      : `Generate ${targetDurationSeconds}s Story`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenManualBuilder}
                  className="col-span-2 py-1.5 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-slate-200 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Sliders className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    {showDraftEditor
                      ? 'Hide Shot Customizer'
                      : `Customize Story Shots (${draftShots.length})`}
                  </span>
                </button>
              </div>

              {/* Custom Story Shots Draft Editor */}
              {showDraftEditor && (
                <div className="p-2.5 rounded-lg bg-[#141720] border border-amber-500/30 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-amber-300">
                      Custom Shots ({draftShots.length})
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono tabular-nums text-[11px] text-slate-300">
                        {draftTotalDuration.toFixed(1)}s
                      </span>
                      <button
                        type="button"
                        onClick={handleMatchDraftDuration}
                        className="text-[11px] text-amber-400 hover:text-amber-300 font-medium"
                      >
                        Fit {targetDurationSeconds}s
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                    {draftShots.map((shot, idx) => (
                      <div
                        key={shot.id}
                        className="p-2 rounded-md bg-[#0E1016] border border-white/[0.08] space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono text-slate-500 shrink-0">
                            #{idx + 1}
                          </span>
                          <input
                            type="text"
                            value={shot.title}
                            onChange={(e) =>
                              handleUpdateDraftShot(shot.id, { title: e.target.value })
                            }
                            aria-label={`Shot ${idx + 1} title`}
                            className="flex-1 min-w-0 bg-transparent border-b border-white/[0.08] text-xs font-medium text-slate-100 focus:outline-none focus:border-amber-500"
                          />
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            value={shot.durationSeconds}
                            onChange={(e) =>
                              handleUpdateDraftShot(shot.id, {
                                durationSeconds: Math.max(0.5, Number(e.target.value) || 0.5),
                              })
                            }
                            aria-label={`Shot ${idx + 1} duration seconds`}
                            className="w-14 bg-[#161922] border border-white/[0.08] rounded px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-amber-300 text-right"
                          />
                          <button
                            type="button"
                            onClick={() => handleDeleteDraftShot(shot.id)}
                            aria-label={`Remove shot ${idx + 1}`}
                            className="p-1 text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={shot.dialogue}
                          onChange={(e) =>
                            handleUpdateDraftShot(shot.id, { dialogue: e.target.value })
                          }
                          placeholder="Character dialogue..."
                          aria-label={`Shot ${idx + 1} dialogue`}
                          className="w-full bg-[#161922] border border-white/[0.06] rounded px-2 py-1 text-[11px] text-slate-200 placeholder:text-slate-500 focus:outline-none"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <select
                            value={shot.characterId || ''}
                            onChange={(e) =>
                              handleUpdateDraftShot(shot.id, {
                                characterId: e.target.value || undefined,
                              })
                            }
                            aria-label={`Shot ${idx + 1} speaker`}
                            className="bg-[#161922] border border-white/[0.06] rounded px-1.5 py-1 text-[11px] text-slate-300"
                          >
                            <option value="">No Speaker</option>
                            {characters.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          <select
                            value={shot.cameraMotion}
                            onChange={(e) =>
                              handleUpdateDraftShot(shot.id, {
                                cameraMotion: e.target.value as CameraMotion,
                              })
                            }
                            aria-label={`Shot ${idx + 1} camera motion`}
                            className="bg-[#161922] border border-white/[0.06] rounded px-1.5 py-1 text-[11px] text-slate-300"
                          >
                            <option value="dolly-in">Dolly In</option>
                            <option value="dolly-out">Dolly Out</option>
                            <option value="pan-left">Pan Left</option>
                            <option value="pan-right">Pan Right</option>
                            <option value="crane-up">Crane Up</option>
                            <option value="handheld">Handheld</option>
                            <option value="static">Static</option>
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleAddCustomShot}
                    className="w-full py-1.5 rounded border border-dashed border-white/20 text-[11px] font-medium text-slate-300 hover:text-white hover:border-white/40 flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Custom Shot</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleApplyDraftToTimeline(false)}
                      disabled={draftShots.length === 0}
                      className="py-1.5 px-2 rounded-md bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-slate-100 disabled:opacity-40"
                    >
                      Append Shots
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyDraftToTimeline(true)}
                      disabled={draftShots.length === 0}
                      className="py-1.5 px-2 rounded-md bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 disabled:opacity-40"
                    >
                      Apply Story
                    </button>
                  </div>
                </div>
              )}

              {/* Single Clip / Veo Generation with Custom Clip Duration */}
              <div className="pt-2 border-t border-white/[0.06] space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Single Clip Duration (sec)</span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={singleClipDuration}
                    onChange={(e) =>
                      setSingleClipDuration(Math.max(1, Number(e.target.value) || 1))
                    }
                    aria-label="Single clip duration in seconds"
                    className="w-16 bg-[#161922] border border-white/[0.08] rounded px-2 py-0.5 text-xs font-mono tabular-nums text-slate-100 text-right"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleGenerateFrame}
                    disabled={isGeneratingFrame}
                    className="py-2 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] disabled:opacity-50 text-slate-200 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Film className="w-3.5 h-3.5 text-amber-400" />
                    <span>{isGeneratingFrame ? 'Rendering...' : 'AI Scene Still'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerateVideo}
                    disabled={isGeneratingVideo}
                    className="py-2 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] disabled:opacity-50 text-slate-200 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Video className="w-3.5 h-3.5 text-sky-400" />
                    <span>{isGeneratingVideo ? 'Generating...' : 'Veo Video'}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <h3 className="font-medium text-slate-200">Studio Media Bin</h3>
                <span className="text-slate-500 tabular-nums">{assets.length} clips</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {assets.map((asset) => (
                  <div
                    key={asset.id}
                    className="group bg-[#161922] border border-white/[0.08] rounded-lg overflow-hidden flex flex-col"
                  >
                    <div className="relative aspect-video bg-black overflow-hidden">
                      {asset.mediaType === 'video' ? (
                        <video
                          src={asset.url}
                          muted
                          playsInline
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <img
                          src={asset.url}
                          alt={asset.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="p-2 flex flex-col gap-1.5">
                      <span className="text-[11px] font-medium text-slate-200 truncate">
                        {asset.title}
                      </span>
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>{asset.style === 'ghibli' ? 'Ghibli' : 'Realistic'}</span>
                        <button
                          type="button"
                          onClick={() => onAddAssetToTimeline(asset)}
                          aria-label={`Add ${asset.title} to timeline`}
                          className="text-amber-400 hover:text-amber-300 font-medium flex items-center gap-0.5"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {activeTab === 'cast' && (
          <>
            {/* Voice Cloning Lab */}
            <div className="space-y-2.5 pb-4 border-b border-white/[0.08]">
              <h2 className="font-['Outfit'] text-sm font-semibold text-slate-100">
                Voice Cloning Lab
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Record or upload a short speech sample to extract vocal timbre, cadence, and accent into a reusable character voice clone.
              </p>
              <input
                type="text"
                value={voiceCloneName}
                onChange={(e) => setVoiceCloneName(e.target.value)}
                aria-label="Voice clone profile name"
                placeholder="Cloned voice name"
                className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500/60"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleToggleRecordVoice}
                  disabled={isAnalyzingVoice}
                  className={`py-2 px-2.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    isRecording
                      ? 'bg-rose-500 text-white'
                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop & Clone</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" />
                      <span>{isAnalyzingVoice ? 'Cloning...' : 'Record Sample'}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => voiceFileInputRef.current?.click()}
                  disabled={isAnalyzingVoice}
                  className="py-2 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Audio</span>
                </button>
                <input
                  ref={voiceFileInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleVoiceSampleFile}
                  className="hidden"
                />
              </div>

              <div className="space-y-1.5 pt-1">
                {voiceProfiles.map((vp) => (
                  <div
                    key={vp.id}
                    className="p-2 rounded-lg bg-[#161922] border border-white/[0.06] text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-200 truncate">{vp.name}</span>
                      <span className="text-[10px] text-amber-400 shrink-0">
                        {vp.isCloned ? 'Cloned' : 'Studio'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                      {vp.pitchLabel} · {vp.cadenceLabel}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Create Custom Ghibli or Realistic Avatar */}
            <form onSubmit={handleCreateCharacter} className="space-y-2.5 pb-4 border-b border-white/[0.08]">
              <h3 className="font-['Outfit'] text-sm font-semibold text-slate-100">
                Create Character Avatar
              </h3>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#161922] rounded-lg border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setNewCharStyle('ghibli')}
                  className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
                    newCharStyle === 'ghibli'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300'
                  }`}
                >
                  Ghibli Anime
                </button>
                <button
                  type="button"
                  onClick={() => setNewCharStyle('realistic')}
                  className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
                    newCharStyle === 'realistic'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300'
                  }`}
                >
                  Realistic Avatar
                </button>
              </div>
              <input
                type="text"
                value={newCharName}
                onChange={(e) => setNewCharName(e.target.value)}
                placeholder="Character name (e.g. Sora)"
                className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500/60"
              />
              <input
                type="text"
                value={newCharRole}
                onChange={(e) => setNewCharRole(e.target.value)}
                placeholder="Look & role (e.g. Tea house poet in linen coat)"
                className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500/60"
              />
              <select
                value={newCharVoiceId}
                onChange={(e) => setNewCharVoiceId(e.target.value)}
                aria-label="Character voice profile"
                className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
              >
                {voiceProfiles.map((vp) => (
                  <option key={vp.id} value={vp.id}>
                    {vp.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={isCreatingChar || !newCharName.trim()}
                className="w-full py-2 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-45 text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <UserPlus className="w-3.5 h-3.5 text-amber-400" />
                <span>{isCreatingChar ? 'Generating Portrait...' : 'Generate Avatar & Save'}</span>
              </button>
            </form>

            {/* Cast List */}
            <div className="space-y-2">
              <h3 className="text-xs font-medium text-slate-300">Active Cast Roster</h3>
              {characters.map((char) => {
                const vp = voiceProfiles.find((v) => v.id === char.voiceProfileId);
                return (
                  <div
                    key={char.id}
                    className="flex items-center gap-2.5 p-2 rounded-lg bg-[#161922] border border-white/[0.06]"
                  >
                    <img
                      src={char.avatarUrl}
                      alt={char.name}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-md object-cover shrink-0 bg-black"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {char.name}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {char.style === 'ghibli' ? 'Ghibli Style' : 'Realistic'} · {char.role}
                      </div>
                      <div className="text-[10px] text-amber-400/90 truncate">
                        Voice: {vp?.name || 'Studio Lead'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {activeTab === 'filters' && (
          <>
            <div className="space-y-2.5 pb-4 border-b border-white/[0.08]">
              <h2 className="font-['Outfit'] text-sm font-semibold text-slate-100">
                AI Colorist & Film Looks
              </h2>
              <form onSubmit={handleAIColorist} className="space-y-2">
                <input
                  type="text"
                  value={moodPrompt}
                  onChange={(e) => setMoodPrompt(e.target.value)}
                  placeholder="Describe look (e.g. Warm Ghibli summer twilight)"
                  className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60"
                />
                <button
                  type="submit"
                  disabled={isGradingAI || !moodPrompt.trim()}
                  className="w-full py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>{isGradingAI ? 'Calibrating LUT...' : 'Generate AI Filter Grade'}</span>
                </button>
              </form>
            </div>

            <div className="space-y-2 pb-4 border-b border-white/[0.08]">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-300">Cinema & Anime Presets</span>
                <button
                  type="button"
                  onClick={() =>
                    onApplyFilterPreset(selectedClip?.filterId || 'ghibli-watercolor', true)
                  }
                  className="text-[11px] text-amber-400 hover:text-amber-300 font-medium"
                >
                  Apply Look to All Shots
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {AI_FILTER_PRESETS.map((preset) => {
                  const isActive = selectedClip?.filterId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onApplyFilterPreset(preset.id, false)}
                      className={`p-2 rounded-lg border text-left transition-colors ${
                        isActive
                          ? 'bg-amber-500/15 border-amber-500 text-amber-200'
                          : 'bg-[#161922] border-white/[0.08] text-slate-300 hover:border-white/20'
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">{preset.name}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5 capitalize">
                        {preset.category}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <Sliders className="w-3.5 h-3.5 text-amber-400" />
                <span>Manual Grading Sliders</span>
              </div>
              {(
                [
                  { key: 'exposure', label: 'Exposure', min: -50, max: 50 },
                  { key: 'contrast', label: 'Contrast', min: -50, max: 50 },
                  { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
                  { key: 'warmth', label: 'Warmth', min: -50, max: 50 },
                  { key: 'halation', label: 'Halation Bloom', min: 0, max: 100 },
                  { key: 'celOutline', label: 'Cel Outline', min: 0, max: 100 },
                  { key: 'grain', label: '35mm Grain', min: 0, max: 100 },
                  { key: 'vignette', label: 'Vignette', min: 0, max: 100 },
                ] as const
              ).map(({ key, label, min, max }) => (
                <div key={key} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300">{label}</span>
                    <span className="font-mono tabular-nums text-slate-400">
                      {activeAdjustments[key]}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    value={activeAdjustments[key]}
                    onChange={(e) => onUpdateFilterAdjustment(key, Number(e.target.value))}
                    aria-label={label}
                    className="w-full accent-amber-500 h-1.5 bg-white/10 rounded-lg cursor-pointer"
                  />
                </div>
              ))}
            </div>
          </>
        )}

        {activeTab === 'audio' && (
          <div className="space-y-4">
            <div className="space-y-2.5">
              <h2 className="font-['Outfit'] text-sm font-semibold text-slate-100">
                Lyria AI Soundtrack
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Generate a 30-second original cinema score directly onto your A2 Soundtrack timeline lane.
              </p>
              <textarea
                rows={3}
                value={musicPrompt}
                onChange={(e) => setMusicPrompt(e.target.value)}
                aria-label="Soundtrack prompt"
                className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500/60 resize-none"
              />
              <button
                type="button"
                onClick={handleGenerateMusic}
                disabled={isGeneratingMusic || !musicPrompt.trim()}
                className="w-full py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
              >
                <Music className="w-3.5 h-3.5" />
                <span>{isGeneratingMusic ? 'Composing Score...' : 'Generate AI Soundtrack'}</span>
              </button>
            </div>

            <div className="pt-4 border-t border-white/[0.08] space-y-2">
              <h3 className="text-xs font-medium text-slate-200">Import Music or Foley</h3>
              <button
                type="button"
                onClick={() => audioFileInputRef.current?.click()}
                className="w-full py-2 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-amber-400" />
                <span>Import MP3 / WAV Track</span>
              </button>
              <input
                ref={audioFileInputRef}
                type="file"
                accept="audio/*"
                onChange={handleUploadMedia}
                className="hidden"
              />
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
