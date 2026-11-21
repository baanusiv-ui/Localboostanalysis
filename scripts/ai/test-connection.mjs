import process from 'node:process';
import dotenv from 'dotenv';
dotenv.config();

const apiKey = process.env.OPENROUTER_API_KEY || '';
const baseUrl = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';

async function testConnection() {
  console.log('Testing OpenRouter connection...');
  if (!apiKey) {
    console.warn('WARNING: OPENROUTER_API_KEY is not set in environment.');
    process.exit(0);
  }

  try {
    const res = await fetch(`${baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': process.env.OPENROUTER_SITE_URL || 'http://localhost',
        'X-Title': 'LocalBoost AI CLI',
      },
    });
    if (!res.ok) {
      console.error(`OpenRouter connection test failed with HTTP ${res.status}:`, await res.text());
      process.exit(1);
    }
    const data = await res.json();
    const count = Array.isArray(data?.data) ? data.data.length : 'unknown';
    console.log(`SUCCESS: Connected to OpenRouter. Retrieved ${count} available models.`);
  } catch (err) {
    console.error('Connection test error:', err);
    process.exit(1);
  }
}

testConnection();
