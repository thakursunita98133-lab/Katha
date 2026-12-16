import React from 'react';
import {
  Cloud,
  Download,
  Film,
  Redo2,
  Undo2,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  projectTitle: string;
  onProjectTitleChange: (title: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenExport: () => void;
  onOpenCloudQueue: () => void;
  activeJobCount: number;
}

export const TopBar: React.FC<TopBarProps> = ({
  projectTitle,
  onProjectTitleChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenExport,
  onOpenCloudQueue,
  activeJobCount,
}) => {
  return (
    <header className="h-14 shrink-0 border-b border-white/[0.08] bg-[#101217] px-4 flex items-center justify-between gap-8">
      {/* Zone 1: Brand Wordmark */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="w-7 h-7 rounded-md bg-amber-500 flex items-center justify-center text-slate-950">
          <Film className="w-4 h-4" />
        </div>
        <span className="font-['Outfit'] text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          KathaFlow Studio
        </span>
      </div>

      {/* Zone 2: Project Title & History */}
      <div className="hidden md:flex items-center gap-4 min-w-0">
        <label htmlFor="project-title-input" className="sr-only">
          Project Title
        </label>
        <input
          id="project-title-input"
          type="text"
          value={projectTitle}
          onChange={(e) => onProjectTitleChange(e.target.value)}
          className="bg-transparent border border-transparent hover:border-white/[0.1] focus:border-amber-500/60 focus:bg-white/[0.03] rounded-md px-2.5 py-1 text-sm font-medium text-slate-200 focus:outline-none w-56 truncate"
          aria-label="Project title"
        />
        <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap shrink-0">
          3840×2160 · 24 fps
        </span>
        <div className="flex items-center gap-1 border-l border-white/[0.08] pl-3">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo edit"
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo edit"
            title="Redo (Ctrl+Y)"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Zone 3: Cloud Queue & Export 4K Primary Action */}
      <div className="flex items-center gap-3 shrink-0">
        <PWAInstallButton />
        <button
          type="button"
          onClick={onOpenCloudQueue}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] transition-colors whitespace-nowrap shrink-0"
        >
          <Cloud className="w-3.5 h-3.5 text-amber-400" />
          <span>Cloud Renders{activeJobCount > 0 ? ` (${activeJobCount})` : ''}</span>
        </button>
        <button
          type="button"
          onClick={onOpenExport}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-slate-950 bg-amber-500 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export 4K</span>
        </button>
      </div>
    </header>
  );
};
