# Mode: cover-letter — Custom cover letter for one job

Writes a cover letter for a specific job and saves it as a PDF (upload fields) and plain text (paste-in boxes).

## Inputs

1. **The job posting.** Read it in full first. No posting, no letter.
2. **The resume being sent with this application.** The user keeps finished resumes in `resumes/`. Use the one they chose; if none was chosen, pick the closest fit and say which one. **Read only: never edit, rename, reformat or regenerate a resume.**
3. `config/profile.yml` for name and contact details (the script reads it).

## Writing the body

- 3 or 4 short paragraphs, 200 to 300 words. One page is a hard limit.
- **Every fact must come from the chosen resume** or from something the user said. Never invent experience, numbers, tools or enthusiasm for things the user never mentioned. If the posting asks for something the resume lacks, leave it out and tell the user.
- Name the exact job title and company in the first paragraph.
- Pick the 3 to 5 requirements the resume supports best and use the posting's own wording for them. Spell out an abbreviation once, for example "Customer Relationship Management (CRM)". Do not list keywords or repeat them unnaturally, and never hide text.
- Give at least one concrete result from the resume.
- Say one specific thing about this company that comes from the posting.
- Plain, direct sentences in the user's voice. No stock phrases such as "I am thrilled" or "proven track record".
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
