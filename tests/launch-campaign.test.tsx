import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { LaunchCampaign } from '../src/components/LaunchCampaign';

test('only owners can mount the Web V2 campaign, on demand', async () => {
  const { JSDOM } = createRequire(import.meta.url)('jsdom');
  const dom = new JSDOM('<body></body>');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document });
  const { render, fireEvent } = await import('@testing-library/react');
  const view = render(<LaunchCampaign access={{ok:true,role:'OWNER',aal:'aal1'}} />);
  assert.equal(view.container.innerHTML, '');
  view.rerender(<LaunchCampaign access={{ok:true,role:'OWNER',aal:'aal2'}} />);
  assert.equal(view.container.querySelector('iframe'), null);
  const toggle = view.getByRole('button');
  fireEvent.click(toggle);
  const url = 'https://96degree.co.in/admin?conversation=';
  assert.equal(view.container.querySelector('iframe')?.src, url);
  assert.equal(view.getByRole('link').getAttribute('href'), url);
  fireEvent.click(toggle);
  assert.equal(view.container.querySelector('iframe'), null);
  fireEvent.click(toggle);
  view.rerender(<LaunchCampaign access={{ok:true,role:'ADMIN',aal:'aal2'}} />);
  assert.equal(view.container.innerHTML, '');
  view.unmount();
  dom.window.close();
});
