import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { randomUUID } from 'crypto';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const RENDERS_DIR = path.resolve(process.cwd(), '.renders');
const FFMPEG_PATH =
  process.env.FFMPEG_PATH ||
  (fs.existsSync('/usr/bin/ffmpeg') ? '/usr/bin/ffmpeg' : '');

if (!fs.existsSync(RENDERS_DIR)) {
  fs.mkdirSync(RENDERS_DIR, { recursive: true });
}

// Shared Gemini SDK clients initialized strictly on server
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const mediaBetaAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    timeout: 300_000,
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

interface RenderJobRecord {
  id: string;
  projectTitle: string;
  resolution: '4k' | '2k' | '1080p' | 'vertical-4k';
  format: 'mp4' | 'webm';
  width: number;
  height: number;
  fps: number;
  status: 'queued' | 'compositing' | 'audio-mastering' | 'encoding' | 'completed' | 'failed';
  progress: number;
  stageLabel: string;
  createdAt: string;
  filePath?: string;
  downloadUrl?: string;
  fileSizeBytes?: number;
  error?: string;
}

const renderJobs = new Map<string, RenderJobRecord>();

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('API key')) {
    return {
      status: 403,
      message: 'Gemini API key is missing or unauthorized. Please check Settings > Secrets > GEMINI_API_KEY.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API quota exceeded. Please check your paid billing tier in Settings > Secrets.',
    };
  }
  return { status: 500, message: raw || 'AI request failed.' };
}

function getResolutionDimensions(resolution: RenderJobRecord['resolution']) {
  switch (resolution) {
    case '4k':
      return { width: 3840, height: 2160 };
    case '2k':
      return { width: 2560, height: 1440 };
    case 'vertical-4k':
      return { width: 2160, height: 3840 };
    case '1080p':
    default:
      return { width: 1920, height: 1080 };
  }
}

async function createApp() {
  const app = express();
  app.use('/api/ai', express.json({ limit: '45mb' }));
  app.use('/api/render/jobs', express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'kathaflow-studio',
      videoEngine: {
        ffmpegAvailable: Boolean(FFMPEG_PATH),
        mp4Transcode: Boolean(FFMPEG_PATH),
        clientMuxers: ['mp4-muxer', 'webm-muxer'],
      },
    });
  });

  // 1. AI Storyboard & Shot Breakdown (gemini-4-hydrogen)
  app.post('/api/ai/storyboard', async (req, res) => {
    try {
      const {
        concept,
        style = 'ghibli',
        characterName = 'Mei',
        sceneCount,
        targetDurationSeconds = 30,
        tone = 'Cinematic & Emotional',
        language = 'English',
        customInstructions = '',
      } = req.body ?? {};
      if (!concept || typeof concept !== 'string' || !concept.trim()) {
        res.status(400).json({ error: 'Please provide a story prompt.' });
        return;
      }

      const safeTargetDuration = Math.max(3, Math.min(3600, Number(targetDurationSeconds) || 30));
      const computedShots =
        sceneCount !== undefined
          ? Math.max(1, Math.min(12, Number(sceneCount) || 3))
          : Math.max(2, Math.min(10, Math.round(safeTargetDuration / 8)));
      const styleDesc =
        style === 'ghibli'
          ? 'Hand-painted Studio Ghibli watercolor & gouache anime cinema aesthetic'
          : 'Photorealistic 35mm Leica anamorphic cinema aesthetic';

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction:
          'You are an award-winning film director and screenwriter. Generate a structured multi-shot story sequence with natural spoken character dialogue, camera motion, AI color filter choices, and shot durations whose sum equals the requested total video duration.',
        input: `Write a ${computedShots}-shot film story with a total target duration of ${safeTargetDuration} seconds.\nStory Prompt: "${concept.trim()}"\nTone/Genre: ${tone}\nDialogue Language: ${language}\nVisual Style: ${styleDesc}\nLead Character: ${characterName}${
          customInstructions && String(customInstructions).trim()
            ? `\nCustom Director Notes: ${String(customInstructions).trim()}`
            : ''
        }`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              sequenceTitle: { type: 'string' },
              shots: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    visualPrompt: { type: 'string' },
                    dialogue: { type: 'string' },
                    durationSeconds: { type: 'number' },
                    cameraMotion: {
                      type: 'string',
                      enum: ['static', 'dolly-in', 'dolly-out', 'pan-left', 'pan-right', 'crane-up', 'handheld'],
                    },
                    filterId: {
                      type: 'string',
                      enum: ['original', 'ghibli-watercolor', 'kodak-portra', 'anamorphic-teal', 'cel-twilight', 'noir-silver'],
                    },
                  },
                  required: ['title', 'visualPrompt', 'dialogue', 'durationSeconds', 'cameraMotion', 'filterId'],
                },
              },
            },
            required: ['sequenceTitle', 'shots'],
          },
        },
      });

      const raw = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(raw);
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. AI Visual Scene or Character Portrait Generation (gemini-3.1-flash-lite-image / gemini-nano-banana-3)
  app.post('/api/ai/generate-image', async (req, res) => {
    try {
      const { prompt, style = 'ghibli', aspectRatio = '16:9', quality = 'standard' } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Image prompt is required.' });
        return;
      }

      const styledPrompt =
        style === 'ghibli'
          ? `Hand-painted Studio Ghibli style anime film still, soft gouache brushstrokes, rich nostalgic lighting: ${prompt.trim()}`
          : `Photorealistic 35mm cinema still, natural skin texture, Leica anamorphic lens bokeh, dramatic film lighting: ${prompt.trim()}`;

      const model = quality === '4k' ? 'gemini-nano-banana-3' : 'gemini-3.1-flash-lite-image';
      const interaction = await ai.interactions.create({
        model,
        input: styledPrompt,
        response_format: {
          type: 'image',
          aspect_ratio: aspectRatio === '9:16' ? '9:16' : aspectRatio === '1:1' ? '1:1' : '16:9',
          ...(model === 'gemini-nano-banana-3' ? { image_size: '2K' } : {}),
        },
        store: false,
      });

      const img = interaction.output_image;
      if (!img?.data) {
        res.status(502).json({ error: 'No image output returned by Gemini.' });
        return;
      }
      const mimeType = img.mime_type || 'image/png';
      res.json({
        imageUrl: `data:${mimeType};base64,${img.data}`,
        mimeType,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Google Flow / Veo Video Generation & Extension (gemini-omni-1.2-flash)
  app.post('/api/ai/generate-video', async (req, res) => {
    try {
      const {
        prompt,
        style = 'ghibli',
        aspectRatio = '16:9',
        duration = '5s',
        resolution = '720p',
        referenceImageBase64,
        referenceImageMimeType,
        previousInteractionId,
      } = req.body ?? {};

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Video prompt is required.' });
        return;
      }

      const styledPrompt =
        style === 'ghibli'
          ? `Hand-painted Studio Ghibli animated film shot, smooth fluid character motion, gouache backgrounds: ${prompt.trim()}`
          : `Photorealistic 35mm cinema shot, smooth camera movement, natural lighting: ${prompt.trim()}`;

      const inputContent =
        referenceImageBase64 && typeof referenceImageBase64 === 'string'
          ? [
              {
                type: 'image' as const,
                mime_type: referenceImageMimeType || 'image/jpeg',
                data: referenceImageBase64,
              },
              { type: 'text' as const, text: styledPrompt },
            ]
          : styledPrompt;

      const interaction = await mediaBetaAi.interactions.create(
        {
          model: 'gemini-omni-1.2-flash',
          ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
          input: inputContent,
          background: false,
          store: true,
          stream: false,
          response_format: {
            type: 'video',
            aspect_ratio: aspectRatio === '9:16' ? '9:16' : '16:9',
            duration,
            resolution,
          },
        },
        { timeout: 300_000 }
      );

      const videoPart = interaction.output_video;
      let videoBuffer: Buffer | null = null;
      const mimeType = videoPart?.mime_type || 'video/mp4';

      if (videoPart?.data) {
        videoBuffer = Buffer.from(videoPart.data, 'base64');
      } else if (videoPart?.uri) {
        const parsedUri = new URL(videoPart.uri);
        if (
          parsedUri.protocol !== 'https:' ||
          parsedUri.hostname !== 'generativelanguage.googleapis.com'
        ) {
          throw new Error(`Unexpected video host: ${parsedUri.origin}`);
        }
        const upstream = await fetch(parsedUri, {
          headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
        });
        if (!upstream.ok) {
          throw new Error(`Video download failed: HTTP ${upstream.status}`);
        }
        videoBuffer = Buffer.from(await upstream.arrayBuffer());
      }

      if (!videoBuffer) {
        res.status(502).json({
          error: `No video returned by model (status: ${interaction.status ?? 'unknown'})`,
        });
        return;
      }

      res.json({
        videoUrl: `data:${mimeType};base64,${videoBuffer.toString('base64')}`,
        mimeType,
        interactionId: interaction.id,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 4. AI Filter Color Grade Advisor (gemini-4-hydrogen)
  app.post('/api/ai/filter-grade', async (req, res) => {
    try {
      const { moodPrompt } = req.body ?? {};
      if (!moodPrompt || typeof moodPrompt !== 'string' || !moodPrompt.trim()) {
        res.status(400).json({ error: 'Describe the color grade or mood you want.' });
        return;
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction:
          'You are a Hollywood DI colorist. Convert a filmmaker mood description into calibrated color grading parameters.',
        input: `Create color grading adjustments for: "${moodPrompt.trim()}"`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              presetName: { type: 'string' },
              rationale: { type: 'string' },
              adjustments: {
                type: 'object',
                properties: {
                  exposure: { type: 'integer' },
                  contrast: { type: 'integer' },
                  saturation: { type: 'integer' },
                  warmth: { type: 'integer' },
                  grain: { type: 'integer' },
                  halation: { type: 'integer' },
                  vignette: { type: 'integer' },
                  celOutline: { type: 'integer' },
                },
                required: [
                  'exposure',
                  'contrast',
                  'saturation',
                  'warmth',
                  'grain',
                  'halation',
                  'vignette',
                  'celOutline',
                ],
              },
            },
            required: ['presetName', 'rationale', 'adjustments'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 5. Voice Cloning Sample Analysis (gemini-3.5-transcribe + gemini-4-hydrogen)
  app.post('/api/ai/analyze-voice', async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm', voiceName = 'Cloned Voice' } = req.body ?? {};
      if (!audioBase64 || typeof audioBase64 !== 'string') {
        res.status(400).json({ error: 'Voice audio sample data is required.' });
        return;
      }

      const transcriptRes = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          { type: 'audio', data: audioBase64, mime_type: mimeType },
          { type: 'text', text: 'Transcribe this voice sample verbatim.' },
        ],
        store: false,
      });

      const transcript = transcriptRes.output_text?.trim() || '';

      const profileRes = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction:
          'You are an expert voice casting director. Analyze a speaker audio clip and map it to a high-fidelity voice synthesis persona.',
        input: [
          { type: 'audio', data: audioBase64, mime_type: mimeType },
          {
            type: 'text',
            text: `Analyze this speaker's vocal timbre, pitch, cadence, warmth, and accent for voice cloning profile "${voiceName}". Select the closest baseVoice from Kore, Puck, Charon, Fenrir, Zephyr.`,
          },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              baseVoice: {
                type: 'string',
                enum: ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'],
              },
              stylePrompt: { type: 'string' },
              pitchLabel: { type: 'string' },
              cadenceLabel: { type: 'string' },
              accentLabel: { type: 'string' },
            },
            required: ['baseVoice', 'stylePrompt', 'pitchLabel', 'cadenceLabel', 'accentLabel'],
          },
        },
      });

      const profile = JSON.parse(profileRes.output_text?.trim() || '{}');
      res.json({
        name: voiceName,
        sampleTranscript: transcript,
        ...profile,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 6. Character Dialogue Synthesis (gemini-3.8-flash-tts)
  app.post('/api/ai/dialogue', async (req, res) => {
    try {
      const {
        text,
        speakerName = 'Mei',
        voice = 'Kore',
        stylePrompt = 'Expressive cinematic voice acting',
      } = req.body ?? {};

      if (!text || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Dialogue text is required.' });
        return;
      }

      const allowedVoices = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
      const safeVoice = allowedVoices.has(voice) ? voice : 'Kore';

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-tts',
        input: [
          {
            type: 'text',
            text: `${speakerName}: ${text.trim()}`,
            annotations: [
              {
                type: 'speech_metadata',
                speaker: speakerName,
                style: stylePrompt,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: {
            speakers: [
              {
                speaker: speakerName,
                voice: safeVoice,
              },
            ],
          },
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'No dialogue audio returned by TTS model.' });
        return;
      }

      res.json({
        audioUrl: `data:${audio.mime_type || 'audio/wav'};base64,${audio.data}`,
        mimeType: audio.mime_type || 'audio/wav',
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 7. AI Soundtrack Music Generation (lyria-3-clip-preview)
  app.post('/api/ai/music', async (req, res) => {
    try {
      const { prompt } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Soundtrack prompt is required.' });
        return;
      }

      const response = await mediaBetaAi.models.generateContentStream({
        model: 'lyria-3-clip-preview',
        contents: `Generate a 30-second cinematic soundtrack: ${prompt.trim()}`,
      });

      const audioChunks: Buffer[] = [];
      let mimeType = 'audio/mpeg';

      for await (const chunk of response) {
        const parts = chunk.candidates?.[0]?.content?.parts;
        if (!parts) continue;
        for (const part of parts) {
          if (part.inlineData?.data) {
            if (audioChunks.length === 0 && part.inlineData.mimeType) {
              mimeType = part.inlineData.mimeType;
            }
            audioChunks.push(Buffer.from(part.inlineData.data, 'base64'));
          }
        }
      }

      if (audioChunks.length === 0) {
        res.status(502).json({ error: 'No music audio returned by Lyria.' });
        return;
      }

      const audioBase64 = Buffer.concat(audioChunks).toString('base64');
      res.json({
        audioUrl: `data:${mimeType};base64,${audioBase64}`,
        mimeType,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 8. Cloud Render Job Queue & 4K Master Storage
  app.get('/api/render/jobs', (_req, res) => {
    const list = Array.from(renderJobs.values())
      .map(({ filePath: _fp, ...pub }) => pub)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ jobs: list });
  });

  app.post('/api/render/jobs', (req, res) => {
    const {
      projectTitle = 'KathaFlow Master',
      resolution = '4k',
      format = 'mp4',
      fps = 24,
    } = req.body ?? {};

    const validRes = ['4k', '2k', '1080p', 'vertical-4k'].includes(resolution)
      ? (resolution as RenderJobRecord['resolution'])
      : '4k';
    const validFormat: 'mp4' | 'webm' = format === 'webm' ? 'webm' : 'mp4';
    const { width, height } = getResolutionDimensions(validRes);
    const id = randomUUID().slice(0, 8);

    const job: RenderJobRecord = {
      id,
      projectTitle: String(projectTitle).slice(0, 80),
      resolution: validRes,
      format: validFormat,
      width,
      height,
      fps: Number(fps) || 24,
      status: 'queued',
      progress: 8,
      stageLabel: 'Allocated Cloud GPU Node',
      createdAt: new Date().toISOString(),
    };
    renderJobs.set(id, job);
    res.status(201).json(job);
  });

  app.post(
    '/api/render/jobs/:id/upload',
    express.raw({ type: '*/*', limit: '250mb' }),
    async (req, res) => {
      const job = renderJobs.get(req.params.id);
      if (!job) {
        res.status(404).json({ error: 'Render job not found.' });
        return;
      }

      try {
        const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (bodyBuffer.length === 0) {
          job.status = 'failed';
          job.error = 'Empty render payload received.';
          res.status(400).json({ error: job.error });
          return;
        }

        const sourceFormatHeader = String(req.headers['x-source-format'] || '').toLowerCase();
        const sourceExt =
          sourceFormatHeader === 'mp4' || req.headers['content-type'] === 'video/mp4'
            ? 'mp4'
            : 'webm';

        job.status = 'audio-mastering';
        job.progress = 72;
        job.stageLabel = 'Mastering 48kHz Audio & Subtitles';

        const rawPath = path.join(RENDERS_DIR, `${job.id}_src.${sourceExt}`);
        await fs.promises.writeFile(rawPath, bodyBuffer);

        let finalPath = rawPath;
        let finalFormat: 'mp4' | 'webm' = sourceExt;

        if (job.format === 'mp4' && sourceExt !== 'mp4' && FFMPEG_PATH) {
          job.status = 'encoding';
          job.progress = 88;
          job.stageLabel = `Transcoding ${job.width}×${job.height} MP4 (H.264 + AAC)`;
          const mp4Path = path.join(RENDERS_DIR, `${job.id}.mp4`);
          await execFileAsync(
            FFMPEG_PATH,
            [
              '-y',
              '-i',
              rawPath,
              '-c:v',
              'libx264',
              '-preset',
              'fast',
              '-crf',
              '18',
              '-pix_fmt',
              'yuv420p',
              '-c:a',
              'aac',
              '-b:a',
              '192k',
              '-movflags',
              '+faststart',
              mp4Path,
            ],
            { timeout: 180_000 }
          );
          await fs.promises.unlink(rawPath).catch(() => {});
          finalPath = mp4Path;
          finalFormat = 'mp4';
        } else if (job.format === 'webm' && sourceExt !== 'webm' && FFMPEG_PATH) {
          job.status = 'encoding';
          job.progress = 88;
          job.stageLabel = `Transcoding ${job.width}×${job.height} WebM (VP9)`;
          const webmPath = path.join(RENDERS_DIR, `${job.id}.webm`);
          await execFileAsync(
            FFMPEG_PATH,
            ['-y', '-i', rawPath, '-c:v', 'libvpx-vp9', '-crf', '24', '-b:v', '0', '-c:a', 'libopus', webmPath],
            { timeout: 180_000 }
          );
          await fs.promises.unlink(rawPath).catch(() => {});
          finalPath = webmPath;
          finalFormat = 'webm';
        } else {
          finalPath = path.join(RENDERS_DIR, `${job.id}.${sourceExt}`);
          await fs.promises.rename(rawPath, finalPath);
        }

        const stat = await fs.promises.stat(finalPath);
        job.format = finalFormat;
        job.status = 'completed';
        job.progress = 100;
        job.stageLabel = `Ready for Download (${finalFormat.toUpperCase()})`;
        job.filePath = finalPath;
        job.fileSizeBytes = stat.size;
        job.downloadUrl = `/api/render/download/${job.id}`;

        const { filePath: _fp, ...pub } = job;
        res.json(pub);
      } catch (err) {
        job.status = 'failed';
        job.error = err instanceof Error ? err.message : 'Cloud upload failed.';
        res.status(500).json({ error: job.error });
      }
    }
  );

  app.get('/api/render/jobs/:id', (req, res) => {
    const job = renderJobs.get(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Render job not found.' });
      return;
    }
    const { filePath: _fp, ...pub } = job;
    res.json(pub);
  });

  app.get('/api/render/download/:id', (req, res) => {
    const job = renderJobs.get(req.params.id);
    if (!job || !job.filePath || !fs.existsSync(job.filePath)) {
      res.status(404).json({ error: 'Rendered master not found.' });
      return;
    }
    const safeName = job.projectTitle.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'kathaflow';
    const ext = job.format === 'mp4' ? 'mp4' : 'webm';
    res.setHeader('Content-Type', ext === 'mp4' ? 'video/mp4' : 'video/webm');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName}_${job.resolution}_${job.id}.${ext}"`
    );
    fs.createReadStream(job.filePath).pipe(res);
  });

  const httpServer = http.createServer(app);

  if (IS_PRODUCTION) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== "undefined") {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`KathaFlow Studio server running at http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start KathaFlow Studio server:', err);
  process.exit(1);
});
