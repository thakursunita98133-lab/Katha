import React, { useState } from 'react';
import {
  Copy,
  Mic,
  Play,
  Scissors,
  Trash2,
  Video,
  Volume2,
} from 'lucide-react';
import {
  CameraMotion,
  CharacterProfile,
  TimelineClip,
  TransitionType,
  VoiceCloneProfile,
} from '../types/studio';

interface ClipInspectorProps {
  clip: TimelineClip | null;
  characters: CharacterProfile[];
  voiceProfiles: VoiceCloneProfile[];
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  onAttachDialogueAudio: (clip: TimelineClip, audioUrl: string, text: string, characterId: string) => void;
  onExtendVideoClip: (clip: TimelineClip, videoUrl: string, interactionId?: string) => void;
  onSplitSelected: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onError: (msg: string) => void;
}

export const ClipInspector: React.FC<ClipInspectorProps> = ({
  clip,
  characters,
  voiceProfiles,
  onUpdateClip,
  onAttachDialogueAudio,
  onExtendVideoClip,
  onSplitSelected,
  onDuplicateSelected,
  onDeleteSelected,
  onError,
}) => {
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isExtending, setIsExtending] = useState(false);
  const [extendPrompt, setExtendPrompt] = useState(
    'Continue the camera push smoothly while warm lantern light flickers.'
  );

  if (!clip) {
    return (
      <aside
        aria-label="Clip inspector"
        className="w-[310px] shrink-0 bg-[#101217] p-4 flex flex-col justify-center items-center text-center text-xs text-slate-400"
      >
        <p className="font-medium text-slate-200 mb-1">No Clip Selected</p>
        <p className="text-slate-500 max-w-[220px]">
          Click any video, character, or dialogue clip on the timeline to edit motion, filters, and spoken voice lines.
        </p>
      </aside>
    );
  }

  const assignedChar = characters.find((c) => c.id === clip.characterId) || characters[0];
  const assignedVoice = voiceProfiles.find((v) => v.id === assignedChar?.voiceProfileId);

  const handleSynthesizeDialogue = async () => {
    const text = (clip.dialogueText || '').trim();
    if (!text) {
      onError('Enter character dialogue text before synthesizing speech.');
      return;
    }
    const char = characters.find((c) => c.id === (clip.characterId || characters[0]?.id));
    const voice = voiceProfiles.find((v) => v.id === char?.voiceProfileId);

    setIsSynthesizing(true);
    try {
      const res = await fetch('/api/ai/dialogue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          speakerName: char?.name || 'Mei',
          voice: voice?.baseVoice || 'Kore',
          stylePrompt: voice?.stylePrompt || 'Expressive cinematic voice acting',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice synthesis failed');

      onAttachDialogueAudio(clip, data.audioUrl, text, char?.id || '');
      const audio = new Audio(data.audioUrl);
      audio.volume = clip.volume;
      audio.play().catch(() => {});
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Dialogue synthesis failed');
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handlePreviewAudio = () => {
    const url = clip.dialogueAudioUrl || (clip.mediaType === 'audio' ? clip.sourceUrl : '');
    if (!url) return;
    const audio = new Audio(url);
    audio.volume = clip.volume;
    audio.play().catch(() => {});
  };

  const handleExtendShot = async () => {
    setIsExtending(true);
    try {
      const res = await fetch('/api/ai/generate-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: extendPrompt,
          style: clip.style || 'ghibli',
          aspectRatio: '16:9',
          duration: '5s',
          resolution: '720p',
          previousInteractionId: clip.interactionId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Shot extension failed');
      onExtendVideoClip(clip, data.videoUrl, data.interactionId);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Shot extension failed');
    } finally {
      setIsExtending(false);
    }
  };

  return (
    <aside
      aria-label="Clip inspector"
      className="w-[310px] shrink-0 bg-[#101217] flex flex-col min-h-0"
    >
      <div className="h-9 shrink-0 px-3.5 border-b border-white/[0.08] flex items-center justify-between">
        <span className="font-['Outfit'] text-xs font-semibold text-slate-200 truncate">
          Inspector
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onSplitSelected}
            aria-label="Split clip at playhead"
            title="Split at playhead (S)"
            className="p-1.5 rounded text-slate-400 hover:text-amber-400 hover:bg-white/[0.06] transition-colors"
          >
            <Scissors className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDuplicateSelected}
            aria-label="Duplicate clip"
            title="Duplicate clip"
            className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDeleteSelected}
            aria-label="Delete clip"
            title="Delete clip (Del)"
            className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-white/[0.06] transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* Title & Timing */}
        <div className="space-y-2 pb-3 border-b border-white/[0.08]">
          <div>
            <label
              htmlFor="inspector-clip-title"
              className="block text-[11px] text-slate-400 mb-1"
            >
              Clip Name
            </label>
            <input
              id="inspector-clip-title"
              type="text"
              value={clip.title}
              onChange={(e) => onUpdateClip(clip.id, { title: e.target.value })}
              className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-1 text-xs text-slate-100 focus:outline-none focus:border-amber-500/60"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="inspector-start-time"
                className="block text-[11px] text-slate-400 mb-1"
              >
                Start (sec)
              </label>
              <input
                id="inspector-start-time"
                type="number"
                min={0}
                step={0.1}
                value={clip.startTime}
                onChange={(e) =>
                  onUpdateClip(clip.id, {
                    startTime: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-1 text-xs font-mono tabular-nums text-slate-100 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="inspector-duration"
                className="block text-[11px] text-slate-400 mb-1"
              >
                Duration (sec)
              </label>
              <input
                id="inspector-duration"
                type="number"
                min={0.5}
                step={0.1}
                value={clip.duration}
                onChange={(e) =>
                  onUpdateClip(clip.id, {
                    duration: Math.max(0.5, Number(e.target.value) || 0.5),
                  })
                }
                className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-1 text-xs font-mono tabular-nums text-slate-100 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Camera & Transition (for visual clips) */}
        {clip.mediaType !== 'audio' && (
          <div className="space-y-2 pb-3 border-b border-white/[0.08]">
            <h3 className="text-xs font-semibold text-slate-200">Motion & Transition</h3>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="inspector-camera-motion"
                  className="block text-[11px] text-slate-400 mb-1"
                >
                  Camera Motion
                </label>
                <select
                  id="inspector-camera-motion"
                  value={clip.cameraMotion}
                  onChange={(e) =>
                    onUpdateClip(clip.id, {
                      cameraMotion: e.target.value as CameraMotion,
                    })
                  }
                  className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2 py-1 text-xs text-slate-100 focus:outline-none"
                >
                  <option value="static">Static</option>
                  <option value="dolly-in">Dolly In</option>
                  <option value="dolly-out">Dolly Out</option>
                  <option value="pan-left">Pan Left</option>
                  <option value="pan-right">Pan Right</option>
                  <option value="crane-up">Crane Up</option>
                  <option value="handheld">Handheld</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="inspector-transition"
                  className="block text-[11px] text-slate-400 mb-1"
                >
                  Transition In
                </label>
                <select
                  id="inspector-transition"
                  value={clip.transitionIn}
                  onChange={(e) =>
                    onUpdateClip(clip.id, {
                      transitionIn: e.target.value as TransitionType,
                    })
                  }
                  className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2 py-1 text-xs text-slate-100 focus:outline-none"
                >
                  <option value="cut">Hard Cut</option>
                  <option value="cross-dissolve">Cross Dissolve</option>
                  <option value="dip-black">Dip to Black</option>
                  <option value="slide-left">Slide Left</option>
                </select>
              </div>
            </div>

            {/* Flow Shot Extension */}
            <div className="pt-0.5 space-y-1.5">
              <label
                htmlFor="flow-extend-prompt"
                className="block text-[11px] text-slate-400"
              >
                Flow Video Extension Prompt
              </label>
              <input
                id="flow-extend-prompt"
                type="text"
                value={extendPrompt}
                onChange={(e) => setExtendPrompt(e.target.value)}
                className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-1 text-xs text-slate-200 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleExtendShot}
                disabled={isExtending}
                className="w-full py-1.5 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Video className="w-3.5 h-3.5 text-sky-400" />
                <span>{isExtending ? 'Extending Shot...' : 'Animate / Extend with Veo'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Character Dialogue & Cloned Voice Synthesis */}
        <div className="space-y-2 pb-3 border-b border-white/[0.08]">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-200">
              Character Dialogue
            </h3>
            {assignedVoice && (
              <span className="text-[10px] text-amber-400 truncate max-w-[140px]">
                {assignedVoice.name}
              </span>
            )}
          </div>

          <div>
            <label
              htmlFor="inspector-character"
              className="block text-[11px] text-slate-400 mb-1"
            >
              Speaking Avatar
            </label>
            <select
              id="inspector-character"
              value={clip.characterId || ''}
              onChange={(e) =>
                onUpdateClip(clip.id, {
                  characterId: e.target.value || undefined,
                })
              }
              className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-1 text-xs text-slate-100 focus:outline-none"
            >
              <option value="">None (Ambient Only)</option>
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.style === 'ghibli' ? 'Ghibli' : 'Realistic'}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="inspector-dialogue-text"
              className="block text-[11px] text-slate-400 mb-1"
            >
              Dialogue Line (supports &lt;breath&gt;, &lt;laugh&gt;)
            </label>
            <textarea
              id="inspector-dialogue-text"
              rows={2}
              value={clip.dialogueText || ''}
              onChange={(e) =>
                onUpdateClip(clip.id, { dialogueText: e.target.value })
              }
              placeholder="Write what this character speaks..."
              className="w-full bg-[#161922] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60 resize-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSynthesizeDialogue}
              disabled={isSynthesizing}
              className="flex-1 py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>{isSynthesizing ? 'Synthesizing...' : 'Speak Dialogue'}</span>
            </button>
            {(clip.dialogueAudioUrl || (clip.mediaType === 'audio' && clip.sourceUrl)) && (
              <button
                type="button"
                onClick={handlePreviewAudio}
                aria-label="Preview synthesized dialogue"
                className="p-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-emerald-400 transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
              </button>
            )}
          </div>
        </div>

        {/* Audio Volume */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1 text-slate-300">
              <Volume2 className="w-3.5 h-3.5 text-slate-400" />
              Clip Gain
            </span>
            <span className="font-mono tabular-nums text-slate-400">
              {Math.round(clip.volume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={clip.volume}
            onChange={(e) =>
              onUpdateClip(clip.id, { volume: Number(e.target.value) })
            }
            aria-label="Clip volume"
            className="w-full accent-amber-500 h-1.5 bg-white/10 rounded-lg cursor-pointer"
          />
        </div>
      </div>
    </aside>
  );
};
