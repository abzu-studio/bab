#!/usr/bin/env node
// Prepares the weekly release. No dependencies: only git and Node.
//
//   node scripts/weekly-release.mjs [--bump auto|patch|minor|major] [--dry]
//
// - No v* tag yet: releases the version package.json already says (1.0.0) with the notes from that
//   CHANGELOG section, without touching files.
// - With a tag: if there are commits since the last one, bumps the version (auto = minor: one release
//   per week), writes the new section at the top of the CHANGELOG and updates package.json and
//   package-lock. With nothing new, does nothing (skip=true).
// Writes the notes to .release-notes.md and leaves version, tag and skip in $GITHUB_OUTPUT.
// Never deploys: production is updated separately, with the owner's OK.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const bump = opt('--bump', 'auto');
const dry = args.includes('--dry');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const out = (k, v) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); console.log(`${k}=${v}`); };

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const changelog = existsSync('CHANGELOG.md') ? readFileSync('CHANGELOG.md', 'utf8') : '# Changelog\n';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.RELEASE_TZ || 'UTC' }).format(new Date());

let last = '';
try { last = git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*'); } catch { /* no tags yet */ }

const section = (v) => {
  const m = changelog.match(new RegExp(`^## \\[${v.replace(/\./g, '\\.')}\\][^\\n]*\\n([\\s\\S]*?)(?=^## \\[|(?![\\s\\S]))`, 'm'));
  return m ? m[1].trim() : '';
};

let version, notes;
if (!last) {
  version = pkg.version;
  notes = section(version) || 'First public version.';
} else {
  const subjects = git('log', `${last}..HEAD`, '--no-merges', '--format=%s')
    .split('\n').map((s) => s.trim()).filter(Boolean)
    .filter((s) => !/^Release \d+\.\d+\.\d+$/.test(s));
  if (!subjects.length) { out('skip', 'true'); console.log(`Nothing new since ${last}.`); process.exit(0); }
  const [M, m, p] = last.replace(/^v/, '').split('.').map(Number);
  const kind = bump === 'auto' ? 'minor' : bump;
  version = kind === 'major' ? `${M + 1}.0.0` : kind === 'patch' ? `${M}.${m}.${p + 1}` : `${M}.${m + 1}.0`;
  const bullets = [...new Set(subjects)].reverse().map((s) => `- ${s}`).join('\n');
  notes = bullets;
  if (!dry) {
    const head = `## [${version}] · ${today}\n\n${bullets}\n\n`;
    const i = changelog.search(/^## \[/m);
    writeFileSync('CHANGELOG.md', i < 0 ? `${changelog.trimEnd()}\n\n${head}` : changelog.slice(0, i) + head + changelog.slice(i));
    pkg.version = version;
    writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
    if (existsSync('package-lock.json')) {
      const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
      lock.version = version;
      if (lock.packages?.['']) lock.packages[''].version = version;
      writeFileSync('package-lock.json', JSON.stringify(lock, null, 2) + '\n');
    }
  }
}

const name = pkg.name;
writeFileSync('.release-notes.md', `${notes}\n\n---\nBuilt by Enki · Abzu Studio\n`);
out('skip', 'false');
out('version', version);
out('tag', `v${version}`);
out('name', name);
