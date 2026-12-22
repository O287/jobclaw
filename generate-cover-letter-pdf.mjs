#!/usr/bin/env node

/**
 * generate-cover-letter-pdf.mjs — cover letter text → PDF + plain text
 *
 * Usage:
 *   npm run cover-letter -- <letter.md> --company="Acme" --role="Support Lead"
 *     [--to="Hiring manager name"] [--format=letter|a4]
 *     [--profile=config/profile.yml] [--out=output/cover-letters]
 *
 * <letter.md> holds only the body paragraphs. The name, contact details, date,
 * greeting and sign-off are added here, from config/profile.yml.
 *
 * Every PDF is read back before it is saved. If the extracted words differ from
 * the letter, or it runs past one page, nothing is written and this fails.
 * Resumes are never opened or changed by this script.
 */

import { mkdir, readFile, writeFile } from 'fs/promises';
import { dirname, join, resolve } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { parseArgs } from 'util';
import { chromium } from 'playwright';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parse as parseYaml } from 'yaml';

const ROOT = dirname(fileURLToPath(import.meta.url));

/** Swap characters that some systems garble for plain equivalents. Accents stay. */
export function plainText(text) {
  return text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')
    .replace(/[\u00A0\u2000-\u200A\u202F]/g, ' ')
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s*\u2014\s*/g, ' - ')
    .replace(/[\u2010-\u2013\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\uFB00-\uFB06]/g, (c) => c.normalize('NFKC'));
}

/** Split the body into paragraphs and bullet lists, dropping markdown marks. */
function parseBody(body) {
  const text = plainText(body)
    .replace(/\[([^\]]+)\]\((?:https?:\/\/)?([^)\s]+)\)/g, '$1 ($2)')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .trim();

  if (!text) throw new Error('The letter is empty.');
  const placeholder = text.match(/\[[^\]\n]+\]|\{\{[^}\n]*\}\}/);
  if (placeholder) throw new Error(`The letter still has a placeholder: ${placeholder[0]}`);

  return text.split(/\n\s*\n/).map((block) => {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
    if (/^(dear\b.*,|(sincerely|(best|kind|warm) regards|regards),?)$/i.test(lines[0])) {
      throw new Error(`Leave out "${lines[0]}". The greeting and sign-off are added automatically.`);
    }
    if (lines.every((line) => /^[-*•]\s+/.test(line))) {
      return { items: lines.map((line) => line.replace(/^[-*•]\s+/, '')) };
    }
    return { text: lines.join(' ') };
  });
}

function toHtml(text) {
  const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // A line break inside "full-time" or a web address is read back as two words.
  return text
    .split(' ')
    .map((word) => (/\S[-/?]\S/.test(word) ? `<span class="nowrap">${escape(word)}</span>` : escape(word)))
    .join(' ');
}

async function loadCandidate(profilePath) {
  let source;
  try {
    source = await readFile(profilePath, 'utf-8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    throw new Error(`${profilePath} not found. Copy config/profile.example.yml there and fill it in.`);
  }
  const candidate = parseYaml(source)?.candidate ?? {};
  if (!candidate.full_name || !candidate.email) {
    throw new Error(`${profilePath} needs candidate.full_name and candidate.email.`);
  }
  if (candidate.email === 'jane@example.com') {
    throw new Error(`${profilePath} still has the example details. Fill in your own first.`);
  }
  return candidate;
}

async function readPdf(buffer) {
  const task = getDocument({ data: new Uint8Array(buffer), verbosity: 0 });
  try {
    const pdf = await task.promise;
    let text = '';
    for (let n = 1; n <= pdf.numPages; n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent();
      text += items.map((item) => item.str + (item.hasEOL ? '\n' : '')).join('') + '\n';
    }
    return { text, pages: pdf.numPages };
  } finally {
    await task.destroy();
  }
}

/** Throw unless the PDF holds exactly the letter's words, in order, on one page. */
async function checkPdf(buffer, expected) {
  const { text, pages } = await readPdf(buffer);
  const words = (s) => s.replace(/•/g, ' ').split(/\s+/).filter(Boolean);
  const want = words(expected);
  const got = words(text);
  const length = Math.max(want.length, got.length);
  for (let i = 0; i < length; i++) {
    if (want[i] !== got[i]) {
      throw new Error(
        `The PDF does not read back correctly at word ${i + 1}: expected "${want[i] ?? '(end)'}", got "${got[i] ?? '(end)'}".`
      );
    }
  }
  if (pages !== 1) throw new Error(`The letter is ${pages} pages long. Shorten it to fit on one.`);
}

function fileSlug(text) {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

export async function buildCoverLetter({
  body,
  company,
  role,
  to,
  format = 'letter',
  profilePath = join(ROOT, 'config/profile.yml'),
  outDir = join(ROOT, 'output/cover-letters'),
}) {
  if (!body || !company || !role) throw new Error('A letter body, company and role are all required.');
  if (!['letter', 'a4'].includes(format)) throw new Error(`Unknown format "${format}". Use letter or a4.`);

  const blocks = parseBody(body);
  const candidate = await loadCandidate(profilePath);
  const clean = (value) => plainText(String(value)).replace(/\s+/g, ' ').trim();

  const name = clean(candidate.full_name);
  const contact = [
    candidate.email,
    candidate.phone,
    candidate.location,
    candidate.linkedin,
    candidate.portfolio_url,
    candidate.github,
  ]
    .filter(Boolean)
    .map((value) => clean(value).replace(/^https?:\/\//, '').replace(/\/$/, ''))
    .join(' | ');
  const date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const subject = `Re: ${clean(role)} at ${clean(company)}`;
  const greeting = `Dear ${to ? clean(to) : `${clean(company)} Hiring Team`},`;

  const bodyText = blocks.map((b) => (b.items ? b.items.map((item) => `- ${item}`).join('\n') : b.text));
  const compose = (paragraphs) =>
    [`${name}\n${contact}`, date, subject, greeting, ...paragraphs, `Sincerely,\n${name}`].join('\n\n') + '\n';
  const text = compose(bodyText);
  // Bullet marks are drawn by the list style, so they are not part of the check.
  const expected = compose(blocks.map((b) => (b.items ? b.items.join('\n') : b.text)));

  const values = {
    TITLE: toHtml(`${name} - Cover Letter - ${clean(role)}`).replace(/<[^>]+>/g, ''),
    NAME: toHtml(name),
    CONTACT: toHtml(contact),
    DATE: date,
    SUBJECT: toHtml(subject),
    GREETING: toHtml(greeting),
    BODY: blocks
      .map((b) =>
        b.items ? `<ul>${b.items.map((item) => `<li>${toHtml(item)}</li>`).join('')}</ul>` : `<p>${toHtml(b.text)}</p>`
      )
      .join('\n  '),
  };
  const template = await readFile(join(ROOT, 'templates/cover-letter-template.html'), 'utf-8');
  const html = template.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key]);

  const browser = await chromium.launch({ executablePath: process.env.JOBCLAW_CHROMIUM });
  let pdf;
  try {
    const page = await browser.newPage();
    await page.setContent(html);
    pdf = await page.pdf({
      format,
      tagged: true,
      margin: { top: '0.9in', right: '1in', bottom: '0.9in', left: '1in' },
    });
  } finally {
    await browser.close();
  }

  await checkPdf(pdf, expected);

  await mkdir(outDir, { recursive: true });
  const base = join(outDir, [name, 'Cover-Letter', company, role].map(fileSlug).join('-'));
  const pdfPath = `${base}.pdf`;
  const txtPath = `${base}.txt`;
  await writeFile(pdfPath, pdf);
  await writeFile(txtPath, text, 'utf-8');
  return { pdfPath, txtPath, text };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      company: { type: 'string' },
      role: { type: 'string' },
      to: { type: 'string' },
      format: { type: 'string' },
      profile: { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (positionals.length !== 1 || !values.company || !values.role) {
    throw new Error('Usage: npm run cover-letter -- <letter.md> --company="Acme" --role="Support Lead" [--to="Name"] [--format=letter|a4]');
  }

  const body = await readFile(resolve(positionals[0]), 'utf-8');
  const { pdfPath, txtPath } = await buildCoverLetter({
    body,
    company: values.company,
    role: values.role,
    to: values.to,
    format: values.format?.toLowerCase(),
    profilePath: values.profile && resolve(values.profile),
    outDir: values.out && resolve(values.out),
  });
  console.log(`✅ PDF, for upload fields:    ${pdfPath}`);
  console.log(`✅ Text, for paste-in boxes:  ${txtPath}`);
  console.log('✅ Read back from the PDF: every word matches, 1 page');
  console.log(`   Body length: ${body.trim().split(/\s+/).length} words`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`❌ ${err.message}`);
    process.exit(1);
  });
}
