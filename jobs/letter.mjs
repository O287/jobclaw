#!/usr/bin/env node
/**
 * Makes the cover letter for one job and remembers which file belongs to it.
 *
 *   npm run letter -- <job id> --body letter.txt
 */
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import { CODE, fromRoot } from './lib/config.mjs';
import { findJob, loadJobs, saveJobs } from './lib/store.mjs';

try {
  const [id] = process.argv.slice(2);
  const at = process.argv.indexOf('--body');
  if (!id || at < 0 || !process.argv[at + 1]) throw new Error('Use: npm run letter -- <job id> --body letter.txt');
  const maker = join(CODE, 'generate-cover-letter-pdf.mjs');
  if (!existsSync(maker)) throw new Error('generate-cover-letter-pdf.mjs is missing, so letters cannot be made yet.');
  const { buildCoverLetter } = await import(pathToFileURL(maker));
  const body = readFileSync(process.argv[at + 1], 'utf8');
  const { company, role } = findJob(loadJobs(), id);
  const { pdfPath, txtPath } = await buildCoverLetter({
    body, company, role, profilePath: fromRoot('config/profile.yml'), outDir: fromRoot('output/cover-letters'),
  });
  // Load again, because making the PDF takes a while and another command may have saved.
  const jobs = loadJobs();
  Object.assign(findJob(jobs, id), { letterPdf: pdfPath, letterTxt: txtPath });
  saveJobs(jobs);
  console.log(`Cover letter for ${role} at ${company}: ${pdfPath}`);
} catch (e) { console.error(e.message); process.exit(1); }
