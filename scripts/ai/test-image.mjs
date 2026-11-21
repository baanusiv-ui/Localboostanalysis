import process from 'node:process';
import dotenv from 'dotenv';
dotenv.config();

const apiKey = process.env.OPENROUTER_API_KEY || '';
const baseUrl = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';

async function testImage() {
  console.log('Testing OpenRouter GPT Image 2.6 Sunburst endpoint (openai/gpt-image-2.6-sunburst)...');
  if (!apiKey) {
    console.log('Skipping live image test (OPENROUTER_API_KEY not set).');
    return;
  }
  try {
    const res = await fetch(`${baseUrl}/images`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.OPENROUTER_SITE_URL || 'http://localhost',
        'X-Title': 'LocalBoost AI CLI',
      },
      body: JSON.stringify({
        model: 'openai/gpt-image-2.6-sunburst',
        prompt: 'Commercial food photography of sizzling Madurai Kari Dosa on a banana leaf',
        aspect_ratio: '1:1',
        quality: 'medium',
        output_format: 'png',
      }),
    });
    if (!res.ok) {
      console.error(`Image generation endpoint returned HTTP ${res.status}:`, await res.text());
      return;
    }
    const json = await res.json();
    const url = json?.data?.[0]?.url || json?.data?.[0]?.b64_json ? 'base64 data received' : 'success';
    console.log('SUCCESS: Image generation response received:', url);
  } catch (err) {
    console.error('Image test error:', err);
  }
}

testImage();
