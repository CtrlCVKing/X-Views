(() => {
  'use strict';
  const counts = new Map();
  const tweet = 'article[data-testid="tweet"]';
  const marker = '[data-x-restored-views]';
  const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
  const exact = new Intl.NumberFormat('zh-CN');
  let pending = false;

  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      document.querySelectorAll(tweet).forEach(render);
    });
  }

  // 引用、转帖和原帖各自使用自己的字符串 ID，避免长整数精度损失。
  function collect(data) {
    const stack = [data];
    let changed = false;
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      const id = node.rest_id ?? node.legacy?.id_str;
      const count = node.views?.count;
      const validCount = typeof count === 'string'
        ? /^\d{1,20}$/.test(count)
        : Number.isSafeInteger(count) && count >= 0;
      if (typeof id === 'string' && /^\d+$/.test(id) && validCount) {
        const value = String(count);
        if (counts.get(id) !== value) {
          counts.delete(id);
          counts.set(id, value);
          if (counts.size > 5000) counts.delete(counts.keys().next().value);
          changed = true;
        }
      }
      for (const child of Object.values(node)) {
        if (child && typeof child === 'object') stack.push(child);
      }
    }
    if (changed) schedule();
  }

  function isGraphQL(url) {
    return /^https:\/\/(?:www\.|api\.)?x\.com\/(?:i\/api\/)?graphql\//i.test(url);
  }

  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const result = Reflect.apply(originalFetch, this, args);
    result.then(response => {
      if (response.ok && isGraphQL(response.url)) return response.clone().json().then(collect);
    }).catch(() => {});
    return result;
  };

  function onLoad() {
    if (this.status !== 200 || !isGraphQL(this.responseURL)) return;
    try {
      if (this.responseType === 'json') collect(this.response);
      else if (!this.responseType || this.responseType === 'text') collect(JSON.parse(this.responseText));
    } catch { /* 忽略非 JSON 响应 */ }
  }
  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', onLoad);
    return Reflect.apply(originalSend, this, args);
  };

  function createBadge(withIcon) {
    const badge = document.createElement('span');
    badge.dataset.xRestoredViews = withIcon ? 'full' : 'number';
    badge.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font:400 13px Arial,sans-serif;white-space:nowrap;cursor:default;';
    badge.addEventListener('click', event => event.stopPropagation());
    if (withIcon) {
      badge.style.flex = '1 1 0%';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.cssText = 'width:18px;height:18px;flex-shrink:0';
      const path = document.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute('d', 'M4 20V10 M9.3 20V3 M14.7 20V13 M20 20V7');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '2');
      svg.append(path);
      badge.append(svg);
    } else badge.style.marginInlineStart = '4px';
    badge.append(document.createElement('span'));
    return badge;
  }

  function render(article) {
    const own = selector => Array.from(article.querySelectorAll(selector)).find(el => el.closest(tweet) === article);
    const like = own('[data-testid="like"],[data-testid="unlike"]');
    const group = like?.closest('[role="group"]');
    const time = own('a[href*="/status/"] time');
    const link = time?.closest('a');
    const id = link?.pathname.match(/\/status\/(\d+)/)?.[1];
    const value = counts.get(id);
    let badge = own(marker);
    if (!group || value === undefined) {
      badge?.remove();
      return;
    }
    const analytics = group.querySelector('a[href*="/analytics"]');
    // 如果 X 已经显示浏览数，保留原生控件。
    if (analytics && Array.from(analytics.childNodes).some(n => n !== badge && /\d/.test(n.textContent))) {
      badge?.remove();
      return;
    }
    const parent = analytics || group;
    if (badge && badge.parentNode !== parent) {
      badge.remove();
      badge = null;
    }
    if (!badge) {
      badge = createBadge(!analytics);
      if (analytics) analytics.append(badge);
      else {
        let slot = like;
        while (slot.parentElement !== group) slot = slot.parentElement;
        slot.after(badge);
      }
    }
    const neutral = group.querySelector('[data-testid="reply"] svg') || time || like;
    const color = getComputedStyle(neutral).color;
    if (badge.style.color !== color) badge.style.color = color;
    const label = exact.format(BigInt(value)) + ' 次浏览';
    if (badge.title !== label) {
      badge.title = label;
      badge.setAttribute('aria-label', label);
      badge.lastElementChild.textContent = compact.format(BigInt(value));
    }
  }

  new MutationObserver(records => {
    if (!counts.size || pending) return;
    for (const record of records) {
      const el = record.target;
      if (el.nodeType !== 1 || el.closest(marker)) continue;
      if (record.attributeName === 'style' && el !== document.documentElement && el !== document.body) continue;
      if (record.attributeName === 'style' || el.closest(tweet) ||
          Array.from(record.addedNodes).some(n => n.nodeType === 1 && (n.matches(tweet) || n.querySelector(tweet)))) {
        schedule();
        break;
      }
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['href', 'data-testid', 'style'] });
})();
