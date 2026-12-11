const baseUrl = process.env.AGILE_SERVICE_URL || 'http://localhost:3000/api';
const apiKey = process.env.SERVICE_API_KEY;

if (!apiKey) {
  console.error('Set SERVICE_API_KEY before running the live smoke test.');
  process.exit(1);
}

async function post(path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'x-caller-role': 'mentor',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}: ${await response.text()}`);
  return response;
}

const brief = 'Create a university media-lab equipment reservation workflow so students can find available cameras, reserve them, and confirm returns.';
const generatedResponse = await post('/breakdowns', {
  brief,
  durationWeeks: 4,
  techStack: ['Next.js', 'Postgres'],
  skillLevel: 'beginner',
  milestones: ['Demo the reservation flow'],
});
const generated = (await generatedResponse.json()).data;
const firstStory = generated.breakdown.epics[0]?.stories[0];
if (!firstStory) throw new Error('Generation returned no stories.');

const regeneratedResponse = await post('/breakdowns/regenerate-story', {
  brief,
  breakdown: generated.breakdown,
  storyId: firstStory.id,
  instructions: 'Keep this achievable in the first week.',
});
const regenerated = (await regeneratedResponse.json()).data;
const reviewResponse = await post('/breakdowns/review', { breakdown: regenerated.breakdown });
const review = (await reviewResponse.json()).data;

for (const format of ['markdown', 'json']) {
  const response = await post(`/breakdowns/export?format=${format}`, { breakdown: regenerated.breakdown, quality: review });
  const file = await response.text();
  if (!file.trim()) throw new Error(`${format} export was empty.`);
  if (format === 'json') JSON.parse(file);
}

console.log(`Smoke test passed for ${regenerated.breakdown.projectName} (${regenerated.breakdown.epics.length} epics).`);