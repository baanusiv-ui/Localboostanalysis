import process from 'node:process';
import dotenv from 'dotenv';
dotenv.config();

const apiKey = process.env.OPENROUTER_API_KEY || '';
const baseUrl = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';

async function discover() {
  console.log('Discovering OpenRouter free and multimodal models...');
  try {
    const res = await fetch(`${baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': process.env.OPENROUTER_SITE_URL || 'http://localhost',
        'X-Title': 'LocalBoost AI CLI',
      },
    });
    if (!res.ok) {
      console.error(`Failed to list models (HTTP ${res.status}):`, await res.text());
      return;
    }
    const data = await res.json();
    const list = Array.isArray(data?.data) ? data.data : [];
    const freeModels = list.filter((m) => m.id?.includes('free') || m.pricing?.prompt === '0');
    console.log(`Found ${list.length} total models. ${freeModels.length} identified as free/zero-cost.`);
    for (const m of freeModels.slice(0, 10)) {
      console.log(` - ${m.id} (${m.name || 'Model'})`);
    }
  } catch (err) {
    console.error('Model discovery error:', err);
  }
}

discover();
