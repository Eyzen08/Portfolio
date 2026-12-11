import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderPages } from '../scripts/templates.mjs';
import { initProjectCarousel } from '../assets/project-carousel.js';

const [profile, projects, technologies] = await Promise.all(['profile', 'projects', 'technologies'].map(async name =>
  JSON.parse(await readFile(new URL(`../data/${name}.json`, import.meta.url)))));
const escaped = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

test('Home Projects is a centered continuous loop of cards linking to All Projects entries', async () => {
  const pages = renderPages({ profile, projects, technologies });
  const home = pages.find(page => page.route === '/').content;
  assert.equal((home.match(/data-project-carousel-track/g) || []).length, 1);
  assert.match(home, /aria-roledescription="carousel" aria-label="Selected projects"/);
  assert.match(home, /aria-label="Previous project"/);
  assert.match(home, /aria-label="Next project"/);
  const track = home.match(/data-project-carousel-track[^>]*>([\s\S]*?)<\/div><button class="project-carousel-arrow project-carousel-arrow--next"/)?.[1];
  assert.ok(track);
  assert.equal((track.match(/data-project-preview/g) || []).length, projects.length);
  assert.equal((track.match(/data-project-carousel-copy="previous"/g) || []).length, 1);
  assert.equal((track.match(/data-project-carousel-copy="next"/g) || []).length, projects.length);
  assert.match(track, /aria-hidden="true"/);
  assert.doesNotMatch(track, /project-feature-copy|project-summary|project-role|class="tags"|Case Study|Source|Live Site/);
  const cards = [...track.matchAll(/<article class="project-photo-card" data-project-preview[\s\S]*?<\/article>/g)].map(match => match[0]);
  for (const [index, project] of projects.entries()) {
    assert.ok(cards[index].includes(`alt="${escaped(project.previewScreens[0].alt)}"`));
    assert.ok(cards[index].includes(`<p class="project-photo-category">${escaped(project.category)}</p>`));
    assert.ok(cards[index].includes(`<h3 class="project-photo-title">${escaped(project.title)}</h3>`));
    assert.ok(cards[index].includes(`href="/projects/#project-${project.id}"`));
    assert.doesNotMatch(cards[index], /data-details-open|data-project-id=|project-photo-category"><span>\d+/);
  }

  const projectPage = pages.find(page => page.route === '/projects/').content;
  assert.doesNotMatch(projectPage, /data-project-carousel/);
  assert.match(projectPage, /data-project-grid/);
  assert.equal((projectPage.match(/<article class="project-card card project-feature"/g) || []).length, projects.length);
  for (const project of projects) assert.ok(projectPage.includes(`id="project-${project.id}"`));

  const css = await readFile(new URL('../assets/redesign.css', import.meta.url), 'utf8');
  const carouselStyles = await readFile(new URL('../assets/project-carousel.js', import.meta.url), 'utf8');
  assert.match(css, /\.project-carousel\{position:relative;padding:14px 56px 0;border:1px solid var\(--line\);border-radius:22px/);
  assert.match(css, /\.project-carousel-track\.featured-grid\{[^}]*border-radius:16px/);
  assert.match(css, /\.project-carousel-track>\.project-photo-card\{[^}]*flex:0 0 min\(70%, 800px\)/);
  assert.match(css, /\.project-carousel-track>\.project-photo-card\{flex-basis:78%\}/);
  assert.match(css, /mask-composite:intersect/);
  assert.match(css, /\.project-carousel-track\.featured-grid\{[^}]*scrollbar-width:none/);
  assert.match(css, /\.project-carousel-track\.featured-grid::-webkit-scrollbar\{display:none\}/);
  assert.match(css, /\.project-carousel-arrow\{position:absolute;top:50%/);
  assert.match(css, /\.project-carousel-track\[data-loop="true"\]>\.project-photo-card--copy\{display:block\}/);
  assert.match(carouselStyles, /const centeredLeft = card =>/);
  assert.match(carouselStyles, /const AUTOPLAY_SPEED = 45/);
  assert.match(css, /\.project-photo\{[^}]*transition:transform 700ms/);
});

function node(dataset = {}) {
  const classes = new Set();
  return {
    dataset, hidden: false, listeners: {}, attributes: {},
    classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) },
    addEventListener(type, callback) { this.listeners[type] = callback; },
    setAttribute(name, value) { this.attributes[name] = value; },
    getAttribute(name) { return this.attributes[name]; }
  };
}

function fixture(t, { cardWidth = 300 } = {}) {
  const names = ['document', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'ResizeObserver', 'MutationObserver'];
  const originals = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  t.after(() => originals.forEach((descriptor, name) =>
    descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name]));

  let resize;
  globalThis.ResizeObserver = class { constructor(callback) { resize = callback; } observe() {} };
  let rootMutation;
  globalThis.MutationObserver = class { constructor(callback) { rootMutation = callback; } observe() {} };
  const frames = new Map();
  const timeouts = [];
  let nextFrame = 0;
  globalThis.requestAnimationFrame = callback => { const id = ++nextFrame; frames.set(id, callback); return id; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  globalThis.setTimeout = callback => { timeouts.push(callback); return timeouts.length; };
  globalThis.clearTimeout = () => {};

  let track;
  const card = (offset, index, copy = '') => Object.assign(node({
    projectIndex: String(index),
    ...(copy ? { projectCarouselCopy: copy } : {})
  }), {
    getBoundingClientRect() { return { left: 100 + offset - track.scrollLeft, width: cardWidth }; }
  });
  const previousCopy = card(0, 2, 'previous');
  const cards = [card(374, 0), card(748, 1), card(1122, 2)];
  const nextCopies = [card(1496, 0, 'next'), card(1870, 1, 'next'), card(2244, 2, 'next')];
  track = Object.assign(node(), {
    scrollLeft: 0, scrollWidth: 2700, clientWidth: 300,
    getBoundingClientRect() { return { left: 100 }; },
    querySelector(selector) {
      return selector === '[data-project-carousel-copy="previous"]' ? previousCopy : null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-project-preview]') return cards;
      if (selector === '[data-project-carousel-copy="next"]') return nextCopies;
      return [];
    },
    setPointerCapture() {}, releasePointerCapture() {}
  });
  const previous = node(), next = node();
  const carousel = Object.assign(node(), {
    querySelector: selector => ({
      '[data-project-carousel-track]': track,
      '[data-project-carousel-prev]': previous,
      '[data-project-carousel-next]': next
    })[selector],
    contains: target => target === track || target === previous || target === next
  });
  const rootClasses = new Set();
  const root = { dataset: { motion: 'full' }, classList: { contains: name => rootClasses.has(name) } };
  const documentListeners = {};
  globalThis.document = {
    hidden: false, documentElement: root,
    querySelectorAll: () => [carousel],
    addEventListener(type, callback) { documentListeners[type] = callback; }
  };
  initProjectCarousel();
  const runFrame = time => {
    const entry = frames.entries().next().value;
    assert.ok(entry, 'a movement frame is scheduled');
    frames.delete(entry[0]);
    entry[1](time);
  };
  const finishTween = (start = 0) => {
    runFrame(start);
    runFrame(start + 240);
    runFrame(start + 480);
  };
  return {
    carousel, track, cards, previous, next, frames, documentListeners, root, rootClasses,
    runFrame, finishTween, notifyMutation: () => rootMutation?.(), resize: () => resize?.()
  };
}

test('the first featured card is centered when it is narrower than the track', t => {
  const f = fixture(t, { cardWidth: 250 });
  assert.equal(f.track.scrollLeft, 349);
});

test('arrows and focused track keys advance exactly one project and wrap cleanly', t => {
  const f = fixture(t);
  assert.equal(f.track.scrollLeft, 374);
  f.next.listeners.click();
  f.finishTween();
  assert.equal(f.track.scrollLeft, 748);
  f.track.listeners.keydown({ target: f.track, key: 'ArrowRight', preventDefault() {} });
  f.finishTween(500);
  assert.equal(f.track.scrollLeft, 1122);
  f.previous.listeners.click();
  f.finishTween(1000);
  assert.equal(f.track.scrollLeft, 748);

  f.track.scrollLeft = 374;
  f.previous.listeners.click();
  f.finishTween(1500);
  assert.equal(f.track.scrollLeft, 1122, 'Previous from the first card selects the last card');
  f.next.listeners.click();
  f.finishTween(2000);
  assert.equal(f.track.scrollLeft, 374, 'Next from the last card selects the first card');
});

test('ordinary card clicks remain native while pointer release outside the track resets dragging', t => {
  const f = fixture(t);
  f.track.listeners.pointerdown({ pointerType: 'mouse', button: 0, pointerId: 7, clientX: 100 });
  f.track.listeners.pointerup({ pointerId: 7 });
  let prevented = false;
  f.track.listeners.click({ preventDefault() { prevented = true; }, stopPropagation() {} });
  assert.equal(prevented, false, 'a click without a drag is not swallowed');

  f.track.listeners.pointerdown({ pointerType: 'mouse', button: 0, pointerId: 8, clientX: 100 });
  f.documentListeners.pointerup({ pointerId: 8 });
  assert.equal(f.frames.size, 1, 'release outside the track resumes autoplay');
});

test('autoplay moves continuously at a steady pace and loops without a visible reset', t => {
  const f = fixture(t);
  const start = f.track.scrollLeft;
  f.runFrame(0);
  f.runFrame(16);
  assert.ok(f.track.scrollLeft > start && f.track.scrollLeft < start + 1);
  const afterFirstFrame = f.track.scrollLeft;
  f.runFrame(32);
  assert.ok(f.track.scrollLeft > afterFirstFrame && f.track.scrollLeft < afterFirstFrame + 1);

  const cycleStart = 374;
  const cycleEnd = 1496;
  f.track.scrollLeft = cycleEnd - 0.4;
  const before = f.track.scrollLeft;
  const nextCopyLeftBefore = 100 + 1496 - before;
  f.runFrame(48);
  const originalLeftAfter = 100 + 374 - f.track.scrollLeft;
  assert.ok(f.track.scrollLeft > cycleStart && f.track.scrollLeft < cycleStart + 1);
  assert.ok(Math.abs((originalLeftAfter - nextCopyLeftBefore) + 0.72) < 0.1);
});

test('hover keeps automatic motion while focus, drag, touch and an open project pause it', t => {
  const f = fixture(t);
  f.runFrame(0);
  assert.equal(f.carousel.listeners.pointerenter, undefined);
  assert.equal(f.carousel.listeners.pointerleave, undefined);
  assert.equal(f.frames.size, 1, 'pointing at the carousel does not pause it');
  f.runFrame(16);
  assert.equal(f.frames.size, 1, 'autoplay continues while the pointer remains over the carousel');

  f.carousel.listeners.focusin();
  assert.equal(f.frames.size, 0);
  f.carousel.listeners.focusout({ relatedTarget: null });
  assert.equal(f.frames.size, 1);

  f.track.listeners.pointerdown({ pointerType: 'mouse', button: 0, pointerId: 1, clientX: 100 });
  assert.equal(f.frames.size, 0);
  f.track.listeners.pointermove({ pointerId: 1, clientX: 60, preventDefault() {} });
  assert.ok(Math.abs(f.track.scrollLeft - 414.72) < 0.01);
  f.track.listeners.pointerup({ pointerId: 1 });
  assert.equal(f.frames.size, 1);

  f.track.listeners.touchstart({ touches: [{ clientX: 100 }] });
  assert.equal(f.frames.size, 0);
  f.track.scrollLeft += 40;
  f.track.listeners.scroll();
  f.track.listeners.touchmove({ touches: [{ clientX: 80 }] });
  f.track.listeners.touchend();
  assert.equal(f.frames.size, 1);
  let prevented = false;
  f.track.listeners.click({ preventDefault() { prevented = true; }, stopPropagation() {} });
  assert.equal(prevented, true, 'a swipe does not trigger a project click');

  f.rootClasses.add('preview-open');
  f.notifyMutation();
  assert.equal(f.frames.size, 0);
});

test('autoplay respects reduced motion and responsive overflow changes', t => {
  const f = fixture(t);
  f.root.dataset.motion = 'reduced';
  f.documentListeners.motionchange();
  assert.equal(f.frames.size, 0);
  f.next.listeners.click();
  f.finishTween();
  assert.equal(f.track.scrollLeft, 748, 'manual arrows remain usable with reduced motion');

  f.root.dataset.motion = 'full';
  f.documentListeners.motionchange();
  assert.equal(f.frames.size, 1);
  f.track.clientWidth = 1200;
  f.resize();
  assert.equal(f.frames.size, 0);
  assert.equal(f.next.attributes['aria-disabled'], 'true');
  f.track.clientWidth = 300;
  f.resize();
  assert.equal(f.frames.size, 1);
  assert.equal(f.next.attributes['aria-disabled'], 'false');
});
