# Finding and applying to jobs

## Set up once

```bash
npm install
npx playwright install chromium
cp config/search.example.yml config/search.yml      # filters
cp config/profile.example.yml config/profile.yml    # name, email, phone, links
mkdir -p resumes                                    # put your existing resumes here
```

Fill in both files. Git ignores them, along with `resumes/` and `data/`, so they stay on your computer.

To keep your files outside the repository, set `JOBCLAW_HOME` to another folder that has `config/` and `resumes/` in it. If your network needs a proxy, also set `NODE_USE_ENV_PROXY=1`.

## Each time

| Step | Command | Uses AI |
|------|---------|---------|
| Find jobs and apply your filters | `npm run scrape` | No |
| Score how well each job fits | ask Claude to "screen my jobs" | Yes, briefly |
| Write a cover letter for strong matches | ask Claude | Yes |
| Practice run that sends nothing | `npm run apply` | No |
| Send the applications | `npm run apply -- --submit` | No |
| Remove jobs that have closed | `npm run check` | No |
| See what needs you | `npm run jobs` | No |

`data/manual-list.md` holds the jobs to apply to yourself, with a link and the reason. `data/dropped.md` shows what your filters removed.

Every search also removes saved jobs that a company has taken down, and each job is checked again right before its form is opened. Closed jobs are dropped. If it cannot tell, the job goes on your manual list.

## When a job goes on the manual list

- The site shows a CAPTCHA, needs an account or emails a code. The tool does not try to get around these.
- A required question has no answer in `config/search.yml`. The tool never guesses.
- The posting asks for a video, an email or special instructions, or asks applicants not to use AI.
- The listing came from a job board that links to a company's own site.
- The application was sent but the site did not confirm it. Check your email before applying again.

Only forms on Greenhouse, Ashby and Lever can be filled in automatically. Lever often shows a CAPTCHA, so expect many of those on the manual list.

## Limits worth knowing

- The word filters look for exact words, so one passing mention of a "never apply" word drops the job.
- Pay is read from the posting's text when the site has no pay field, and unusual wording can be missed. Those jobs count as "not listed".
- The fit score says how well your resume matches the posting. It cannot predict a reply.
- The first full search checks a few thousand company boards. Later runs check only the ones that answered.

## Colleges and universities

Each search also reads the schools in `jobs/schools.json`: Georgia's public universities on their shared site, plus schools that post remote jobs. Every match goes to the manual list, because their forms need an account. School jobs under your minimum pay are listed apart, since many schools offer a pension. Check that on the school's own benefits page.

- To add a school, add its name and address to `jobs/schools.json`. For other kinds of work, change `georgiaSearchWords` there.
- To leave the schools out, run `npm run scrape -- --no-schools`.
- Schools on Workday often refuse automated reading. The search says so, and you can search those sites by hand.

## Tests

`npm run test:jobs` uses made-up jobs and local copies of the forms. It never contacts a real site. Set `JOBCLAW_CHROMIUM` to a browser path if Playwright's own browser is not installed.
