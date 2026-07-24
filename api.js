export async function analyzeImage(
  image,
  language = 'en',
  { fetchImpl = fetch, signal } = {},
) {
  const response = await fetchImpl('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image, language }),
    signal,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Analysis failed. Please try again.');
  return payload;
}
