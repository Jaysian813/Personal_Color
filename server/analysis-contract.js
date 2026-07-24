export const PERSONAL_COLOR_TYPES = Object.freeze([
  'Light Spring', 'Bright Spring', 'True Spring', 'Warm Spring',
  'Light Summer', 'Soft Summer', 'True Summer', 'Cool Summer',
  'Soft Autumn', 'True Autumn', 'Dark Autumn', 'Warm Autumn',
  'Clear Winter', 'True Winter', 'Dark Winter', 'Cool Winter',
]);

const LANGUAGES = new Set(['en', 'ko']);
const SEASONS = new Set(['Spring', 'Summer', 'Autumn', 'Winter']);
const TONES = new Set(['Warm', 'Cool', 'Neutral']);
const VALUES = new Set(['Light', 'Medium', 'Deep']);
const CHROMAS = new Set(['Bright', 'Clear', 'Soft', 'Muted']);
const HEX = /^#[0-9A-F]{6}$/i;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const MAX_IMAGE_BYTES = 1_500_000;
const MAX_JPEG_DIMENSION = 8_192;
const MAX_JPEG_PIXELS = 25_000_000;
const MAX_TEXT_LENGTH = 1_200;

function fail(message) {
  throw new Error(message);
}

function object(value, field) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(`${field} must be an object`);
  return value;
}

function text(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > MAX_TEXT_LENGTH) {
    fail(`${field} must be a non-empty string up to ${MAX_TEXT_LENGTH} characters`);
  }
  return value;
}

function list(value, field) {
  if (!Array.isArray(value) || value.length === 0) fail(`${field} must be a non-empty array`);
  return value;
}

function allowed(value, field, values) {
  if (!values.has(value)) fail(`${field} is not supported`);
  return value;
}

function normalizeColor(value, field) {
  const color = object(value, field);
  const name = text(color.name, `${field}.name`);
  const hex = text(color.hex, `${field}.hex`);
  if (!HEX.test(hex)) fail(`${field}.hex must be a six-digit hex color`);
  return { name, hex };
}

function decodedBase64Length(value) {
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  return (value.length / 4) * 3 - padding;
}

function isStartOfFrame(marker) {
  return marker >= 0xc0
    && marker <= 0xcf
    && marker !== 0xc4
    && marker !== 0xc8
    && marker !== 0xcc;
}

function validateJpegFrame(image, markerOffset, segmentLength) {
  if (segmentLength < 8 || markerOffset + 10 > image.length) fail('image must be a valid JPEG');
  const precision = image[markerOffset + 4];
  const height = image.readUInt16BE(markerOffset + 5);
  const width = image.readUInt16BE(markerOffset + 7);
  const components = image[markerOffset + 9];
  if (
    precision === 0
    || precision > 16
    || components === 0
    || components > 4
    || segmentLength !== 8 + components * 3
    || width === 0
    || height === 0
    || width > MAX_JPEG_DIMENSION
    || height > MAX_JPEG_DIMENSION
    || width * height > MAX_JPEG_PIXELS
  ) {
    fail('image must be a valid JPEG');
  }
}

function validateJpegScan(image, markerOffset, segmentLength) {
  if (segmentLength < 6 || markerOffset + 5 >= image.length) fail('image must be a valid JPEG');
  const components = image[markerOffset + 4];
  if (components === 0 || components > 4 || segmentLength !== 6 + components * 2) {
    fail('image must be a valid JPEG');
  }
}

function validateJpeg(image) {
  if (image.length < 4 || image[0] !== 0xff || image[1] !== 0xd8) {
    fail('image must be a JPEG');
  }

  let offset = 2;
  let inScan = false;
  let foundFrame = false;
  let foundScan = false;

  while (offset < image.length) {
    let markerOffset;
    let marker;

    if (inScan) {
      while (offset < image.length && image[offset] !== 0xff) offset += 1;
      if (offset >= image.length) fail('image must be a valid JPEG');
      while (offset < image.length && image[offset] === 0xff) offset += 1;
      if (offset >= image.length) fail('image must be a valid JPEG');
      marker = image[offset];
      offset += 1;
      markerOffset = offset - 2;
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      inScan = false;
    } else {
      if (image[offset] !== 0xff) fail('image must be a valid JPEG');
      while (offset < image.length && image[offset] === 0xff) offset += 1;
      if (offset >= image.length) fail('image must be a valid JPEG');
      marker = image[offset];
      offset += 1;
      markerOffset = offset - 2;
    }

    if (marker === 0xd9) {
      if (!foundFrame || !foundScan || offset !== image.length) {
        fail('image must be a valid JPEG');
      }
      return;
    }
    if (marker === 0x00 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      fail('image must be a valid JPEG');
    }
    if (marker === 0x01) continue;
    if (offset + 2 > image.length) fail('image must be a valid JPEG');

    const segmentLength = image.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > image.length) {
      fail('image must be a valid JPEG');
    }

    if (isStartOfFrame(marker)) {
      validateJpegFrame(image, markerOffset, segmentLength);
      foundFrame = true;
    } else if (marker === 0xda) {
      if (!foundFrame) fail('image must be a valid JPEG');
      validateJpegScan(image, markerOffset, segmentLength);
      foundScan = true;
      inScan = true;
    }
    offset += segmentLength;
  }

  fail('image must be a valid JPEG');
}

export function validateAnalyzeRequest(body) {
  const request = object(body, 'request');
  if (!LANGUAGES.has(request.language)) fail('language is not supported');
  if (typeof request.image !== 'string' || request.image.length === 0 || !BASE64.test(request.image)) {
    fail('image must be valid base64');
  }

  if (decodedBase64Length(request.image) > MAX_IMAGE_BYTES) fail('image is too large');

  const image = Buffer.from(request.image, 'base64');
  if (image.toString('base64') !== request.image) fail('image must be canonical base64');
  validateJpeg(image);

  return { image: request.image, language: request.language };
}

export function normalizeAnalysisResult(value) {
  const result = object(value, 'result');
  const type = allowed(result.type, 'type', new Set(PERSONAL_COLOR_TYPES));
  const season = allowed(result.season, 'season', SEASONS);
  if (!type.endsWith(season)) fail('season must match type');

  const makeup = object(result.makeup, 'makeup');
  const accessories = object(result.accessories, 'accessories');

  return {
    type,
    korean_name: text(result.korean_name, 'korean_name'),
    season,
    tone: allowed(result.tone, 'tone', TONES),
    value: allowed(result.value, 'value', VALUES),
    chroma: allowed(result.chroma, 'chroma', CHROMAS),
    description: text(result.description, 'description'),
    tags: list(result.tags, 'tags').map((tag, index) => text(tag, `tags[${index}]`)),
    recommended_colors: list(result.recommended_colors, 'recommended_colors')
      .map((color, index) => normalizeColor(color, `recommended_colors[${index}]`)),
    avoid_colors: list(result.avoid_colors, 'avoid_colors')
      .map((color, index) => normalizeColor(color, `avoid_colors[${index}]`)),
    makeup: {
      foundation: text(makeup.foundation, 'makeup.foundation'),
      eye: text(makeup.eye, 'makeup.eye'),
      blush: text(makeup.blush, 'makeup.blush'),
      lip: text(makeup.lip, 'makeup.lip'),
    },
    hair_colors: list(result.hair_colors, 'hair_colors')
      .map((color, index) => normalizeColor(color, `hair_colors[${index}]`)),
    accessories: {
      metals: list(accessories.metals, 'accessories.metals')
        .map((metal, index) => text(metal, `accessories.metals[${index}]`)),
      guidance: text(accessories.guidance, 'accessories.guidance'),
    },
  };
}
