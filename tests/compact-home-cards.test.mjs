import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderPages } from '../scripts/templates.mjs';

const [profile, projects, technologies] = await Promise.all(['profile', 'projects', 'technologies'].map(async name => JSON.parse(await readFile(new URL(`../data/${name}.json`, import.meta.url)))));
const pages = renderPages({ profile, projects, technologies });
const home = pages.find(page => page.route === '/').content;
const escaped = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

test('Home Selected Projects links each captioned card to its All Projects entry', () => {
  const cards = [...home.matchAll(/<article class="project-photo-card" data-project-preview[\s\S]*?<\/article>/g)].map(match => match[0]);
  assert.equal(cards.length, projects.length);
  projects.forEach((project, index) => {
    const card = cards[index];
    assert.ok(card.includes(`href="/projects/#project-${project.id}"`));
    assert.ok(card.includes(`src="${project.previewScreens[0].src}"`));
    assert.ok(card.includes(`<p class="project-photo-category">${escaped(project.category)}</p>`));
    assert.ok(card.includes(`<h3 class="project-photo-title">${escaped(project.title)}</h3>`));
    assert.doesNotMatch(card,/data-details-open|data-project-id=|project-photo-category"><span>\d+/);
    assert.doesNotMatch(card,/project-summary|project-role|class="tags"|View Project|Case Study|Source|Live Site/);
    const gallery=home.match(new RegExp(`<section data-project-panel="${project.id}"[\\s\\S]*?</section>`))[0];
    assert.ok(gallery.includes(escaped(project.title)));
    assert.ok(gallery.includes(escaped(project.role)));
    assert.ok(gallery.includes(escaped(project.summary)));
    const facts=gallery.match(/<dl class="project-details-facts">([\s\S]*?)<\/dl>/)[1];
    assert.match(facts,/<dt>Role<\/dt>/);assert.match(facts,/<dt>Category<\/dt>/);assert.match(facts,/<dt>Status<\/dt>/);
    assert.doesNotMatch(facts,/<dt>Tools<\/dt>|class="tags"/);
    assert.equal((facts.match(/<dt>/g)||[]).length,3);
    assert.doesNotMatch(gallery, /data-preview-prev|data-preview-next|data-preview-select|data-preview-count/);
    for (const screen of project.previewScreens) {
      assert.ok(gallery.includes(`id="preview-${project.id}-${screen.id}"`));
      assert.ok(gallery.includes(`src="${screen.src}"`));
      if (screen.originalSrc) assert.ok(gallery.includes(`href="${screen.originalSrc}"`));
      if (screen.presentationLabel) assert.ok(gallery.includes(screen.presentationLabel));
    }
  });
});

test('Home retains all nine recent credentials and all ten supplied document previews', () => {
  const training = home.slice(home.indexOf('id="training"'), home.indexOf('id="ai"'));
  const cards = [...training.matchAll(/<article class="home-certificate card"[\s\S]*?<\/article>/g)].map(match => match[0]);
  const recentCount = profile.certifications.filter(item => item.period !== 'June 2018').length;
  assert.equal(cards.length, recentCount + 1);
  for (const item of profile.certifications) {
    const card = cards.find(card => card.includes(escaped(item.title)));
    assert.ok(card, item.title);
    for (const text of [item.organization, item.period].filter(Boolean)) assert.ok(card.includes(escaped(text)));
    if (item.preview) { assert.ok(card.includes(item.preview.src)); assert.doesNotMatch(card,/data-certificate-open|data-certificate-original/); }
    else { assert.match(card, /Certificate preview unavailable/); assert.doesNotMatch(card, /class="certificate-preview"/); }
  }
  assert.equal((training.match(/class="certificate-preview"/g) || []).length, recentCount + 1);
  assert.match(training, new RegExp(`Professional development · ${recentCount} entries`));
  assert.match(training, new RegExp(`all ${recentCount} entries`));
  assert.match(training, /tabindex="0" role="region"/);
  assert.match(training, /Earlier training/);
});

test('matching Education and Experience panels retain every record and bullet', () => {
  const foundation = home.slice(home.indexOf('id="education"'), home.indexOf('id="training"'));
  assert.equal((foundation.match(/name="experience-rows"/g) || []).length, profile.experience.length);
  assert.match(foundation, /— Education/);
  assert.match(foundation, /Student training &amp; work immersion/);
  for (const item of [...profile.education, ...profile.experience]) {
    for (const text of [item.title, item.organization, item.period, item.location, ...(item.bullets || [])].filter(Boolean)) assert.ok(foundation.includes(escaped(text)), text);
  }
});
