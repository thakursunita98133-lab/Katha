import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Download,
  Film,
  Loader2,
  X,
} from 'lucide-react';
import { exportTimelineVideo } from '../lib/canvasRenderer';
import { calculateExportDimensions } from '../lib/timelineEngine';
import {
  CharacterProfile,
  CloudRenderJob,
  ExportFormat,
  ExportResolution,
  ExportSettings,
  TimelineClip,
  TimelineTrack,
} from '../types/studio';

interface ExportModalProps {
  isOpen: boolean;
  initialTab: 'export' | 'queue';
  projectTitle: string;
  clips: TimelineClip[];
  tracks: TimelineTrack[];
  characters: CharacterProfile[];
  includeSubtitles: boolean;
  jobs: CloudRenderJob[];
  onRefreshJobs: () => void;
  onClose: () => void;
  onError: (msg: string) => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  initialTab,
  projectTitle,
  clips,
  tracks,
  characters,
  includeSubtitles,
  jobs,
  onRefreshJobs,
  onClose,
  onError,
}) => {
  const [tab, setTab] = useState<'export' | 'queue'>(initialTab);
  const [resolution, setResolution] = useState<ExportResolution>('4k');
  const [format, setFormat] = useState<ExportFormat>('mp4');
  const [fps, setFps] = useState<24 | 30 | 60>(24);
  const [mode, setMode] = useState<'cloud' | 'local'>('cloud');
  const [bitrateMbps, setBitrateMbps] = useState<number>(35);
  const [burnSubtitles, setBurnSubtitles] = useState<boolean>(includeSubtitles);

  const [isRendering, setIsRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderStage, setRenderStage] = useState('');
  const [localDownloadUrl, setLocalDownloadUrl] = useState<string | null>(null);
  const [localActualFormat, setLocalActualFormat] = useState<ExportFormat>('mp4');
  const [completedCloudJob, setCompletedCloudJob] = useState<CloudRenderJob | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, isOpen]);

  if (!isOpen) return null;

  const dims = calculateExportDimensions(resolution);

  const handleStartRender = async () => {
    setIsRendering(true);
    setRenderProgress(2);
    setRenderStage('Initializing 4K render pipeline');
    setLocalDownloadUrl(null);
    setCompletedCloudJob(null);

    const settings: ExportSettings = {
      resolution,
      fps,
      mode,
      format,
      bitrateMbps,
      includeSubtitles: burnSubtitles,
      filename: `${projectTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${resolution}.${format}`,
    };

    try {
      let cloudJobId: string | null = null;
      if (mode === 'cloud') {
        const createRes = await fetch('/api/render/jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle,
            resolution,
            format,
            fps,
          }),
        });
        const jobData = await createRes.json();
        if (!createRes.ok) throw new Error(jobData.error || 'Could not queue cloud render job');
        cloudJobId = jobData.id;
        onRefreshJobs();
      }

      const result = await exportTimelineVideo(
        clips,
        tracks,
        characters,
        settings,
        dims,
        (pct, stage) => {
          setRenderProgress(pct);
          setRenderStage(stage);
        }
      );

      if (mode === 'cloud' && cloudJobId) {
        setRenderProgress(95);
        setRenderStage(
          format === 'mp4' && result.actualFormat !== 'mp4'
            ? 'Cloud FFmpeg mastering 4K MP4 (H.264 + AAC)'
            : 'Uploading master stream to Cloud Render storage'
        );
        const uploadRes = await fetch(`/api/render/jobs/${cloudJobId}/upload`, {
          method: 'POST',
          headers: {
            'Content-Type': result.mimeType,
            'x-source-format': result.actualFormat,
          },
          body: result.blob,
        });
        const finishedJob = await uploadRes.json();
        if (!uploadRes.ok) throw new Error(finishedJob.error || 'Cloud master upload failed');
        setRenderProgress(100);
        setRenderStage(`Cloud ${dims.label.split(' ')[0]} ${(finishedJob.format || format).toUpperCase()} Ready`);
        setCompletedCloudJob(finishedJob);
        onRefreshJobs();
      } else {
        const url = URL.createObjectURL(result.blob);
        setLocalDownloadUrl(url);
        setLocalActualFormat(result.actualFormat);
        setRenderProgress(100);
        setRenderStage(`Local ${result.actualFormat.toUpperCase()} Master Ready`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Export render failed');
    } finally {
      setIsRendering(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export and Cloud Rendering"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl bg-[#12151C] border border-white/[0.1] rounded-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-4">
            <h2 className="font-['Outfit'] text-base font-semibold text-slate-100">
              Master Export & Cloud Render
            </h2>
            <div className="flex items-center bg-[#0B0D11] p-0.5 rounded-lg border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setTab('export')}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  tab === 'export'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                New Export
              </button>
              <button
                type="button"
                onClick={() => setTab('queue')}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  tab === 'queue'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Cloud Queue ({jobs.length})
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {tab === 'export' ? (
            <>
              {/* Render Mode */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMode('cloud')}
                  className={`p-3.5 rounded-lg border text-left transition-colors ${
                    mode === 'cloud'
                      ? 'bg-amber-500/10 border-amber-500 text-slate-100'
                      : 'bg-[#171B24] border-white/[0.08] text-slate-300 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Cloud className="w-4 h-4 text-amber-400" />
                    <span>Cloud Render Server</span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Renders, masters audio, and hosts a downloadable 4K file in the Cloud Queue.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('local')}
                  className={`p-3.5 rounded-lg border text-left transition-colors ${
                    mode === 'local'
                      ? 'bg-amber-500/10 border-amber-500 text-slate-100'
                      : 'bg-[#171B24] border-white/[0.08] text-slate-300 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Film className="w-4 h-4 text-sky-400" />
                    <span>Direct Browser Export</span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Encodes MP4 or WebM directly in your browser for instant offline saving.
                  </p>
                </button>
              </div>

              {/* Resolution & Specs */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label
                    htmlFor="export-resolution"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Resolution
                  </label>
                  <select
                    id="export-resolution"
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value as ExportResolution)}
                    className="w-full bg-[#171B24] border border-white/[0.08] rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none"
                  >
                    <option value="4k">4K UHD (3840 × 2160)</option>
                    <option value="2k">2K QHD (2560 × 1440)</option>
                    <option value="1080p">1080p Full HD (1920 × 1080)</option>
                    <option value="vertical-4k">4K Vertical (2160 × 3840)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="export-format"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Container
                  </label>
                  <select
                    id="export-format"
                    value={format}
                    onChange={(e) => setFormat(e.target.value as ExportFormat)}
                    className="w-full bg-[#171B24] border border-white/[0.08] rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none"
                  >
                    <option value="mp4">MP4 (H.264 + AAC)</option>
                    <option value="webm">WebM (VP9 + Opus)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="export-fps"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Frame Rate
                  </label>
                  <select
                    id="export-fps"
                    value={fps}
                    onChange={(e) => setFps(Number(e.target.value) as 24 | 30 | 60)}
                    className="w-full bg-[#171B24] border border-white/[0.08] rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:outline-none"
                  >
                    <option value={24}>24 fps (Cinema)</option>
                    <option value={30}>30 fps (Standard)</option>
                    <option value={60}>60 fps (High Motion)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="export-bitrate"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Target Bitrate
                  </label>
                  <select
                    id="export-bitrate"
                    value={bitrateMbps}
                    onChange={(e) => setBitrateMbps(Number(e.target.value))}
                    className="w-full bg-[#171B24] border border-white/[0.08] rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:outline-none"
                  >
                    <option value={18}>18 Mbps (Web)</option>
                    <option value={35}>35 Mbps (4K Pro)</option>
                    <option value={60}>60 Mbps (Master)</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={burnSubtitles}
                  onChange={(e) => setBurnSubtitles(e.target.checked)}
                  className="accent-amber-500 rounded"
                />
                <span>Burn-in character dialogue subtitles & speaking indicator</span>
              </label>

              {/* Progress / Completed Box */}
              {(isRendering || renderProgress > 0) && (
                <div className="p-3.5 rounded-lg bg-[#171B24] border border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-200 flex items-center gap-2">
                      {isRendering ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                      {renderStage}
                    </span>
                    <span className="font-mono tabular-nums text-amber-400">
                      {renderProgress}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-black/50 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${renderProgress}%` }}
                      className="h-full bg-amber-500 transition-all duration-150"
                    />
                  </div>
                </div>
              )}

              {completedCloudJob?.downloadUrl && (
                <a
                  href={completedCloudJob.downloadUrl}
                  download
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    Download Cloud Master ({dims.width}×{dims.height} ·{' '}
                    {((completedCloudJob.fileSizeBytes || 0) / (1024 * 1024)).toFixed(2)} MB)
                  </span>
                </a>
              )}

              {localDownloadUrl && (
                <a
                  href={localDownloadUrl}
                  download={`${projectTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${resolution}.${localActualFormat}`}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Save Rendered {dims.label} ({localActualFormat.toUpperCase()})</span>
                </a>
              )}
            </>
          ) : (
            <div className="space-y-2.5">
              {jobs.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  No cloud render jobs yet. Start a 4K Cloud Render from the New Export tab.
                </div>
              ) : (
                jobs.map((job) => (
                  <div
                    key={job.id}
                    className="p-3 rounded-lg bg-[#171B24] border border-white/[0.08] flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {job.projectTitle}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                        {job.width}×{job.height} · {job.fps} fps · {job.stageLabel}
                      </div>
                    </div>
                    {job.downloadUrl ? (
                      <a
                        href={job.downloadUrl}
                        download
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </a>
                    ) : (
                      <span className="text-xs font-mono tabular-nums text-amber-400 shrink-0">
                        {job.progress}%
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {tab === 'export' && (
          <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#0F1117] flex items-center justify-between">
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              Output: {dims.width}×{dims.height} · {fps} fps · {format === 'mp4' ? 'MP4 H.264' : 'WebM VP9'}
            </span>
            <button
              type="button"
              onClick={handleStartRender}
              disabled={isRendering || clips.length === 0}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap"
            >
              {isRendering
                ? 'Rendering Master...'
                : mode === 'cloud'
                  ? `Render ${dims.label.split(' ')[0]} in Cloud`
                  : `Export ${dims.label.split(' ')[0]} Locally`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
