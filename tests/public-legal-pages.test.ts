import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DATA_DELETION_PATH,
  PRIVACY_POLICY_PATH,
  renderDataDeletionHtml,
  renderPrivacyPolicyHtml,
} from '../src/services/public-legal-pages.ts';
import {
  generateRobotsTxt,
  generateSitemapXml,
  getActivePublicValayapattySnapshot,
} from '../src/services/public-landing-service.ts';

test('Privacy Policy static HTML contains all required Paanagam-Intelligence-Hub sections and metadata', () => {
  const html = renderPrivacyPolicyHtml();
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes('Paanagam-Intelligence-Hub'));
  assert.ok(html.includes('Paanagam (பானகம்)'));
  assert.ok(html.includes('Valayapatty, Namakkal, Tamil Nadu'));
  assert.ok(html.includes('https://96degree.co.in'));
  assert.ok(html.includes('psivakumar1974@gmail.com'));
  assert.ok(html.includes('November 28, 2026'));
  assert.ok(html.includes('Overview'));
  assert.ok(html.includes('Information We Collect'));
  assert.ok(html.includes('Facebook Page'));
  assert.ok(html.includes('Instagram Business'));
  assert.ok(html.includes('WhatsApp Cloud API'));
  assert.ok(html.includes('How We Use Information'));
  assert.ok(html.includes('Data Storage &amp; Security'));
  assert.ok(html.includes('Data Retention &amp; Deletion'));
  assert.ok(html.includes('Contact Information'));
  assert.ok(html.includes(`href="${DATA_DELETION_PATH}"`));
});

test('Data Deletion static HTML contains Meta permission revocation and email request instructions', () => {
  const html = renderDataDeletionHtml();
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes('User Data Deletion Instructions'));
  assert.ok(html.includes('Paanagam-Intelligence-Hub'));
  assert.ok(html.includes('Apps and Websites'));
  assert.ok(html.includes('psivakumar1974@gmail.com'));
  assert.ok(html.includes('Data Deletion Request — Paanagam Intelligence Hub'));
  assert.ok(html.includes('7 business days'));
  assert.ok(html.includes(`href="${PRIVACY_POLICY_PATH}"`));
});

test('robots.txt and sitemap.xml allow Meta crawlers to access /privacy-policy and /data-deletion', () => {
  const robots = generateRobotsTxt();
  assert.ok(robots.includes('User-agent: facebookexternalhit'));
  assert.ok(robots.includes('Allow: /privacy-policy'));
  assert.ok(robots.includes('Allow: /data-deletion'));

  const sitemap = generateSitemapXml(getActivePublicValayapattySnapshot());
  assert.ok(sitemap.includes('https://96degree.co.in/privacy-policy'));
  assert.ok(sitemap.includes('https://96degree.co.in/data-deletion'));
});
