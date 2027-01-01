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
