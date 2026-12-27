/*
 * Integrity check for the Life Education llms.txt index. Pure: no I/O, no network.
 *
 * validateLeLlms({ expectedBySection, publicLlmsBytes, distLlmsBytes })
 *   -> { ok, diagnostics: [{ code, message, section, line, url }], counts }
 *
 * expectedBySection is keyed by section title without the "## ". Its URLs must be
 * extracted from the sources, never from the generated file being checked.
 */
import { Buffer } from 'node:buffer';
import { isUint8Array } from 'node:util/types';

export const ORIGIN = 'https://www.lifeeducation.org';

const CORE = 'Core framework';
const DOMAINS = 'The 10 Domains';

const POSTS = 'Posts';
const OTHER = 'Other';
export const SECTIONS = Object.freeze([CORE, DOMAINS, POSTS, OTHER]);

/* Core framework URLs come from the approved source manifest. Other is an explicit fixed contract. */
const PINNED = Object.freeze({
  [OTHER]: ['/ask', '/contact', '/sitemap.xml'].map((path) => ORIGIN + path),
});

/* Parser states that are not section titles. */
const PREAMBLE = 'preamble';
const UNBOUND = 'unbound';

/* "- [label](URL)" or "- [label](URL): description". Brackets in labels must be escaped. */
const ENTRY = /^- \[((?:[^[\]\\]|\\.)+)\]\(([^()<>\s]+)\)(?:: (\S.*))?$/;

/* Markdown links, reference links, definitions, HTML tags and bare URLs. */
const LINK_LIKE = /\](?:\(|\[|:)|<[a-z!/?]|:\/\/|\bwww\.|\bmailto:|lifeeducation\.org\//i;
const LIST_LIKE = /^(?:[-*+\u2022\u2023\u25e6\u25aa\u00b7\u2013\u2014]|\d{1,9}[.)])(?:\s|$)/;
const BLOCK_MARKUP = /^(?:(?:[-=_*] ?)+$|```|~~~|\|)/;
/* Control characters (tab and CR included), Unicode line breaks and the BOM. LF is allowed. */
const FORBIDDEN_CHARACTER = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029\ufeff]/;

/* ---------- expected values ---------- */

function urlProblem(value) {
  if (typeof value !== 'string') return 'not a string';
  if (!value.startsWith(`${ORIGIN}/`)) return `not under ${ORIGIN}/`;
  if (/[?#()<>[\]\s\\]/.test(value)) return 'has a query, a fragment or a character that cannot appear in an entry';
  if (/%(?![0-9A-Fa-f]{2})/.test(value)) return 'has a malformed percent escape';
  if (!URL.canParse(value) || new URL(value).href !== value) return 'is not in exact serialized form';
  return null;

}

/* Returns URL -> section title, or null after reporting at least one problem. */
function readExpected(expected, report) {
  if (expected === null || typeof expected !== 'object' || Array.isArray(expected)) {
    report('EXPECTED_SHAPE', { message: 'expectedBySection must be an object keyed by section title' });
    return null;
  }
  let ok = true;
  const fail = (code, at) => { ok = false; report(code, at); };

  for (const key of Object.keys(expected)) {
    if (!SECTIONS.includes(key)) fail('EXPECTED_SHAPE', { message: `unknown section key ${JSON.stringify(key)}` });
  }
  const sectionByUrl = new Map();
  for (const section of SECTIONS) {

    const values = Object.hasOwn(expected, section) ? expected[section] : undefined;
    if (!Array.isArray(values)) {
      fail('EXPECTED_SHAPE', { section, message: 'expected an array of URLs for this section' });
      continue;
    }
    if (values.length === 0) fail('EXPECTED_EMPTY', { section, message: 'no expected URLs, so nothing would be checked' });
    for (const url of values) {
      const problem = urlProblem(url);
      if (problem !== null) {
        fail('EXPECTED_BAD_URL', { section, url: typeof url === 'string' ? url : null, message: `expected URL ${problem}` });
      } else if (sectionByUrl.has(url)) {
        fail('EXPECTED_DUPLICATE', { section, url, message: `already expected in ${sectionByUrl.get(url)}` });
      } else {
        sectionByUrl.set(url, section);
      }
    }

    const pinned = PINNED[section];
    if (pinned && (values.length !== pinned.length || !pinned.every((url) => values.includes(url)))) {
      fail('EXPECTED_MANIFEST', { section, message: `must be exactly ${pinned.join(', ')}` });
    }
  }
  return ok ? sectionByUrl : null;
}

/* ---------- bytes ---------- */

/* Returns the decoded public file, or null after reporting at least one problem. */
function readText(publicBytes, distBytes, report) {
  let ok = true;
  for (const [name, value] of [['publicLlmsBytes', publicBytes], ['distLlmsBytes', distBytes]]) {
    if (!isUint8Array(value) || value.length === 0) {
      report('BAD_BYTES', { message: `${name} must be a non-empty Uint8Array` });

      ok = false;
    }
  }
  if (!ok) return null;

  // Compared as bytes: different invalid bytes can decode to the same string.
  if (Buffer.compare(publicBytes, distBytes) !== 0) {
    report('BYTES_DIFFER', { message: `public (${publicBytes.length} bytes) and dist (${distBytes.length} bytes) differ` });
  }
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(publicBytes);
  } catch {
    report('INVALID_UTF8', { message: 'public llms.txt is not valid UTF-8' });
    return null;
  }

  const bad = FORBIDDEN_CHARACTER.exec(text);
  if (bad !== null) {
    const codePoint = bad[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
    report('BAD_CHARACTER', { line: text.slice(0, bad.index).split('\n').length, message: `forbidden character U+${codePoint}` });
    return null;
  }
  return text;
}

/* ---------- structure ---------- */

function proseProblem(text) {
  if (LINK_LIKE.test(text)) return 'contains a link or URL';
  if (/^\s/.test(text)) return 'is indented';
  if (LIST_LIKE.test(text)) return 'looks like a list item';
  if (BLOCK_MARKUP.test(text)) return 'is block markup, not prose';

  return null;
}

/* Accounts for every non-blank line. Returns the well-formed entries under known sections. */
function parse(text, report) {
  const lines = text.split('\n');
  const entries = [];
  const seen = new Set();
  let section = PREAMBLE;
  let hasPreamble = false;

  const hasTitle = /^# \S/.test(lines[0]);
  if (!hasTitle || LINK_LIKE.test(lines[0])) {
    report('BAD_TITLE', { line: 1, message: 'line 1 must be a plain "# " heading' });
  }


  for (let index = hasTitle ? 1 : 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const line = index + 1;
    if (raw === '') continue;

    if (raw.startsWith('#')) {
      const title = raw.startsWith('## ') ? raw.slice(3) : null;
      if (!SECTIONS.includes(title)) {
        report('UNKNOWN_HEADING', { line, message: `unexpected heading ${JSON.stringify(raw)}` });
        section = UNBOUND;
        continue;
      }
      if (seen.has(title)) report('DUPLICATE_SECTION', { section: title, line, message: 'section appears more than once' });
      seen.add(title);
      section = title;
      continue;

    }

    if (section === PREAMBLE) {
      const prose = raw.replace(/^(?:> ?)+/, ''); // a plain blockquote is still prose
      const problem = proseProblem(prose);
      if (problem !== null) report('BAD_PREAMBLE', { line, message: `preamble line ${problem}` });
      if (prose !== '') hasPreamble = true;
      continue;
    }
    if (section === UNBOUND) {
      report('UNBOUND_LINE', { line, message: 'line is not under a known section' });
      continue;
    }

    const match = ENTRY.exec(raw);
    if (match === null || match[1].trim() === '') {

      report('MALFORMED_LINE', { section, line, message: 'expected "- [label](URL)" or "- [label](URL): description"' });
      continue;
    }
    const [, label, url, description = ''] = match;
    if (LINK_LIKE.test(label) || LINK_LIKE.test(description)) {
      report('PROSE_LINK', { section, line, url, message: 'label or description contains another link or URL' });
    }
    entries.push({ section, line, url });
  }

  if (!hasPreamble) report('MISSING_PREAMBLE', { message: 'no prose between the title and the first section' });
  for (const title of SECTIONS) {
    if (!seen.has(title)) report('MISSING_SECTION', { section: title, message: 'section heading not found' });
  }
  return entries;
}


/* ---------- identity ---------- */

/* Raw string equality throughout. Nothing is normalized into a match. */
function compareEntries(entries, sectionByUrl, report) {
  const listed = new Set();
  const correct = new Set();
  for (const { section, line, url } of entries) {
    const at = { section, line, url };
    const home = sectionByUrl.get(url);
    if (home === section) correct.add(url);
    else if (home !== undefined) report('WRONG_SECTION', { ...at, message: `belongs in ${home}` });
    else if (!url.startsWith(`${ORIGIN}/`)) report('WRONG_ORIGIN', { ...at, message: `must start with ${ORIGIN}/` });
    else report('UNEXPECTED_URL', { ...at, message: 'not an exact expected URL (draft, removed page or URL variant)' });

    if (listed.has(url)) report('DUPLICATE_URL', { ...at, message: 'URL is listed more than once' });

    listed.add(url);
  }
  for (const [url, section] of sectionByUrl) {
    if (!correct.has(url)) report('MISSING_URL', { section, url, message: 'expected URL is not listed in this section' });
  }
}

/* ---------- entry point ---------- */

export function validateLeLlms(input) {
  const { expectedBySection, publicLlmsBytes, distLlmsBytes } = input ?? {};
  const diagnostics = [];
  const counts = Object.fromEntries(SECTIONS.map((title) => [title, { expected: 0, listed: 0 }]));
  const report = (code, { message, section = null, line = null, url = null }) => {
    diagnostics.push({ code, message, section, line, url });
  };


  const sectionByUrl = readExpected(expectedBySection, report);
  const text = readText(publicLlmsBytes, distLlmsBytes, report);
  if (sectionByUrl !== null) {
    for (const section of sectionByUrl.values()) counts[section].expected += 1;
  }
  if (sectionByUrl !== null && text !== null) {
    const entries = parse(text, report);
    for (const { section } of entries) counts[section].listed += 1;
    compareEntries(entries, sectionByUrl, report);
  }
  return { ok: diagnostics.length === 0, diagnostics, counts };
}