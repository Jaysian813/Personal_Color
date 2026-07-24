import test from 'node:test';
import assert from 'node:assert/strict';
import { createFaceDetector } from '../face-detector.js';

test('maps MediaPipe bounding boxes to normalized detections and closes cleanly', async () => {
  let closed = false;
  const detector = await createFaceDetector({
    moduleLoader: async () => ({
      FilesetResolver: { forVisionTasks: async () => ({}) },
      FaceDetector: {
        createFromOptions: async () => ({
          detectForVideo: () => ({ detections: [{ boundingBox: { originX: 64, originY: 48, width: 320, height: 240 }, categories: [{ score: 0.9 }] }] }),
          close: () => { closed = true; },
        }),
      },
    }),
  });
  assert.deepEqual(detector.detect({ videoWidth: 640, videoHeight: 480 }, 1)[0], {
    x: 0.1, y: 0.1, width: 0.5, height: 0.5, confidence: 0.9,
  });
  detector.close();
  assert.equal(closed, true);
});

test('retries face detector initialization without GPU when GPU setup fails', async () => {
  const options = [];
  const detector = await createFaceDetector({
    moduleLoader: async () => ({
      FilesetResolver: { forVisionTasks: async () => ({}) },
      FaceDetector: {
        createFromOptions: async (_vision, option) => {
          options.push(option);
          if (option.baseOptions.delegate === 'GPU') throw new Error('GPU unavailable');
          return { detectForVideo: () => ({ detections: [] }), close: () => {} };
        },
      },
    }),
  });
  detector.close();
  assert.equal(options.length, 2);
  assert.equal(options[1].baseOptions.delegate, undefined);
  assert.equal(options[1].runningMode, 'VIDEO');
});
