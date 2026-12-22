# Mode: cover-letter — Custom cover letter for one job

Writes a cover letter for a specific job and saves it as a PDF (upload fields) and plain text (paste-in boxes).

## Inputs

1. **The job posting.** Read it in full first. No posting, no letter.
2. **The resume being sent with this application.** The user keeps finished resumes in `resumes/`. Use the one they chose; if none was chosen, pick the closest fit and say which one. **Read only: never edit, rename, reformat or regenerate a resume.**
3. **`config/candidate-facts.md`, if it exists.** The user's verified facts, claims never to make, and which resume and achievements suit which kind of job. It is private and ignored by git. Where it differs from this file, follow it.
4. `config/profile.yml` for name and contact details (the script reads it).

## Writing the body

- 250 to 350 words, on one page.
- Structure:
  1. The exact job title and company, and one sentence on why the user fits.
  2. Two short paragraphs matching 3 or 4 of the posting's top requirements to specific achievements, with the real numbers.
  3. For jobs that need a security clearance, one line on the clearance and any required certification the user holds.
  4. Location or remote availability, and an invitation to talk.
- **Every fact must come from the chosen resume, `config/candidate-facts.md`** or something the user said. Never invent experience, numbers, tools or enthusiasm for things the user never mentioned. If the posting asks for something those sources lack, leave it out and tell the user. Keep the user's job titles exactly as they are; never upgrade one to match the posting.
- Use the posting's own wording for the requirements the user meets. Spell out an abbreviation once, for example "Customer Relationship Management (CRM)". Do not list keywords or repeat them unnaturally, and never hide text.
- Give at least one concrete result from the resume.
- Say one specific thing about this company that comes from the posting.
- Plain, direct sentences in the user's voice. No stock phrases such as "I am writing to express my interest", "I am thrilled" or "proven track record".
- Do not mention salary unless the posting requires it.
- Leave out the greeting, sign-off, date and contact details. The script adds them. No headings, tables, images or emoji.

## Saving

1. Write the body to `output/cover-letters/drafts/{company}-{role}.md`. `output/` is ignored by git. Letters and resumes must never be committed.
2. Run:
   ```
   npm run cover-letter -- output/cover-letters/drafts/{file}.md --company="{Company}" --role="{Exact job title}"
   ```
   Add `--to="{Name}"` only when the posting names the hiring manager, and `--format=a4` for jobs outside the US and Canada.
   For a job found by the search (it has a file at `output/jobs/{job id}.json`, which also names the chosen resume), run `npm run letter -- {job id} --body {file}` instead, so the letter is attached to that job.
3. The script reads the PDF back and fails if any word comes out wrong or it runs past one page. Fix the letter and run it again. Never upload a letter that failed.
4. Show the user the letter, the resume it was based on, and any requirement you left out. The user reviews it before anything is submitted.
