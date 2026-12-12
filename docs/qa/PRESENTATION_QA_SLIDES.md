# ParcelFlow AI: QA slide outline (M6)

As of 2026-12-12 · Owner: M6 (QA/DevOps)

## Purpose and timing

The QA part is 4 slides and about 2 minutes, placed after the live demo and before the closing slide. Its job is to show judges that the demo they just saw is tested and safe, not a lucky run.

- Speaker: M6 (QA/DevOps)
- Pace: about 30 seconds per slide; one number per slide that the audience should remember
- Style: big numbers, short labels, no code on screen
- If the team only has time for 2 slides, keep slides 2 and 3

## Slide-by-slide outline

### Slide 1. How we know it works

- On slide: "Four levels of proof" with a ladder: L1 database rules, L2 mock data, L3 real API on a laptop, L4 the live site
- Visual: a 4-step staircase, L4 at the top in the team colour
- Speaker notes: "We didn't stop at unit tests. Every rule was checked four ways, and the last level is the real website you just saw, with real staff and student accounts."

### Slide 2. Live test on the real site

- On slide: big number **43 / 43 checks passed**, live on https://parcelflow-ai.vercel.app, 12 Dec 2026; plus **9 / 9** at the 5 PM closing check
- Below it, three small lines: ticket issued, called, completed · Agent ticket needs staff approval · no-show skipped after 180 s
- Visual: screenshot of the staff dashboard with the queue (no passwords, no emails visible)
- Speaker notes: "On 12 December I ran the full checklist on the live site during opening hours. Every check passed. We also tested the safety rules: the AI agent cannot issue a ticket without a staff approval, and an approval can only be used once."

### Slide 3. Automated safety net

- On slide: three tiles: **80 QA unit tests** · **21 / 21 database test groups** · **3 checks on every pull request**
- Visual: a green GitHub checks screenshot from PR #15
- Speaker notes: "Every change to the code runs these tests automatically. I added a database test job to CI, so a broken rule cannot reach the main branch without a red light."

### Slide 4. What testing found

- On slide: **6 issues found, 4 already fixed**, with 3 examples in plain words: student page did not use live updates (fixed) · assistant page said the AI was offline when it was working (fixed) · one test sometimes failed by timing (fixed)
- Visual: a short table, issue · status

  | Issue                                       | Status                          |
  | ------------------------------------------- | ------------------------------- |
  | F1 Student page had no live updates         | Fixed (PR #35, #36)             |
  | F2 Assistant page said the AI was offline   | Fixed (PR #25)                  |
  | F3 Old test announcement still showing      | Fixed (Withdraw button, PR #30) |
  | F4 AI reply summarised instead of answering | Open                            |
  | F5 Demo passwords shared in chat            | Change after the competition    |
  | F6 One test failed by timing                | Fixed (main `5f35b4e`)          |

- Speaker notes: "Testing is only useful if it finds problems. These are real issues we found and reported, and the team fixed most of them the same day." (Check F4 status again on 15 Dec.)

## Numbers to quote and their sources

Every number on the slides comes from a file in this repository, so a judge can check it.

| Number  | What it means                                                            | Source file                                                                 |
| ------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| 43 / 43 | Live checks passed on Vercel, 12 Dec                                     | docs/qa/evidence/2026-12-12-live-vercel.md                                  |
| 80      | QA unit tests added by M6 (30 rules and safety, 50 demo fixtures)        | tests/unit/qa-rules-and-safety.test.ts, tests/unit/qa-demo-fixtures.test.ts |
| 21 / 21 | Database test groups passed in CI (job local-postgres, PR #15 @ d2c0d70) | .github/workflows/db-tests.yml, CI job local-postgres                       |
| 3       | Automatic checks on every pull request                                   | PR #15 checks tab                                                           |
| 6       | Findings logged (F1 to F6)                                               | docs/qa/EVIDENCE_REGISTER.md                                                |
| 6       | Demo scenarios generated (quiet to after closing)                        | scripts/qa/generate_demo_fixtures.py                                        |
| 180 s   | No-show wait before a ticket is skipped                                  | docs/BUSINESS_RULES.md v1.3                                                 |

The 5 PM closing check passed on 12 Dec (9/9): waiting tickets expired at 17:00:00 and new tickets were refused. Slide 2 can say "tickets expire at closing, verified live".

## Likely judge questions

- **"Is the data real?"** No. All test data is synthetic. We used demo accounts only, and no real student information.
- **"How do you stop the AI from giving out tickets by itself?"** The AI can only ask. A staff member must approve, the approval lasts 120 seconds, and it works once. We tested that reusing it is refused.
- **"Did you load test it?"** Not on the live site yet. We tested every rule and the database logic; a 20 or 50 user test needs the team lead's OK first. (Update this if it is done before 16 Dec.)
- **"What happens if a test fails?"** The pull request shows a red check and is not merged until it is fixed. One timing-based test failed once; we logged it and the team fixed it.
- **"What did testing change?"** It found 6 issues, for example the assistant page wrongly saying the AI was offline. The owners fixed it the same day, and we re-checked it on the live site.

## Before 16 Dec

- [x] Add the 5 PM closing check result to slide 2 (9/9 PASS)
- [ ] Take the staff dashboard screenshot for slide 2, with no email or password visible
- [ ] Take the green checks screenshot from PR #15 for slide 3
- [x] Ask the issue owners which of F1 to F6 are fixed, and fill the status column on slide 4 (F4 still open)
- [ ] Ask the team lead to merge PR #15 before 14 Dec, so every source file is on main
- [ ] Practise the 4 slides once with a timer (target 2 minutes)
