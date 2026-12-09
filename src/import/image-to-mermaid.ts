import { requestUrl } from 'obsidian';

export type AiProviderId = 'openai-compatible' | 'ollama' | 'gemini' | 'anthropic';

export interface AiVisionConfig {
  provider: AiProviderId;
  endpoint: string;
  model: string;
  apiKey: string;
}

export const AI_PROVIDER_DEFAULTS: Record<AiProviderId, { label: string; endpoint: string; model: string; requiresKey: boolean }> = {
  'openai-compatible': {
    label: 'OpenAI-compatible API',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
    requiresKey: true,
  },
  ollama: {
    label: 'Ollama (Local, private)',
    endpoint: 'http://localhost:11434/v1/chat/completions',
    model: 'qwen2.5vl:latest',
    requiresKey: false,
  },
  gemini: {
    label: 'Google Gemini',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models',
    model: 'gemini-2.5-flash',
    requiresKey: true,
  },
  anthropic: {
    label: 'Anthropic Claude',
    endpoint: 'https://api.anthropic.com/v1/messages',
    model: 'claude-sonnet-4-20250514',
    requiresKey: true,
  },
};

export class ImageImportError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_CONFIGURED' | 'INVALID_IMAGE' | 'API_ERROR' | 'EMPTY_OUTPUT',
  ) {
    super(message);
    this.name = 'ImageImportError';
  }
}

const SYSTEM_PROMPT = [
  'You are an expert diagram-to-Mermaid converter.',
  'Convert the provided diagram image into clean, valid, editable Mermaid syntax.',
  'Rules:',
  '1. Output ONLY the Mermaid code inside a single ```mermaid code block, with zero extra explanation.',
  '2. Choose the exact matching Mermaid diagram type (sequenceDiagram, flowchart TD/LR, stateDiagram-v2, classDiagram, erDiagram, gantt, mindmap, or pie).',
  '3. Preserve ALL text labels verbatim in their original language (Chinese, English, symbols, numbers). Use <br/> for multi-line labels.',
  '4. For sequence diagrams: include `autonumber` if steps are numbered, use `actor` for stick figures, `participant` for boxes, `->>` for solid arrows, `-->>` for dashed replies, `par`/`and`/`alt`/`else`/`opt`/`loop`/`end` for grouped blocks, and `Note over ...:` for notes.',
  '5. For flowcharts: use clear short node IDs (A, B, C...) with accurate shapes ([], (), {}, ([]), (()), [()]) and edge labels (-->|label|).',
  '6. Ensure the output compiles cleanly in Mermaid v10+ without syntax errors.',
].join('\n');

const USER_PROMPT = 'Convert this diagram image into clean, accurate Mermaid code.';

/** Strip markdown code fences or stray preamble from LLM output */
export function extractMermaidCodeFromResponse(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const fencedMermaid = trimmed.match(/```(?:mermaid)?\s*\n([\s\S]*?)```/i);
  if (fencedMermaid && fencedMermaid[1].trim()) {
    return fencedMermaid[1].trim();
  }

  return trimmed.replace(/^```(?:mermaid)?\s*/i, '').replace(/```$/, '').trim();
}

/** Convert image Blob to base64, downscaling oversized screenshots to max 1920px for speed & cost */
async function prepareImageBase64(file: Blob): Promise<{ base64: string; mimeType: string }> {
  const mime = file.type || 'image/png';

  // Downscale raster images if larger than 1920px on either edge (keeps crisp text while cutting payload)
  if (typeof createImageBitmap === 'function' && !mime.includes('svg')) {
    try {
      const bmp = await createImageBitmap(file);
      const maxSide = 1920;
      const longest = Math.max(bmp.width, bmp.height);
      if (longest > maxSide) {
        const ratio = maxSide / longest;
        const w = Math.max(1, Math.round(bmp.width * ratio));
        const h = Math.max(1, Math.round(bmp.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bmp, 0, 0, w, h);
          bmp.close();
          const dataUrl = canvas.toDataURL('image/png');
          const comma = dataUrl.indexOf(',');
          if (comma !== -1) {
            return { base64: dataUrl.slice(comma + 1), mimeType: 'image/png' };
          }
        }
      }
      bmp.close();
    } catch {
      // Fall back to raw bytes below
    }
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const safeMime = mime.startsWith('image/') && !mime.includes('svg') ? mime : 'image/png';
  return { base64: btoa(binary), mimeType: safeMime };
}

/**
 * Convert a diagram screenshot/image to Mermaid syntax using the user's configured
 * Vision AI provider via Obsidian's CORS-free `requestUrl()`.
 */
export async function convertImageToMermaid(
  file: Blob,
  config: AiVisionConfig,
): Promise<string> {
  const preset = AI_PROVIDER_DEFAULTS[config.provider] ?? AI_PROVIDER_DEFAULTS['openai-compatible'];
  const apiKey = config.apiKey.trim();
  const model = config.model.trim() || preset.model;
  const endpoint = config.endpoint.trim() || preset.endpoint;

  if (preset.requiresKey && !apiKey) {
    throw new ImageImportError(
      'Configure an AI API key (or switch to local Ollama) in Mermaid Canvas settings to convert external screenshots.',
      'NOT_CONFIGURED',
    );
  }

  const { base64, mimeType } = await prepareImageBase64(file);
  if (!base64) {
    throw new ImageImportError('Unable to read image data.', 'INVALID_IMAGE');
  }

  let rawText = '';

  if (config.provider === 'gemini') {
    const base = endpoint.replace(/\/+$/, '');
    const url = base.includes(':generateContent')
      ? base
      : `${base}/${encodeURIComponent(model)}:generateContent`;

    const res = await requestUrl({
      url,
      method: 'POST',
      contentType: 'application/json',
      headers: { 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [
          {
            role: 'user',
            parts: [
              { text: USER_PROMPT },
              { inline_data: { mime_type: mimeType, data: base64 } },
            ],
          },
        ],
        generationConfig: { temperature: 0.1 },
      }),
      throw: false,
    });

    if (res.status < 200 || res.status >= 300) {
      const msg = (res.json as { error?: { message?: string } } | undefined)?.error?.message || `HTTP ${res.status}`;
      throw new ImageImportError(`Gemini API error: ${msg}`, 'API_ERROR');
    }

    const parts = (res.json as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })
      ?.candidates?.[0]?.content?.parts;
    rawText = parts?.map((p) => p.text ?? '').join('\n') ?? '';
  } else if (config.provider === 'anthropic') {
    const res = await requestUrl({
      url: endpoint,
      method: 'POST',
      contentType: 'application/json',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        temperature: 0.1,
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: { type: 'base64', media_type: mimeType, data: base64 },
              },
              { type: 'text', text: USER_PROMPT },
            ],
          },
        ],
      }),
      throw: false,
    });

    if (res.status < 200 || res.status >= 300) {
      const msg = (res.json as { error?: { message?: string } } | undefined)?.error?.message || `HTTP ${res.status}`;
      throw new ImageImportError(`Anthropic API error: ${msg}`, 'API_ERROR');
    }

    const blocks = (res.json as { content?: Array<{ type?: string; text?: string }> })?.content;
    rawText = blocks?.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n') ?? '';
  } else {
    // OpenAI-compatible & Ollama (/v1/chat/completions)
    const headers: Record<string, string> = {};
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

    const res = await requestUrl({
      url: endpoint,
      method: 'POST',
      contentType: 'application/json',
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: USER_PROMPT },
              {
                type: 'image_url',
                image_url: { url: `data:${mimeType};base64,${base64}` },
              },
            ],
          },
        ],
      }),
      throw: false,
    });

    if (res.status < 200 || res.status >= 300) {
      const msg = (res.json as { error?: { message?: string } } | undefined)?.error?.message || `HTTP ${res.status}`;
      throw new ImageImportError(`Vision API error: ${msg}`, 'API_ERROR');
    }

    rawText =
      (res.json as { choices?: Array<{ message?: { content?: string } }> })?.choices?.[0]?.message?.content ?? '';
  }

  const code = extractMermaidCodeFromResponse(rawText);
  if (!code) {
    throw new ImageImportError('Model returned empty Mermaid code.', 'EMPTY_OUTPUT');
  }
  return code;
}
