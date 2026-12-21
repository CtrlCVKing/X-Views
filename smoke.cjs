'use strict';

const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');

const card = id => `
  <article data-testid="tweet">
    <a href="/example/status/${id}"><time>now</time></a>
    <div role="group"><button data-testid="like">Like</button></div>
  </article>`;

const fixture = { data: [
  { rest_id: '101', views: { count: '27' },
    quoted_status_result: { result: { rest_id: '102', views: { count: '1306724' } } } },
  { rest_id: '103', views: { count: 0 } },
  { rest_id: '104', views: { count: 'unknown' } },
  { rest_id: '105' }
] };

async function run() {
  const context = await chromium.launchPersistentContext('', {
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    ignoreDefaultArgs: ['--disable-extensions'],
    headless: true, args: ['--enable-unsafe-extension-debugging']
  });
  try {
    const session = await context.browser().newBrowserCDPSession();
    await session.send('Extensions.loadUnpacked', { path: __dirname });
    await new Promise(resolve => setTimeout(resolve, 500));
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      if (route.request().isNavigationRequest()) {
        return route.fulfill({ contentType: 'text/html', body: [101, 102, 104, 105].map(card).join('') });
      }
      if (route.request().url().endsWith('/i/api/graphql/mock/HomeTimeline')) {
        return route.fulfill({ json: fixture });
      }
      return route.abort();
    });
    const badges = page.locator('[data-x-restored-views]');
    for (const mode of ['fetch', 'xhr']) {
      await page.goto('https://x.com/home');
      const data = await page.evaluate(async mode => {
        const url = '/i/api/graphql/mock/HomeTimeline';
        if (mode === 'fetch') return (await fetch(url)).json();
        return new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('GET', url);
          xhr.responseType = 'json';
          xhr.onload = () => resolve(xhr.response);
          xhr.onerror = reject;
          xhr.send();
        });
      }, mode);
      assert.deepEqual(data, fixture);
      await badges.nth(1).waitFor();
      assert.deepEqual(await badges.allTextContents(), ['27', '1.3M']);
      assert.equal(await badges.nth(1).getAttribute('title'), '1,306,724 次浏览');
      await page.locator('time').first().evaluate(el => el.parentNode.href = '/example/status/103');
      await badges.getByText('0', { exact: true }).waitFor();
      await page.locator('[role=group]').first().evaluate(group => {
        const link = document.createElement('a');
        link.href = '/example/status/103/analytics';
        link.textContent = '0';
        group.append(link);
      });
      await badges.nth(1).waitFor({ state: 'detached' });
      assert.deepEqual(await badges.allTextContents(), ['1.3M']);
    }
    assert.deepEqual(errors, []);
    console.log('PASS');
  } finally {
    await context.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
