# Live Camera Calibration and Personal Color Report Design

## Purpose

Replace the app's optional manual camera snapshot with a guided, automatic live-camera flow that uses a white sheet of paper as a lighting reference. Keep photo upload as a fallback. Move the Anthropic API key to a Vercel serverless function, and redesign the result as a portrait-led report whose theme matches the diagnosed personal-color subtype.

## Goals

- Make the camera the default input while preserving photo upload.
- Capture automatically only when one face and a usable paper reference are correctly positioned.
- Correct the captured image conservatively for the measured lighting color cast.
- Keep the Anthropic API key and upstream API call out of the browser.
- Produce a bilingual, downloadable report inspired by the supplied editorial reference.
- Give each of the 16 personal-color subtypes a stable, distinctive theme.

## Non-goals

- The app will not continuously stream video to a server.
- The app will not store portraits or analysis results.
- Uploaded photos will not attempt paper-based calibration.
- The first release will not include accounts, report history, payments, or a database.
- The app will not rely on Claude to generate layout colors or arbitrary CSS.

## User Flow

### Camera

1. Step 1 opens on the Camera tab and requests the front-facing camera.
2. The preview shows a face oval and a fixed white-paper rectangle beside it.
3. MediaPipe detects faces locally. The app samples the fixed paper rectangle from each video frame.
4. A single prioritized message guides the user:
   - move closer or farther away;
   - center the face;
   - ensure only one face is visible;
   - place white paper inside the paper guide;
   - improve overly dark or bright lighting;
   - hold still.
5. When the face and paper checks remain valid for about one continuous second, a short countdown completes and the app captures automatically.
6. The captured frame is white-balanced using the paper sample and shown as the review preview.
7. The user can retake or analyze.

### Upload fallback

1. The user switches to Upload.
2. The app stops the camera stream.
3. The user selects or drops an image.
4. The app displays the existing natural, indirect-light guidance.
5. The image is resized and compressed but not white-balanced.

### Analysis

1. The browser sends the corrected camera still or uploaded image to `/api/analyze`.
2. The Vercel function validates the request and calls Anthropic with its server-side key.
3. The function validates and normalizes the structured result before returning it.
4. The browser renders the portrait-led, subtype-themed result report.
5. The user can download the complete report as a high-resolution PNG or start again.

## Client Architecture

### `camera-calibration.js`

Keep the deterministic image and readiness logic separate from DOM coordination.

Responsibilities:

- Sample RGB statistics from a rectangular paper region.
- Measure mean brightness, highlight clipping, and channel neutrality.
- Calculate bounded red, green, and blue white-balance gains.
- Apply gains to captured pixel data.
- Evaluate frame readiness from face, paper, and stability inputs.
- Track the continuous valid interval used to trigger automatic capture.

The module must expose pure functions where practical so calibration thresholds and transitions can be tested without a real camera.

### `app.js`

Coordinate:

- input-tab state;
- camera lifecycle and cleanup;
- MediaPipe initialization and frame inference;
- guide and instruction state;
- automatic countdown and capture;
- corrected preview and retake;
- upload fallback;
- API request and result rendering;
- subtype theme selection;
- report export.

Only one MediaPipe inference loop may run at a time. Switching tabs, leaving Step 1, retaking, or starting analysis must cancel the loop and stop unneeded camera tracks.

### `index.html`

Add:

- MediaPipe face-detection browser dependencies;
- responsive face and paper overlay guides;
- live readiness instruction;
- countdown indicator;
- calibration explanation;
- report sections required by the expanded response.

Remove:

- API-key input, save button, status, and browser key storage.

### `style.css`

The live preview is mirrored for selfie use. Overlay geometry and canvas sampling must share the same normalized coordinate system so the paper sample matches the visible guide despite mirroring and responsive scaling.

The result layout uses:

- a portrait-led editorial grid on wide screens and in exported output;
- a readable single-column sequence on narrow screens;
- semantic theme variables rather than one-off inline colors;
- visible focus states and reduced-motion support.

## Face and Paper Validation

### Face

Use MediaPipe face detection in the browser. A frame is face-ready when:

- exactly one face is detected;
- its center falls within the face guide;
- its bounding box is within configured minimum and maximum size ranges;
- detection confidence meets the chosen threshold.

The face guide is a framing aid, not a skin sampling region.

### Paper

The user must place plain white paper inside the fixed rectangle beside the face. Sample an inset portion of that rectangle to avoid guide edges and background leakage.

A paper sample is acceptable when:

- mean luminance is above the dark threshold;
- highlight clipping remains below the maximum allowed proportion;
- channel spread is sufficiently neutral for a nominally white surface;
- local variation is low enough to resemble a largely uniform sheet.

Invalid paper readings prevent capture. The app favors requesting better lighting over applying extreme correction.

### Stability and automatic capture

A frame is fully ready only when both face and paper checks pass. Readiness must remain continuous for about one second. Losing readiness resets the timer.

After the stable interval:

- show a short countdown;
- cancel the countdown if readiness is lost;
- capture once when the countdown completes;
- stop inference and the camera stream after capture.

## White-Balance Calibration

Compute per-channel gains from the paper sample so its channel means trend toward a neutral target. Clamp every gain to a conservative range before applying it to the full captured frame.

Calibration rules:

- Preserve luminance as much as practical; correct color cast rather than making the image uniformly brighter.
- Reject underexposed or clipped reference samples.
- Never use unbounded gains.
- Store and send only the corrected still.
- Keep the corrected portrait in browser memory for the current result and export; do not persist it to local storage.

## Secure Vercel API

### Endpoint

Add a Vercel serverless endpoint at `/api/analyze`.

Request:

```json
{
  "image": "<base64 JPEG data>",
  "language": "en"
}
```

The endpoint accepts `POST` only and validates:

- JSON content type and shape;
- supported language (`en` or `ko`);
- base64 validity;
- decoded image size;
- supported JPEG payload;
- overall request size.

### Secret handling

Read `ANTHROPIC_API_KEY` from the Vercel runtime environment. Never send it to the client, include it in a response, or commit it.

Provide `.env.example` with the variable name only. Local secret files remain ignored by Git.

### Upstream behavior

The function:

1. constructs the Anthropic request;
2. asks for the expanded personal-color JSON contract;
3. enforces a request timeout;
4. parses fenced or unfenced JSON defensively;
5. validates required fields and allowed season/type values;
6. normalizes safe output;
7. returns controlled application errors.

Do not forward raw upstream error bodies to the browser.

### Abuse protection

Add basic per-IP rate limiting suitable for an initial deployment. Keep the limiter behind a small interface so deployment-appropriate storage can replace an in-memory implementation without changing the endpoint contract.

This is baseline budget protection, not strong user authentication. A public production release with meaningful traffic should use durable rate-limit storage or authenticated access.

## Analysis Response

The normalized response includes:

- `type`: one of the supported 16 English subtype identifiers;
- `korean_name`;
- `season`;
- `tone`: warm, cool, or neutral;
- `value`: light, medium, or deep;
- `chroma`: bright, clear, soft, or muted;
- `description`;
- `tags`;
- `recommended_colors`: names and hex values;
- `avoid_colors`: names and hex values;
- `makeup`: foundation, eye, blush, and lip guidance;
- `hair_colors`: name and display hex value;
- `accessories`: recommended metals and concise guidance.

Descriptive fields follow the requested language. Stable identifiers remain in English for client logic.

## Result Report

Use the supplied result-sheet image as layout inspiration rather than an exact copy.

### Content

- Report title and calibrated portrait.
- Diagnosed subtype, explanation, and descriptive tags.
- Tone, value, and chroma summary.
- Best color palette.
- Hair-color swatches and labels.
- Makeup guide.
- Best and worst color comparison.
- Accessory and metal guide.
- Concise disclaimer that personal-color analysis is advisory.

### Theme system

Create a fixed token set for each of the 16 subtypes:

- page background;
- panel tint;
- primary text;
- muted text;
- accent;
- border;
- emphasis surface.

The frontend chooses tokens from the validated subtype identifier. Recommendations returned by Claude populate content and swatches but do not generate CSS. This keeps results consistent, accessible, and safe.

Themes should feel specific to the subtype without washing the whole report in saturated color. The portrait and palette remain the strongest visual elements.

### Responsive and export behavior

- Desktop: editorial multi-column grid modeled on the reference hierarchy.
- Mobile: logical single-column reading order with no compressed text.
- Export: render the full desktop report at high resolution with the portrait and active subtype theme.

## Privacy

- Live video is processed locally and never streamed.
- The final still is sent only for the requested analysis.
- Neither Vercel nor the app intentionally stores the portrait or report.
- The portrait remains in browser memory until the user starts over, reloads, or closes the page.
- Saved PNG creation happens in the browser.

The interface must state this behavior near camera consent and analysis.

## Error Handling

### Camera errors

- Permission denied or unavailable camera: explain and highlight Upload fallback.
- MediaPipe load failure: explain and keep Upload available.
- No face, multiple faces, poor framing, invalid paper, or motion: block capture and show one corrective instruction.

### Calibration errors

- Dark, clipped, non-neutral, or non-uniform paper: request a better paper position or lighting condition.
- Unsafe gain requirements: do not capture.

### API errors

- Invalid client payload: return `400`.
- Rate limit exceeded: return `429` with a retryable message.
- Upstream authentication/configuration failure: return a generic service-configuration error.
- Upstream timeout or unavailable service: return a retryable service error.
- Invalid model response: return a controlled analysis error.

The UI returns to a recoverable state and preserves the captured preview when retrying an API call.

## Testing Strategy

### Unit tests

- Paper sample luminance, clipping, neutrality, and uniformity.
- White-balance gain calculation and clamping.
- Pixel correction behavior.
- Face/paper readiness prioritization.
- Stable interval, countdown start, cancellation, and single capture.
- All 16 subtype identifiers resolve to complete theme tokens.
- Unknown subtype uses a safe neutral fallback.
- Request validation, response validation, and malformed model JSON.

### Integration tests

- Camera-ready state sends the corrected JPEG.
- Retake cancels inference, restarts the stream, and clears the old image.
- Switching to Upload stops the stream.
- Upload bypasses calibration.
- API endpoint never requires or returns a client API key.
- Result fields render in both supported languages.
- PNG export contains the portrait and active theme.

### Browser verification

Verify on desktop and mobile layouts:

- mirrored guide alignment;
- camera permission and fallback behavior;
- face and paper instruction priority;
- automatic capture and countdown cancellation;
- corrected preview;
- retake and retry;
- subtype-themed report;
- responsive report;
- high-resolution PNG export;
- keyboard focus and reduced motion.

## Success Criteria

- A valid face and paper held steadily trigger exactly one automatic capture.
- An invalid paper reference never triggers capture.
- Calibration reduces a controlled color cast without exceeding gain bounds.
- No Anthropic API key appears in client code, browser storage, or network responses.
- Upload remains usable when the camera or MediaPipe is unavailable.
- Every supported subtype renders a complete and legible theme.
- The downloaded report includes the portrait and all agreed report sections.
