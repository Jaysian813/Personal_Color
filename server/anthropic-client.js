import { normalizeAnalysisResult } from './analysis-contract.js';
import { buildPrompt } from './prompt.js';

const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-6';
const DEFAULT_TIMEOUT_MS = 30_000;

class AnalysisServiceError extends Error {
  constructor(code) {
    super('Analysis service request failed');
    this.name = 'AnalysisServiceError';
    this.code = code;
  }
}

function stripOptionalJsonFence(value) {
  const trimmed = value.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1] : trimmed;
}

function invalidResponse() {
  return new AnalysisServiceError('UPSTREAM_INVALID_RESPONSE');
}

export async function requestAnthropicAnalysis({
  image,
  language,
  apiKey,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response;
    try {
      response = await fetchImpl(CLAUDE_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 2048,
          messages: [{
            role: 'user',
            content: [
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: 'image/jpeg',
                  data: image,
                },
              },
              { type: 'text', text: buildPrompt(language) },
            ],
          }],
        }),
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted || error?.name === 'AbortError') {
        throw new AnalysisServiceError('UPSTREAM_TIMEOUT');
      }
      throw new AnalysisServiceError('UPSTREAM_NETWORK');
    }

    if (response.status === 401 || response.status === 403) {
      throw new AnalysisServiceError('UPSTREAM_AUTH');
    }
    if (response.status === 429) {
      throw new AnalysisServiceError('UPSTREAM_RATE_LIMIT');
    }
    if (!response.ok) {
      throw new AnalysisServiceError('UPSTREAM_HTTP');
    }

    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      if (controller.signal.aborted || error?.name === 'AbortError') {
        throw new AnalysisServiceError('UPSTREAM_TIMEOUT');
      }
      throw invalidResponse();
    }

    const text = payload?.content?.find(block => block?.type === 'text')?.text;
    if (typeof text !== 'string') throw invalidResponse();

    try {
      return normalizeAnalysisResult(JSON.parse(stripOptionalJsonFence(text)));
    } catch {
      throw invalidResponse();
    }
  } finally {
    clearTimeout(timeout);
  }
}
