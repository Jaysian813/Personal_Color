import { validateAnalyzeRequest } from '../server/analysis-contract.js';
import { requestAnthropicAnalysis } from '../server/anthropic-client.js';
import { productionLimiter } from '../server/rate-limit.js';

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function clientIp(headers = {}) {
  const forwarded = headers['x-forwarded-for'];
  const firstForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof firstForwarded === 'string' && firstForwarded.trim()) {
    return firstForwarded.split(',')[0].trim();
  }

  const realIp = headers['x-real-ip'];
  const firstRealIp = Array.isArray(realIp) ? realIp[0] : realIp;
  return typeof firstRealIp === 'string' && firstRealIp.trim()
    ? firstRealIp.trim()
    : 'unknown';
}

export function createAnalyzeHandler({ limiter, analyze }) {
  return async function analyzeHandler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      sendJson(res, 405, { error: 'Method not allowed.' });
      return;
    }

    const budget = limiter.consume(clientIp(req.headers));
    if (!budget.allowed) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(budget.retryAfterMs / 1_000))));
      sendJson(res, 429, { error: 'Too many requests. Please try again later.' });
      return;
    }

    let request;
    try {
      request = validateAnalyzeRequest(req.body);
    } catch (error) {
      sendJson(res, 400, {
        error: error instanceof Error ? error.message : 'Invalid request.',
      });
      return;
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (typeof apiKey !== 'string' || apiKey.trim().length === 0) {
      sendJson(res, 500, { error: 'Analysis service is not configured.' });
      return;
    }

    try {
      const result = await analyze({ ...request, apiKey });
      sendJson(res, 200, result);
    } catch (error) {
      if (error?.code === 'UPSTREAM_TIMEOUT') {
        sendJson(res, 504, { error: 'Analysis service timed out. Please try again.' });
        return;
      }
      if (error?.code === 'UPSTREAM_INVALID_RESPONSE') {
        sendJson(res, 502, { error: 'Analysis service returned an invalid response.' });
        return;
      }
      sendJson(res, 502, { error: 'Analysis service is temporarily unavailable.' });
    }
  };
}

export default createAnalyzeHandler({
  limiter: productionLimiter,
  analyze: requestAnthropicAnalysis,
});
