import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPomelliExternalBrief,
  isPrivateOrReservedIp,
  normalizeHexColor,
  sanitizeBusinessDnaProfile,
  scanPublicWebsiteForBrandSignals,
  validatePublicWebsiteUrl,
} from '../src/services/pomelli-brand-studio.ts';

test('isPrivateOrReservedIp blocks loopback, RFC1918, metadata, and IPv6 private ranges', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('172.16.4.1'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.25'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('100.64.0.1'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('fc00::1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);

  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
});

test('validatePublicWebsiteUrl blocks SSRF targets and allows public domains', async () => {
  await assert.rejects(() => validatePublicWebsiteUrl('http://localhost:3000'), /Private, loopback/);
  await assert.rejects(() => validatePublicWebsiteUrl('http://169.254.169.254/latest/meta-data/'), /Private or reserved IP/);
  await assert.rejects(() => validatePublicWebsiteUrl('http://metadata.google.internal'), /Private, loopback/);
  await assert.rejects(() => validatePublicWebsiteUrl('file:///etc/passwd'), /Only http:\/\/ and https:\/\//);
  await assert.rejects(() => validatePublicWebsiteUrl('https://user:pass@example.com'), /embedded credentials/);

  // DNS resolving to private IP must be rejected
  await assert.rejects(
    () =>
      validatePublicWebsiteUrl('https://rebind.example.com', async () => [
        { address: '10.20.30.40' },
      ]),
    /private or reserved network address/
  );

  // Public domain resolving to public IP passes
  const url = await validatePublicWebsiteUrl('paanagam.in', async () => [
    { address: '93.184.216.34' },
  ]);
  assert.equal(url.toString(), 'https://paanagam.in/');
});

test('scanPublicWebsiteForBrandSignals extracts title, description, hex colors, fonts, and rejects redirects', async () => {
  const html = `
    <!doctype html>
    <html>
      <head>
        <title>Paanagam Cafe | Traditional Tamil Kitchen</title>
        <meta name="description" content="Authentic jaggery panagam, brass filter coffee, and millet tiffin in Chennai." />
        <style>
          body { font-family: 'Fraunces', serif; background: #faf8f5; color: #0f5132; }
          .cta { background: #d97706; border-color: #0f5132; font-family: 'Plus Jakarta Sans', sans-serif; }
        </style>
      </head>
      <body>
        <h1>Paanagam Cafe</h1>
        <p>Handcrafted Tamil heritage drinks & snacks.</p>
      </body>
    </html>
  `;

  // Use a public literal IP to avoid live external DNS lookup during offline unit tests
  const signals = await scanPublicWebsiteForBrandSignals(
    'https://93.184.216.34/',
    async () =>
      new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
  );

  assert.equal(signals.title, 'Paanagam Cafe | Traditional Tamil Kitchen');
  assert.match(signals.description, /Authentic jaggery panagam/);
  assert.ok(signals.extractedHexColors.includes('#0F5132'));
  assert.ok(signals.extractedHexColors.includes('#D97706'));
  assert.ok(signals.extractedFonts.includes('Fraunces'));
  assert.match(signals.textExcerpt, /Handcrafted Tamil heritage drinks/);

  // Redirect must be refused
  await assert.rejects(
    () =>
      scanPublicWebsiteForBrandSignals(
        'https://93.184.216.34/',
        async () =>
          new Response('', {
            status: 302,
            headers: { location: 'https://93.184.216.34/home' },
          })
      ),
    /HTTP 302 redirect/
  );
});

test('normalizeHexColor, sanitizeBusinessDnaProfile, and buildPomelliExternalBrief format clean output', () => {
  assert.equal(normalizeHexColor('#abc', '#000000'), '#AABBCC');
  assert.equal(normalizeHexColor('javascript:alert(1)', '#0F5132'), '#0F5132');

  const dna = sanitizeBusinessDnaProfile(
    {
      brandName: 'Paanagam (பானகம்)',
      tagline: 'Warm Tamil Heritage, Poured Fresh',
      brandSummary: 'Traditional Tamil drinks and tiffin crafted daily.',
      toneOfVoice: ['Warm', 'Authentic', 'Inviting'],
      tamilVoiceGuidance: 'Polite Chennai Tamil mixed naturally with warm hospitality cues.',
      colorPalette: {
        primary: '#0f5132',
        secondary: '#92400e',
        accent: 'invalid-color',
        surface: '#faf8f5',
        text: '#0f172a',
      },
      typography: {
        displayFont: 'Fraunces',
        bodyFont: 'Plus Jakarta Sans',
        styleNotes: 'Editorial serif headings with crisp sans body.',
      },
      photographyStyle: 'Morning golden-hour daylight on warm teakwood and brass tumblers.',
      heroDishes: ['Jaggery Panagam', 'Degree Filter Coffee'],
    },
    'Fallback'
  );

  assert.equal(dna.colorPalette.primary, '#0F5132');
  assert.equal(dna.colorPalette.accent, '#D97706');

  const brief = buildPomelliExternalBrief(dna);
  assert.match(brief, /Brand: Paanagam \(பானகம்\)/);
  assert.match(brief, /Primary #0F5132/);
  assert.match(brief, /Jaggery Panagam, Degree Filter Coffee/);
});
