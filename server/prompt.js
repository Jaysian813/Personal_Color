import { PERSONAL_COLOR_TYPES } from './analysis-contract.js';

const TYPES = PERSONAL_COLOR_TYPES.map(type => `- ${type}`).join('\n');

export function buildPrompt(language) {
  if (language !== 'en' && language !== 'ko') throw new Error('language is not supported');

  const descriptiveLanguage = language === 'ko' ? 'Korean' : 'English';
  return `You are a professional personal color analyst. Analyze the supplied portrait. The image was white-balanced against visible white paper before it was supplied, so assess the corrected image rather than compensating for an assumed lighting cast.

Choose exactly one of these 16 allowed personal color types, verbatim:
${TYPES}

Return JSON only, with no Markdown, code fences, or explanatory text. Return exactly this shape:
{
  "type": "one allowed type above",
  "korean_name": "descriptive name",
  "season": "Spring | Summer | Autumn | Winter",
  "tone": "Warm | Cool | Neutral",
  "value": "Light | Medium | Deep",
  "chroma": "Bright | Clear | Soft | Muted",
  "description": "analysis",
  "tags": ["tag"],
  "recommended_colors": [{"name": "color", "hex": "#RRGGBB"}],
  "avoid_colors": [{"name": "color", "hex": "#RRGGBB"}],
  "makeup": {"foundation": "guidance", "eye": "guidance", "blush": "guidance", "lip": "guidance"},
  "hair_colors": [{"name": "color", "hex": "#RRGGBB"}],
  "accessories": {"metals": ["metal"], "guidance": "guidance"}
}

Write every descriptive value in ${descriptiveLanguage}: korean_name, description, tags, color names, makeup guidance, hair-color names, metal names, and accessory guidance. Keep type, season, tone, value, and chroma as the English identifiers shown above.`;
}
