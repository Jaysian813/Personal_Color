const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-6';

const PROMPT = `You are a professional Korean personal color analyst (퍼스널컬러 전문가).

Analyze the person's skin undertone (warm/cool/neutral), skin clarity (clear/soft/muted), contrast level (high/low), and any visible eye or hair color.

Based on this, classify them into one of these 16 Korean personal color types:
  Spring: Light Spring, Bright Spring, True Spring, Warm Spring
  Summer: Light Summer, Soft Summer, True Summer, Cool Summer
  Autumn: Soft Autumn, True Autumn, Dark Autumn, Warm Autumn
  Winter: Clear Winter, True Winter, Dark Winter, Cool Winter

Respond ONLY in this JSON format (no markdown, no extra text):
{
  "type": "Light Spring",
  "korean_name": "라이트 스프링",
  "season": "Spring",
  "tone": "Warm",
  "description": "A 2-3 sentence description of this type's characteristics and why this person fits it.",
  "recommended_colors": [
    { "name": "Peach", "hex": "#FFCBA4" },
    { "name": "Butter Yellow", "hex": "#FFD580" },
    { "name": "Apricot", "hex": "#F4A261" },
    { "name": "Sky Blue", "hex": "#A8DADC" },
    { "name": "Mint", "hex": "#C9F0C8" },
    { "name": "Blush Pink", "hex": "#F9C6CC" },
    { "name": "Ivory", "hex": "#E8D5C4" }
  ],
  "avoid_colors": [
    { "name": "Black", "hex": "#111111" },
    { "name": "Indigo", "hex": "#4B0082" },
    { "name": "Dark Red", "hex": "#8B0000" },
    { "name": "Olive", "hex": "#556B2F" }
  ],
  "makeup": {
    "foundation": "Warm beige with peachy undertone",
    "lip": "Coral pink, apricot nude",
    "blush": "Peachy pink, warm rose",
    "eye": "Champagne, warm brown, peach"
  },
  "hair": ["Honey Brown", "Warm Beige Blonde", "Golden Caramel", "Light Chestnut"]
}`;

const INSPIRATION = {
  Spring: {
    outfits: [
      'https://picsum.photos/seed/spring-outfit-1/300/400',
      'https://picsum.photos/seed/spring-outfit-2/300/400',
      'https://picsum.photos/seed/spring-outfit-3/300/400',
    ],
    makeup: [
      'https://picsum.photos/seed/spring-makeup-1/300/400',
      'https://picsum.photos/seed/spring-makeup-2/300/400',
      'https://picsum.photos/seed/spring-makeup-3/300/400',
    ],
  },
  Summer: {
    outfits: [
      'https://picsum.photos/seed/summer-outfit-1/300/400',
      'https://picsum.photos/seed/summer-outfit-2/300/400',
      'https://picsum.photos/seed/summer-outfit-3/300/400',
    ],
    makeup: [
      'https://picsum.photos/seed/summer-makeup-1/300/400',
      'https://picsum.photos/seed/summer-makeup-2/300/400',
      'https://picsum.photos/seed/summer-makeup-3/300/400',
    ],
  },
  Autumn: {
    outfits: [
      'https://picsum.photos/seed/autumn-outfit-1/300/400',
      'https://picsum.photos/seed/autumn-outfit-2/300/400',
      'https://picsum.photos/seed/autumn-outfit-3/300/400',
    ],
    makeup: [
      'https://picsum.photos/seed/autumn-makeup-1/300/400',
      'https://picsum.photos/seed/autumn-makeup-2/300/400',
      'https://picsum.photos/seed/autumn-makeup-3/300/400',
    ],
  },
  Winter: {
    outfits: [
      'https://picsum.photos/seed/winter-outfit-1/300/400',
      'https://picsum.photos/seed/winter-outfit-2/300/400',
      'https://picsum.photos/seed/winter-outfit-3/300/400',
    ],
    makeup: [
      'https://picsum.photos/seed/winter-makeup-1/300/400',
      'https://picsum.photos/seed/winter-makeup-2/300/400',
      'https://picsum.photos/seed/winter-makeup-3/300/400',
    ],
  },
};

async function analyzeImage(base64, apiKey) {
  let response;
  try {
    response = await fetch(CLAUDE_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1024,
        messages: [{
          role: 'user',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/jpeg', data: base64 },
            },
            { type: 'text', text: PROMPT },
          ],
        }],
      }),
    });
  } catch {
    throw new Error('Connection error — check your internet and try again.');
  }

  if (response.status === 401) throw new Error('Invalid API key — check your key and try again.');
  if (response.status === 429) throw new Error('Too many requests — wait a moment and try again.');
  if (!response.ok) throw new Error('Connection error — check your internet and try again.');

  const data = await response.json();
  const raw = data.content?.[0]?.text?.trim() ?? '';
  const cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');

  let result;
  try {
    result = JSON.parse(cleaned);
  } catch {
    throw new Error('Unexpected response from Claude — try again.');
  }

  if (!result.type || !result.season) {
    throw new Error("We couldn't detect a face clearly — try a well-lit front-facing photo.");
  }

  return result;
}

function getInspirationImages(season, tab) {
  return (INSPIRATION[season] ?? INSPIRATION.Spring)[tab] ?? INSPIRATION.Spring.outfits;
}
