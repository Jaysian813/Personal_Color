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

const BASE = 'https://images.unsplash.com/';
const CROP = '?w=400&h=533&fit=crop&q=80';
const SRC  = (kw) => `https://source.unsplash.com/400x533/?${kw}`;

const OUTFITS = {
  f: {
    casual: {
      springfall: BASE + 'photo-1657830569670-8558cd23a07e' + CROP,
      summer:     BASE + 'photo-1584287981937-67ab60932edf' + CROP,
      winter:     BASE + 'photo-1541823709867-1b206113eafd' + CROP,
    },
    formal: {
      springfall: SRC('women,blazer,office,autumn'),
      summer:     SRC('women,formal,dress,summer'),
      winter:     SRC('women,formal,coat,winter'),
    },
    street: {
      springfall: SRC('women,streetwear,urban,fall'),
      summer:     SRC('women,streetstyle,summer,urban'),
      winter:     SRC('women,streetwear,puffer,winter'),
    },
    romantic: {
      springfall: SRC('women,floral,romantic,dress'),
      summer:     SRC('women,sundress,romantic,summer'),
      winter:     SRC('women,cozy,soft,feminine,winter'),
    },
  },
  m: {
    casual: {
      springfall: BASE + 'photo-1613651842534-f9b361eee4f1' + CROP,
      summer:     BASE + 'photo-1768696082477-935267948a2d' + CROP,
      winter:     BASE + 'photo-1675408824613-27a7e7b8d475' + CROP,
    },
    formal: {
      springfall: SRC('men,suit,formal,autumn'),
      summer:     SRC('men,linen,formal,summer'),
      winter:     SRC('men,suit,coat,winter'),
    },
    street: {
      springfall: SRC('men,streetwear,urban,fall'),
      summer:     SRC('men,streetstyle,summer,urban'),
      winter:     SRC('men,streetwear,puffer,winter'),
    },
    romantic: {
      springfall: SRC('men,casual,soft,autumn'),
      summer:     SRC('men,linen,casual,summer'),
      winter:     SRC('men,cozy,knit,winter'),
    },
  },
};

const MAKEUP_TILES = {
  Spring: [
    { label: 'Coral Lip',      main: '#F4956A', accents: ['#FFCBA4', '#F9C6CC'] },
    { label: 'Peachy Blush',   main: '#F9C6CC', accents: ['#FFCBA4', '#FFD580'] },
    { label: 'Champagne Glow', main: '#E8D5C4', accents: ['#FFD580', '#F4A261'] },
  ],
  Summer: [
    { label: 'Berry Lip',  main: '#9B4F6E', accents: ['#B86E8A', '#7B3A5E'] },
    { label: 'Rose Blush', main: '#D4A4B4', accents: ['#C4889C', '#E8C4CC'] },
    { label: 'Plum Eye',   main: '#9B7598', accents: ['#7B5580', '#B8A0C0'] },
  ],
  Autumn: [
    { label: 'Terracotta Lip', main: '#C4622D', accents: ['#A04825', '#D4844A'] },
    { label: 'Brick Blush',    main: '#B85030', accents: ['#D07050', '#904030'] },
    { label: 'Bronze Eye',     main: '#A8843C', accents: ['#8B6914', '#C4A460'] },
  ],
  Winter: [
    { label: 'Berry Lip',  main: '#8B1545', accents: ['#6B0F35', '#AA3060'] },
    { label: 'Cool Blush', main: '#D4A0B5', accents: ['#CC8AA0', '#E8C0D0'] },
    { label: 'Smoky Eye',  main: '#3A3A4E', accents: ['#2A2A3E', '#5A5A6E'] },
  ],
};

function getOutfitUrls(gender, style) {
  const g = OUTFITS[gender] ?? OUTFITS.f;
  return g[style] ?? g.casual;
}

function getMakeupTiles(season) {
  return MAKEUP_TILES[season] ?? MAKEUP_TILES.Spring;
}

async function analyzeImage(base64, apiKey, lang = 'en') {
  const langInstruction = lang === 'ko'
    ? '\n\nWrite all descriptive text fields (description, makeup values, hair values) in Korean (한국어). Keep "type" in English (e.g. "Light Spring") and always include "korean_name" in Korean.'
    : '\n\nWrite all descriptive text fields in English.';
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
            { type: 'text', text: PROMPT + langInstruction },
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

