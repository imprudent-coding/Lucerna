# Agent log

One row per task. Tiers are defined in `.claude/agents/`. "Attempts" counts implementation attempts, including fixes after review.

Token counts cover the first run only: fixes and second reviews reuse the same agent, which does not
report them separately.

| Issue | Type | Tier | Model | Effort | Attempts | Outcome | Tokens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| #1 | Monorepo and CI | B | Opus 5.6 | low | 1 | Merged in #14 after review | 77,790 (review: 60,354) |
| #2 | Scene schemas and `vtt-scene` | A | Opus 5.6 | medium | 1 | Merged in #16 after review | 100,553 (review, with #15: 88,994) |
| #3 | Map generator and geometry | A | Opus 5.6 | medium | 2 | Merged in #17; the first review found a light leak at corners | 101,114 (review: 89,611) |
| #4 | Entity schemas | A | Opus 5.6 | medium | 2 | Merged in #18; the first review found gaps in the list of private data | 126,752 (review: 103,186) |
| #6 | Light and vision engine | A | Opus 5.6 | medium | 2 | Merged in #19; the first review found wall ends sometimes visible | 136,832 (review: 110,858) |
| #9 | Interface shell and translations | B | Opus 5.6 | low | 1 | Merged in #21 after review | 121,676 (review: 84,034) |
| #5 | Messages, permissions, players' view | A | Opus 5.6 | medium | 4 | Merged in #20; three reviews each found narrow leaks, one caused by a wrong requirement | 133,843 (review: 128,979) |
| #10 | Demo page and measurement | B | Opus 5.6 | low | 1 | Merged in #23 after review | 218,608 (review: 116,693) |
| #7 | Server | A | Opus 5.6 | medium | 2 | Merged in #24; the first review found a migration race and a release candidate dependency | 138,782 (review: 96,447) |
| #8 | Docker image and CI check | B | Opus 5.6 | low | 1 | Merged in #25 after review; the test script was tightened on the reviewer's advice | 92,651 (review: 92,659) |
| #11 | Documentation | C | Sonnet 5.6 | medium | 1 | Merged in #26, checked by the orchestrator, with two small text edits | 198,987 |
| #12 | Final check from a clean clone | A | Opus 5.6 | medium | 1 | Every criterion met; smoothness with a graphics card not measured | 173,608 |
