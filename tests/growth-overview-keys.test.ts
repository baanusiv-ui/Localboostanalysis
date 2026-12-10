import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import GrowthOverview from '../src/components/modules/GrowthOverview';

test('GrowthOverview renders sibling panels with unique React keys for restaurantId', () => {
  const originalConsoleError = console.error;
  const consoleErrors: string[] = [];
  console.error = (...args: unknown[]) => {
    consoleErrors.push(args.map((arg) => String(arg)).join(' '));
  };

  try {
    const html = renderToStaticMarkup(
      React.createElement(GrowthOverview, {
        restaurantId: 179488029549105,
        organisationId: 1,
      })
    );

    assert.ok(html.includes('Digital Growth Intelligence'));
    assert.ok(html.includes('PageSpeed performance audit'));
    assert.ok(html.includes('Website monitoring settings'));
    assert.deepEqual(
      consoleErrors.filter((msg) => msg.includes('same key')),
      [],
      `Unexpected duplicate key error: ${consoleErrors.join('\n')}`
    );
  } finally {
    console.error = originalConsoleError;
  }
});
