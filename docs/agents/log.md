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
| #28 | Specification and working rules | C | Sonnet 5.6 | medium | 1 | Merged in #45, checked by the orchestrator | 97,555 |
| #44 | Docker image published on version tags | B | Opus 5.6 | low | 2 | Merged in #46; the first review found that an older release could move the shared tags backwards | 92,797 (review: 78,732) |
| #30 | Map view | B | Opus 5.6 | low | 2 | Merged in #47; the first review found a lost correction while a move was pending | 197,548 (review: 99,479) |
| #29 | Storage | A | Opus 5.6 | medium | 2 | Merged in #48; the first review found two names that could both register, and deletions blocked by a damaged scene | 164,381 (review: 99,518) |
| #31 | Shared table logic | A | Opus 5.6 | medium | 1 | Merged in #49 after review | 240,409 (review: 161,047) |
| #43 | Public preview, first version | B | Opus 5.6 | low | 1 | Merged in #50 after review, and online | 152,058 (review: 78,426) |
| #32 | First start, login and roles | A | Opus 5.6 | medium | 1 | Merged in #51 after review | 234,091 (review: 119,762) |
| #33 | Application shell | B | Opus 5.6 | low | 2 | Merged in #52; the first review found shortcut keys going to the wrong part of the page | 305,437 (review: 138,366) |
| #34 | Images | A | Opus 5.6 | medium | 3 | Merged in #53; two reviews found small files that took a minute or too much memory to convert | 294,487 (review: 154,741) |
| #36 | Synchronization | A | Opus 5.6 | medium | 1 | Merged in #54 after review | 315,504 (review: 170,409) |
| #37 | Players' link | A | Opus 5.6 | medium | 1 | Merged in #56 after review | 298,916 (review: 174,312) |
| #35 | Accounts and campaigns pages | B | Opus 5.6 | low | 2 | Merged in #57; the first review found late answers closing another dialog, and tabs keeping an old identity | 292,531 (review: 188,179) |
| #58 | Map tools | B | Opus 5.6 | low | 1 | Merged in #59 after review | 218,736 (review: 143,120) |
| #38 | Scale and grid | B | Opus 5.6 | low | 2 | Merged in #60; the first review found a saved grid that was lost, and wrong suggestions | 356,503 (review: 206,423) |
| #41 | Players' screen | A | Opus 5.6 | medium | 1 | Merged in #61 after review | 248,636 (review: 167,116) |
| #39 | Creatures and tokens | B | Opus 5.6 | low | 2 | Merged in #62; the first review found that "put back" could double a token | 321,908 (review: 167,587) |
| #55 | Harden accounts and busy databases | A | Opus 5.6 | medium | 1 | Merged in #63 after review | 229,691 (review: 120,860) |
| #40 | GM screen | B | Opus 5.6 | low | 2 | Merged in #65; the first review found arrow keys moving tokens under another tool | 321,155 (review: 157,135) |
| #42 | Full browser test | A | Opus 5.6 | medium | 2 | Merged in #67; the first review found leaks and wrong drawings that it did not notice | 225,126 (review: 118,060) |
| #66 | Real screens in the public preview | B | Opus 5.6 | low | 1 | Merged in #68 after review | 240,639 (review: 97,128) |
| Phase 2 | Check from a clean clone | A | Opus 5.6 | medium | 1 | Criterion met, no blocking defect | 160,607 |
