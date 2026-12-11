import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PageStack, type PagePanel } from '../../src/components/PageStack';

/**
 * Regression tests for the page-switching / overlap defect.
 *
 * The bug was that pages were conditionally rendered one at a time
 * (`{activeTab === 'x' && <Page/>}`), so every switch unmounted the previous page and
 * destroyed its scroll position, composer draft and in-progress tool state, with no
 * stacking context to animate between. PageStack keeps every visited page mounted and
 * stacks them instead; these tests pin that contract.
 */

const panels: PagePanel[] = [
  { id: 'chat', label: 'AI Chat', node: createElement('p', null, 'chat panel') },
  { id: 'tools', label: 'AI Tools', node: createElement('p', null, 'tools panel') },
  { id: 'plans', label: 'Plans', node: createElement('p', null, 'plans panel') },
];

function render(activeId: string, transition: 'push' | 'pop' | 'none' = 'none'): string {
  return renderToStaticMarkup(
    createElement(PageStack, { activeId, transition, panels }),
  );
}

/** Pull the opening <section ...> tag for one page so its attributes can be inspected. */
function sectionTag(html: string, id: string): string {
  const match = html.match(new RegExp(`<section[^>]*data-page-id="${id}"[^>]*>`));
  assert.ok(match, `expected a rendered section for page "${id}"`);
  return match[0];
}

test('every visited page stays mounted, so switching cannot destroy drafts or scroll', () => {
  const html = render('chat');

  // All three pages are in the same tree at once — the core keep-alive guarantee.
  assert.match(html, /chat panel/);
  assert.match(html, /tools panel/);
  assert.match(html, /plans panel/);

  // Exactly one page is the active top layer.
  assert.equal(html.match(/data-page-active="true"/g)?.length, 1);
  assert.equal(html.match(/data-page-active="false"/g)?.length, 2);
});

test('the active page is the interactive top layer and the rest are inert', () => {
  const html = render('chat');

  const chat = sectionTag(html, 'chat');
  const tools = sectionTag(html, 'tools');

  assert.match(chat, /data-page-active="true"/);
  assert.match(chat, /z-20/);
  assert.doesNotMatch(chat, /pointer-events-none/);
  assert.doesNotMatch(chat, /aria-hidden/);

  assert.match(tools, /data-page-active="false"/);
  assert.match(tools, /z-10/);
  assert.match(tools, /pointer-events-none/);
  assert.match(tools, /aria-hidden="true"/);
  // `inert` keeps taps and screen-reader focus out of the page underneath.
  assert.match(tools, /inert/);
});

test('moving to another page keeps the previous page underneath instead of unmounting it', () => {
  const html = render('tools', 'push');

  const chat = sectionTag(html, 'chat');
  const tools = sectionTag(html, 'tools');

  // Chat is still rendered (draft/scroll intact) but no longer interactive.
  assert.match(html, /chat panel/);
  assert.match(chat, /data-page-active="false"/);
  assert.match(chat, /pointer-events-none/);

  // Tools is now the top layer.
  assert.match(tools, /data-page-active="true"/);
  assert.match(tools, /z-20/);
});

test('page layers are opaque and clipped so one page cannot bleed over another', () => {
  const html = render('plans');

  for (const panel of panels) {
    const tag = sectionTag(html, panel.id);
    // An opaque background is what stops the page beneath showing through.
    assert.match(tag, /bg-\[#FFFDF9\]/);
    assert.match(tag, /absolute inset-0/);
    assert.match(tag, /overflow-hidden/);
  }
});
