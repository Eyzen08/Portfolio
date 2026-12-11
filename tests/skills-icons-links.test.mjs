import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { skillIconId, shell } from '../scripts/templates.mjs';

const technologies = JSON.parse(await readFile(new URL('../data/technologies.json', import.meta.url), 'utf8'));
const profile = JSON.parse(await readFile(new URL('../data/profile.json', import.meta.url), 'utf8'));

test('every technology skill has a unique valid local SVG icon', async () => {
  const iconIds = technologies.map(skillIconId);
  assert.equal(new Set(iconIds).size, technologies.length, 'each technology has its own icon');
  for (const technology of technologies) {
    const iconId = skillIconId(technology);
    assert.match(iconId, /^[a-z0-9_-]+$/, technology.name);
    const source = await readFile(new URL(`../assets/icons/${iconId}.svg`, import.meta.url), 'utf8');
    assert.match(source, /<svg\b/, technology.name);
    assert.match(source, /\bviewBox=/, technology.name);
    assert.doesNotMatch(source, /<script\b/i, technology.name);
    assert.doesNotMatch(source, /(?:href|src)=["']https?:\/\//i, technology.name);
  }
});

test('external links open safely while portfolio, in-page, email, and preview links stay unchanged', () => {
  const page = {
    route: '/',
    title: 'Link behavior test',
    description: 'Link behavior',
    content: '<a data-link="site" href="https://ejmedilo.vercel.app/stack/">Site</a><a data-link="external" href="https://docs.example.com/guide">External site</a><a data-link="document" href="https://docs.example.com/guide.pdf">External document</a><a data-link="portfolio" href="/projects/">Projects</a><a data-link="anchor" href="#contact">Contact</a><a data-link="email" href="mailto:ej@example.com">Email</a><a data-link="preview" href="/assets/preview.png" data-details-open>Preview</a>',
  };
  const html = shell(page, { profile, release: false, origin: 'https://ejmedilo.vercel.app' });
  const anchor = name => html.match(new RegExp(`<a\\b(?=[^>]*data-link="${name}")[^>]*>`))?.[0];
  for (const name of ['external', 'document']) {
    assert.match(anchor(name), /target="_blank"/);
    assert.match(anchor(name), /rel="[^"]*noopener[^"]*noreferrer/);
  }
  for (const name of ['site', 'portfolio', 'anchor', 'email', 'preview']) {
    assert.ok(anchor(name), name);
    assert.doesNotMatch(anchor(name), /target="_blank"/, name);
    assert.doesNotMatch(anchor(name), /rel="[^"]*(?:noopener|noreferrer)/, name);
  }
});
