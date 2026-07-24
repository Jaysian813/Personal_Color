const MIN_CONFIDENCE = 0.65;
const MIN_FACE_WIDTH = 0.22;
const MAX_FACE_WIDTH = 0.55;
const STABLE_MS = 1000;
const COUNTDOWN_MS = 750;

export const initialCaptureState = () => ({
  phase: 'seeking',
  readySince: null,
  countdownStartedAt: null,
});

export function evaluateFace(detections, guide) {
  if (detections.length === 0) return { valid: false, reason: 'face-missing' };
  if (detections.length > 1) return { valid: false, reason: 'multiple-faces' };

  const [face] = detections;
  if (face.confidence < MIN_CONFIDENCE) return { valid: false, reason: 'face-low-confidence' };
  if (face.width < MIN_FACE_WIDTH) return { valid: false, reason: 'face-too-small' };
  if (face.width > MAX_FACE_WIDTH) return { valid: false, reason: 'face-too-large' };

  const center = { x: face.x + face.width / 2, y: face.y + face.height / 2 };
  const withinGuide = center.x >= guide.x
    && center.x <= guide.x + guide.width
    && center.y >= guide.y
    && center.y <= guide.y + guide.height;
  if (!withinGuide) return { valid: false, reason: 'face-outside-guide' };

  return { valid: true, reason: null, center };
}

export function nextCaptureState(state, observation, now) {
  if (state.phase === 'capture') return { ...state, phase: 'captured' };
  if (state.phase === 'captured') return state;
  if (!observation.ready) return initialCaptureState();

  if (state.phase === 'seeking') {
    return { phase: 'stable', readySince: now, countdownStartedAt: null };
  }
  if (state.phase === 'stable' && now - state.readySince >= STABLE_MS) {
    return { phase: 'countdown', readySince: state.readySince, countdownStartedAt: now };
  }
  if (state.phase === 'countdown' && now - state.countdownStartedAt >= COUNTDOWN_MS) {
    return { ...state, phase: 'capture' };
  }
  return state;
}
