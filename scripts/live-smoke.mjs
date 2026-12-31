/**
 * Live smoke test. Off by default.
 *
 *   CORDOVAL_LIVE_SMOKE=1 OPENROUTER_API_KEY=... npm run smoke:live
 *
 * The key is read from the environment and is never printed.
 */
const enabled = process.env.CORDOVAL_LIVE_SMOKE === '1';
const key = process.env.OPENROUTER_API_KEY;

if (!enabled) {
  console.log('Live smoke test is off. Set CORDOVAL_LIVE_SMOKE=1 and OPENROUTER_API_KEY to run it.');
  process.exit(0);
}

if (!key) {
  console.error('OPENROUTER_API_KEY is missing.');
  process.exit(1);
}

const headers = {
  Authorization: `Bearer ${key}`,
  'Content-Type': 'application/json',
  'X-OpenRouter-Title': 'Cordoval AI Browser',
};

const keyRes = await fetch('https://openrouter.ai/api/v1/key', { headers });
if (!keyRes.ok) {
  console.error(`Key check failed with status ${keyRes.status}.`);
  process.exit(1);
}
console.log('Key check succeeded.');

const modelsRes = await fetch('https://openrouter.ai/api/v1/models');
const models = await modelsRes.json();
const usable = (models.data || []).filter((model) => {
  const hay = `${model.id} ${model.name}`.toLowerCase();
  return (model.supported_parameters || []).includes('tools') && !hay.includes('llama');
});
console.log(`Tool models available after the Llama filter: ${usable.length}`);
console.log('Live smoke test finished.');
