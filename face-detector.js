const MODULE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/+esm';
const WASM_ROOT = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

const detectorOptions = (useGpu) => ({
  baseOptions: {
    modelAssetPath: MODEL_URL,
    ...(useGpu ? { delegate: 'GPU' } : {}),
  },
  runningMode: 'VIDEO',
  minDetectionConfidence: 0.65,
  minSuppressionThreshold: 0.3,
});

export async function createFaceDetector({ moduleLoader = () => import(MODULE_URL) } = {}) {
  const { FilesetResolver, FaceDetector } = await moduleLoader();
  const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);
  let detector;

  try {
    detector = await FaceDetector.createFromOptions(vision, detectorOptions(true));
  } catch {
    detector = await FaceDetector.createFromOptions(vision, detectorOptions(false));
  }

  return {
    detect(video, timestampMs) {
      const { detections } = detector.detectForVideo(video, timestampMs);
      return detections.map(({ boundingBox, categories }) => ({
        x: boundingBox.originX / video.videoWidth,
        y: boundingBox.originY / video.videoHeight,
        width: boundingBox.width / video.videoWidth,
        height: boundingBox.height / video.videoHeight,
        confidence: categories[0]?.score,
      }));
    },
    close() {
      detector.close();
    },
  };
}
