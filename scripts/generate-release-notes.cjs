#!/usr/bin/env node
/**
 * Builds the changelog included in every GitHub draft release.
 *
 * The list is generated from the commit subjects between the previous
 * release tag and the release commit, grouped by conventional-commit type
 * under Spanish headings. Release chores ("chore: Release vX") are excluded.
 *
 * Usage:
 *   node scripts/generate-release-notes.cjs --output release-notes.md
 *   node scripts/generate-release-notes.cjs --from v1.2.3 --to HEAD
 *
 * Environment: RELEASE_VERSION, RELEASE_SHA (set by the release workflow).
 */

const { execFileSync } = require('child_process');
const fs = require('fs');

const SECTIONS = [
  { types: ['feat'], title: 'Novedades' },
  { types: ['fix'], title: 'Correcciones' },
  { types: ['perf'], title: 'Rendimiento' },
  {
    types: ['refactor', 'style', 'test', 'docs', 'build', 'ci', 'chore'],
    title: 'Cambios internos',
  },
];

const git = args => execFileSync('git', args, { encoding: 'utf8' }).trim();

const parseSubject = subject => {
  const match = /^([a-z]+)(?:\(([^)]+)\))?!?:\s*(.+)$/i.exec(subject.trim());
  if (!match) {
    return { type: 'other', scope: null, message: subject.trim() };
  }
  return {
    type: match[1].toLowerCase(),
    scope: match[2] || null,
    message: match[3].trim(),
  };
};

const formatItem = subject => {
  const { scope, message } = parseSubject(subject);
  return scope ? `- [${scope}] ${message}` : `- ${message}`;
};

const buildReleaseNotes = subjects => {
  const grouped = new Map();
  for (const subject of subjects) {
    const trimmed = subject.trim();
    if (!trimmed || /^chore:\s*Release v/i.test(trimmed)) {
      continue;
    }
    const { type } = parseSubject(trimmed);
    const section =
      SECTIONS.find(candidate => candidate.types.includes(type)) ||
      SECTIONS[SECTIONS.length - 1];
    if (!grouped.has(section.title)) {
      grouped.set(section.title, []);
    }
    grouped.get(section.title).push(formatItem(trimmed));
  }

  const orderedTitles = [
    ...SECTIONS.map(section => section.title),
    ...[...grouped.keys()].filter(
      title => !SECTIONS.some(section => section.title === title),
    ),
  ];

  const parts = [];
  for (const title of orderedTitles) {
    const items = grouped.get(title);
    if (items && items.length) {
      parts.push(`## ${title}\n\n${items.join('\n')}`);
    }
  }
  return parts.length
    ? `${parts.join('\n\n')}\n`
    : 'Sin cambios destacables.\n';
};

const previousTag = toRef => {
  try {
    return git(['describe', '--tags', '--abbrev=0', `${toRef}^`]);
  } catch {
    return null;
  }
};

const main = () => {
  const args = process.argv.slice(2);
  const option = name => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };

  const toRef = option('--to') || process.env.RELEASE_SHA || 'HEAD';
  const fromRef = option('--from') || previousTag(toRef);
  const range = fromRef ? `${fromRef}..${toRef}` : toRef;

  const log = git(['log', '--no-merges', '--format=%s', range]);
  const notes = buildReleaseNotes(log ? log.split('\n') : []);
  const output = option('--output');

  if (output) {
    fs.writeFileSync(output, notes);
  } else {
    process.stdout.write(notes);
  }
};

if (require.main === module) {
  main();
}

module.exports = { buildReleaseNotes, parseSubject };
