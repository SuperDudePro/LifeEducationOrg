import test from 'node:test';
import assert from 'node:assert/strict';
import { ORIGIN, SECTIONS, validateLeLlms } from './lellm.mjs';

/* ---------- fixture: domain and post slugs are invented ---------- */

const [CORE, DOMAINS, POSTS, OTHER] = SECTIONS;
const u = (path) => ORIGIN + path;
const GHOST = u('/posts/ghost');
const PROSE = 'Practical skills for families.';

const expected = () => ({
  [CORE]: ['/why', '/floor', '/by-18', '/domains', '/qa'].map(u),
  [DOMAINS]: Array.from({ length: 10 }, (_, i) => u(`/domains/domain-${String(i + 1).padStart(2, '0')}`)),
  [POSTS]: ['/posts/sample-one', '/posts/sample-two', '/posts/sample-three'].map(u),
  [OTHER]: ['/ask', '/contact', '/sitemap.xml'].map(u),

});
const entry = (url, i) => (i % 2 === 0 ? `- [Label ${i}](${url}): Description ${i}.` : `- [Label ${i}](${url})`);
const render = (sections = expected(), titles = SECTIONS) => [
  '# Life Education', '', PROSE, '',
  ...titles.flatMap((title) => [`## ${title}`, '', ...sections[title].map(entry), '']),
].join('\n');

/* ---------- helpers ---------- */

const bytes = (text) => new TextEncoder().encode(text);
const toBytes = (value) => (typeof value === 'string' ? bytes(value) : value);
const run = (text, { expectedBySection = expected(), dist = text } = {}) => validateLeLlms({
  expectedBySection, publicLlmsBytes: toBytes(text), distLlmsBytes: toBytes(dist),
});
const codes = (result) => [...new Set(result.diagnostics.map((d) => d.code))].sort();
const passes = (result) => assert.deepEqual([result.ok, result.diagnostics], [true, []]);

const fails = (result, expectedCodes, name) => {
  assert.equal(result.ok, false, name);
  assert.deepEqual(codes(result), expectedCodes, name);
};
/* Throws unless the text occurs exactly once, so no fixture is a silent no-op. */
const edit = (from, to, text = render()) => {
  assert.equal(text.split(from).length, 2, `edit must match exactly once: ${from}`);
  return text.replace(from, () => to);
};
const insertPost = (line) => edit(`## ${POSTS}\n`, `## ${POSTS}\n${line}\n`);

/* ---------- must pass ---------- */

test('clean index passes with exact counts', () => {
  const result = run(render());
  passes(result);

  assert.deepEqual(result.counts, {
    [CORE]: { expected: 5, listed: 5 }, [DOMAINS]: { expected: 10, listed: 10 },
    [POSTS]: { expected: 3, listed: 3 }, [OTHER]: { expected: 3, listed: 3 },
  });
  passes(run(Buffer.from(render())));
});

test('labels, descriptions and plain blockquotes may differ freely', () => {
  let text = edit(`- [Label 1](${u('/floor')})`, `- [Why \\[not\\] this? \u2615](${u('/floor')}): Less < more [really].`);
  text = edit(PROSE, '> Practical skills for families.\n>\n> From 12 to 18, and after.', text);
  passes(run(text));
  passes(run(render().trimEnd()));
});

/* ---------- sections ---------- */


test('section swap fails even when the flattened URL set is identical', () => {
  const swapped = expected();
  [swapped[DOMAINS][0], swapped[POSTS][0]] = [swapped[POSTS][0], swapped[DOMAINS][0]];
  assert.deepEqual(Object.values(swapped).flat().sort(), Object.values(expected()).flat().sort());
  fails(run(render(swapped)), ['MISSING_URL', 'WRONG_SECTION']);

  let headings = edit(`## ${DOMAINS}`, '## HOLD');
  headings = edit(`## ${POSTS}`, `## ${DOMAINS}`, headings);
  headings = edit('## HOLD', `## ${POSTS}`, headings);
  fails(run(headings), ['MISSING_URL', 'WRONG_SECTION'], 'headings swapped');

  const e = expected();
  fails(run(render(), { expectedBySection: { ...e, [DOMAINS]: e[POSTS], [POSTS]: e[DOMAINS] } }), ['MISSING_URL', 'WRONG_SECTION'], 'expected swapped');
});

test('every section appears exactly once under its exact heading', () => {

  for (const title of SECTIONS) {
    fails(run(render(expected(), SECTIONS.filter((t) => t !== title))), ['MISSING_SECTION', 'MISSING_URL'], title);
    fails(run(`${render()}\n## ${title}\n`), ['DUPLICATE_SECTION'], title);
  }
  for (const heading of ['# Posts', '### Posts', '##Posts', '##  Posts', '## posts', '## Posts ', '## Posts ##', '## Posts (3)']) {
    fails(run(edit('## Posts', heading)), ['MISSING_SECTION', 'MISSING_URL', 'UNBOUND_LINE', 'UNKNOWN_HEADING'], heading);
  }
  fails(run(`${render()}\n## Drafts\n\n- [Idea](${GHOST})\n`), ['UNBOUND_LINE', 'UNKNOWN_HEADING']);
});

test('title and preamble are required, and nothing may precede the title', () => {
  fails(run(edit('# Life Education\n\n', '')), ['BAD_TITLE']);
  fails(run(edit('# Life Education', `# Life [Education](${GHOST})`)), ['BAD_TITLE']);
  fails(run(edit(`${PROSE}\n\n`, '')), ['MISSING_PREAMBLE']);
  fails(run(`Hello\n${render()}`), ['BAD_TITLE', 'UNBOUND_LINE', 'UNKNOWN_HEADING']);
  fails(run('\n'), ['BAD_TITLE', 'MISSING_PREAMBLE', 'MISSING_SECTION', 'MISSING_URL']);

});

/* ---------- identity ---------- */

test('wrong hosts and schemes fail', () => {
  for (const wrong of [
    'http://www.lifeeducation.org/why', 'https://lifeeducation.org/why', 'https://WWW.lifeeducation.org/why',
    'https://www.lifeeducation.org:443/why', 'https://www.lifeeducation.org.evil.test/why',
    'https://www.lifeeducation.org@evil.test/why', 'https://evil.test/https://www.lifeeducation.org/why',
    '//www.lifeeducation.org/why', '/why',
  ]) fails(run(edit(`(${u('/why')})`, `(${wrong})`)), ['MISSING_URL', 'WRONG_ORIGIN'], wrong);
});

test('raw URL variants are not normalized into a match', () => {
  for (const path of ['/why/', '/Why', '/why?ref=llms', '/why#top', '/%77hy', '/floor/../why', '//why']) {
    fails(run(edit(`(${u('/why')})`, `(${u(path)})`)), ['MISSING_URL', 'UNEXPECTED_URL'], path);

  }
});

test('duplicates fail in one section, across sections, and when they hide a missing URL', () => {
  const one = u('/posts/sample-one');
  fails(run(insertPost(`- [Same page, new label](${one})`)), ['DUPLICATE_URL']);
  fails(run(edit(`## ${OTHER}\n`, `## ${OTHER}\n- [Again](${u('/why')})\n`)), ['DUPLICATE_URL', 'WRONG_SECTION']);
  fails(run(edit(`(${u('/posts/sample-two')})`, `(${one})`)), ['DUPLICATE_URL', 'MISSING_URL'], 'same count');
});

test('a draft leak fails and is named, including at the same count', () => {
  const draft = u('/posts/coming-soon');
  const result = run(insertPost(`- [Coming Soon](${draft}): Draft.`));
  fails(result, ['UNEXPECTED_URL']);
  assert.deepEqual([result.diagnostics[0].section, result.diagnostics[0].url], [POSTS, draft]);
  fails(run(edit(`(${u('/posts/sample-two')})`, `(${draft})`)), ['MISSING_URL', 'UNEXPECTED_URL']);

});

test('removing, repeating or moving any single URL fails', () => {
  for (const section of SECTIONS) {
    for (const url of expected()[section]) {
      const removed = expected();
      removed[section] = removed[section].filter((x) => x !== url);
      fails(run(render(removed)), ['MISSING_URL'], `removed ${url}`);

      const repeated = expected();
      repeated[section].push(url);
      fails(run(render(repeated)), ['DUPLICATE_URL'], `repeated ${url}`);

      for (const other of SECTIONS.filter((title) => title !== section)) {
        const moved = { ...removed, [other]: [...removed[other], url] };
        fails(run(render(moved)), ['MISSING_URL', 'WRONG_SECTION'], `moved ${url} to ${other}`);

      }
    }
  }
});

/* ---------- line format ---------- */

const GHOST_BULLETS = [
  `1. [Ghost](${GHOST})`, `1) [Ghost](${GHOST})`, `* [Ghost](${GHOST})`, `+ [Ghost](${GHOST})`, `  - [Ghost](${GHOST})`,
  `\u2022 [Ghost](${GHOST})`, `\u2013 [Ghost](${GHOST})`, `> - [Ghost](${GHOST})`, `-  [Ghost](${GHOST})`, `-[Ghost](${GHOST})`,
  `- [ ] [Ghost](${GHOST})`, `| [Ghost](${GHOST}) |`,
];

test('numbered, alternative and indented ghost bullets are never skipped', () => {
  for (const line of GHOST_BULLETS) {
    fails(run(insertPost(line)), ['MALFORMED_LINE'], line);

    fails(run(edit(PROSE, `${PROSE}\n${line}`)), ['BAD_PREAMBLE'], `preamble ${line}`);
  }
  fails(run(insertPost(`\t- [Ghost](${GHOST})`)), ['BAD_CHARACTER']);
});

test('malformed lines and unbound text fail', () => {
  for (const line of [
    '- Ghost', '- [Ghost]', `- [](${GHOST})`, `- [ ](${GHOST})`, `- [[Ghost]](${GHOST})`, '- [Ghost]()', `- [Ghost] (${GHOST})`,
    `- [Ghost](${GHOST}`, `- [Ghost](<${GHOST}>)`, `- [Ghost](${GHOST} "title")`, `- [Ghost](${GHOST}):no space`, `- [Ghost](${GHOST}): `,
    `- [Ghost](${GHOST}) - dash`, `- [Ghost](${GHOST}) `, `- [Ghost](${GHOST})(${GHOST})`, `[Ghost](${GHOST})`, `[ghost]: ${GHOST}`,
    'Plain unbound text.', '---', '<!-- hidden -->', '   ',
  ]) fails(run(insertPost(line)), ['MALFORMED_LINE'], JSON.stringify(line));
});

test('links hidden in descriptions, labels or the preamble fail', () => {
  const floor = `- [Label 1](${u('/floor')})`;

  for (const hidden of [
    `[ghost](${GHOST})`, '[ghost](/ghost)', '[ghost][1]', GHOST, `<${GHOST}>`, '<a href="/ghost">ghost</a>', '<!-- x -->',
    'www.evil.test', 'mailto:a@evil.test', 'lifeeducation.org/ghost',
  ]) {
    fails(run(edit(floor, `${floor}: See ${hidden} for more.`)), ['PROSE_LINK'], `description ${hidden}`);
    fails(run(edit(PROSE, `Practical skills, see ${hidden} today.`)), ['BAD_PREAMBLE'], `preamble ${hidden}`);
  }
  fails(run(edit(floor, `- [https://evil.test](${u('/floor')})`)), ['PROSE_LINK']);
  for (const line of ['- plain item', '1. plain item', '\u2022 plain item', '  indented', '---', '===', '```', '| a | b |']) {
    fails(run(edit(PROSE, `${PROSE}\n${line}`)), ['BAD_PREAMBLE'], `preamble ${line}`);
  }
});

/* ---------- bytes ---------- */

test('public and dist must be identical, valid UTF-8 bytes', () => {

  const clean = bytes(render());
  fails(run(render(), { dist: `${render()}\n` }), ['BYTES_DIFFER']);
  fails(run(Uint8Array.of(...clean, 0xff)), ['INVALID_UTF8']);
  fails(run(Uint8Array.of(...clean, 0xe2, 0x82)), ['INVALID_UTF8'], 'truncated character');
  fails(run(Uint8Array.of(...clean, 0xff), { dist: Uint8Array.of(...clean, 0xfe) }), ['BYTES_DIFFER', 'INVALID_UTF8']);
  fails(run(Uint8Array.of(0xef, 0xbb, 0xbf, ...clean)), ['BAD_CHARACTER'], 'BOM');
  fails(run(render().replaceAll('\n', '\r\n')), ['BAD_CHARACTER'], 'CRLF');
  fails(run(insertPost(`x\u2028- [Ghost](${GHOST})`)), ['BAD_CHARACTER'], 'hidden line break');
});

test('missing, empty or non-byte input fails', () => {
  const good = bytes(render());
  for (const bad of [undefined, null, '', render(), [], new Uint8Array(0), good.buffer, Object.create(Uint8Array.prototype)]) {
    fails(validateLeLlms({ expectedBySection: expected(), publicLlmsBytes: good, distLlmsBytes: bad }), ['BAD_BYTES']);
    fails(validateLeLlms({ expectedBySection: expected(), publicLlmsBytes: bad, distLlmsBytes: good }), ['BAD_BYTES']);
    fails(validateLeLlms({ expectedBySection: expected(), publicLlmsBytes: bad, distLlmsBytes: bad }), ['BAD_BYTES']);

  }
  for (const nothing of [undefined, null, {}]) fails(validateLeLlms(nothing), ['BAD_BYTES', 'EXPECTED_SHAPE']);
});

/* ---------- expected values ---------- */

test('empty domain or post sets fail even when the file agrees', () => {
  for (const section of [DOMAINS, POSTS]) {
    const empty = { ...expected(), [section]: [] };
    fails(run(render(empty), { expectedBySection: empty }), ['EXPECTED_EMPTY'], section);
  }
});

test('bad expected values are rejected before any comparison', () => {
  const cases = [
    ['EXPECTED_DUPLICATE', (e) => { e[POSTS].push(e[POSTS][0]); }],

    ['EXPECTED_DUPLICATE', (e) => { e[POSTS].push(e[DOMAINS][0]); }],
    ['EXPECTED_DUPLICATE', (e) => { e[POSTS].push(u('/sitemap.xml')); }],
    ['EXPECTED_MANIFEST', (e) => { e[OTHER].pop(); }],
    ['EXPECTED_MANIFEST', (e) => { e[OTHER].push(u('/rss.xml')); }],
    ['EXPECTED_SHAPE', (e) => { delete e[POSTS]; }],
    ['EXPECTED_SHAPE', (e) => { e.Drafts = []; }],
    ['EXPECTED_SHAPE', (e) => { e[POSTS] = new Set(e[POSTS]); }],
    ...[7, null, '/posts/x', 'https://lifeeducation.org/posts/x', u('/posts/x?y=1'), u('/posts/x#y'), u('/a/../x'), u('/a b'), u('/a(b)'), u('/%zz')]
      .map((bad) => ['EXPECTED_BAD_URL', (e) => { e[POSTS].push(bad); }]),
  ];
  cases.forEach(([code, mutate], index) => {
    const e = expected();
    mutate(e);
    const result = run(render(), { expectedBySection: e });
    fails(result, [code], `case ${index}`);

    assert.equal(result.counts[CORE].listed, 0);
  });
  for (const bad of [null, [], 'Posts', 7, Object.create(expected())]) {
    fails(run(render(), { expectedBySection: bad }), ['EXPECTED_SHAPE']);
  }
});

/* ---------- purity ---------- */

test('results repeat exactly and inputs are not changed', () => {
  const e = expected();
  for (const list of Object.values(e)) Object.freeze(list);
  Object.freeze(e);
  const input = { expectedBySection: e, publicLlmsBytes: bytes(insertPost('1. ghost')), distLlmsBytes: bytes(render()) };
  const before = structuredClone(input);
  assert.deepEqual(validateLeLlms(input), validateLeLlms(input));

  assert.deepEqual(input, before);
});

test('approved manifest evolves without a second hardcoded route roster', () => {
  const e = expected();
  e[CORE].push(u('/new-approved-framework-page'));
  passes(run(render(e), { expectedBySection: e }));
  fails(run(render(), { expectedBySection: e }), ['MISSING_URL']);
});
