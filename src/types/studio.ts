export type AvatarStyle = 'ghibli' | 'realistic';

export type TrackType = 'video' | 'overlay' | 'dialogue' | 'audio';

export type CameraMotion =
  | 'static'
  | 'dolly-in'
  | 'dolly-out'
  | 'pan-left'
  | 'pan-right'
  | 'crane-up'
  | 'handheld';

export type TransitionType = 'cut' | 'cross-dissolve' | 'dip-black' | 'slide-left';

export type AspectRatio = '16:9' | '9:16';

export interface FilterAdjustments {
  exposure: number; // -50 to 50
  contrast: number; // -50 to 50
  saturation: number; // -100 to 100
  warmth: number; // -50 to 50
  grain: number; // 0 to 100
  halation: number; // 0 to 100
  vignette: number; // 0 to 100
  celOutline: number; // 0 to 100
}

export interface AIFilterPreset {
  id: string;
  name: string;
  category: 'anime' | 'cinema' | 'mood';
  description: string;
  adjustments: FilterAdjustments;
}

export interface VoiceCloneProfile {
  id: string;
  name: string;
  baseVoice: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  stylePrompt: string;
  pitchLabel: string;
  cadenceLabel: string;
  accentLabel: string;
  sampleTranscript?: string;
  isCloned: boolean;
}

export interface CharacterProfile {
  id: string;
  name: string;
  role: string;
  style: AvatarStyle;
  avatarUrl: string;
  voiceProfileId: string;
  visualPrompt: string;
}

export interface TimelineTrack {
  id: string;
  name: string;
  type: TrackType;
  muted: boolean;
  locked: boolean;
  visible: boolean;
}

export interface TimelineClip {
  id: string;
  trackId: string;
  title: string;
  kind: 'scene' | 'video' | 'character' | 'dialogue' | 'music';
  startTime: number; // seconds on timeline
  duration: number; // seconds on timeline
  mediaOffset: number; // trim in-point inside source media
  sourceUrl: string;
  mediaType: 'image' | 'video' | 'audio';
  characterId?: string;
  dialogueText?: string;
  dialogueAudioUrl?: string;
  cameraMotion: CameraMotion;
  transitionIn: TransitionType;
  filterId: string;
  filterAdjustments: FilterAdjustments;
  volume: number; // 0..1
  opacity: number; // 0..1
  waveform?: number[];
  interactionId?: string; // stored interaction id for Omni video extension
  prompt?: string;
  style?: AvatarStyle;
}

export interface MediaAsset {
  id: string;
  title: string;
  mediaType: 'image' | 'video' | 'audio';
  url: string;
  duration: number;
  style?: AvatarStyle;
  prompt?: string;
  interactionId?: string;
  createdAt: number;
}

export type ExportResolution = '4k' | '2k' | '1080p' | 'vertical-4k';

export type ExportFormat = 'mp4' | 'webm';

export interface ExportSettings {
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  mode: 'cloud' | 'local';
  format?: ExportFormat;
  bitrateMbps: number;
  includeSubtitles: boolean;
  filename: string;
}

export interface CloudRenderJob {
  id: string;
  projectTitle: string;
  resolution: ExportResolution;
  format?: ExportFormat;
  width: number;
  height: number;
  fps: number;
  status: 'queued' | 'compositing' | 'audio-mastering' | 'encoding' | 'completed' | 'failed';
  progress: number;
  stageLabel: string;
  createdAt: string;
  downloadUrl?: string;
  fileSizeBytes?: number;
  error?: string;
}
