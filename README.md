# Personal Color (퍼스널 컬러)

A browser-based personal color analysis app: it walks the user through a camera capture flow, calibrates for lighting, detects the face, and produces a themed personal-color report.

## Structure

- `index.html` / `app.js` / `style.css` — client UI and capture flow
- `camera-calibration.js`, `capture-readiness.js`, `face-detector.js` — capture pipeline
- `result-themes.js` — maps analysis results to report themes
- `api/` — server-side analysis (`analyze.js`)
- `server/` — server entrypoint
- `tests/` — Node test suite (`npm run test:camera`, `test:server`, `test:report`)

## Development

```bash
npm test
```

Requires Node >= 20.
