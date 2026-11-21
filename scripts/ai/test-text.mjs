import process from 'node:process';
import dotenv from 'dotenv';
dotenv.config();

const apiKey = process.env.OPENROUTER_API_KEY || '';
const baseUrl = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';
const model = process.env.OPENROUTER_DEFAULT_MODEL || 'openrouter/free';

async function testText() {
  console.log(`Testing text generation with model: ${model}`);
  if (!apiKey) {
    console.log('Skipping live text test (OPENROUTER_API_KEY not set).');
    return;
  }
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.OPENROUTER_SITE_URL || 'http://localhost',
        'X-Title': 'LocalBoost AI CLI',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: 'You are a Tamil Nadu restaurant marketing assistant.' },
          { role: 'user', content: 'Write a short Tamil caption for Chettinad Pepper Chicken.' },
        ],
      }),
    });
    if (!res.ok) {
      console.error(`Text generation failed (HTTP ${res.status}):`, await res.text());
      return;
    }
    const json = await res.json();
    const reply = json?.choices?.[0]?.message?.content;
    console.log('SUCCESS: Generated text response:\n', reply);
  } catch (err) {
    console.error('Text test error:', err);
  }
}

testText();
