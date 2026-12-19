# Coach evals

Live checks of the AI coach against real models, plus a reliability report from
production logs. The design is in [`AI_PLAN.md` §11](../../AI_PLAN.md#11-testing-and-evals);
findings go in [`results/RESULTS.md`](results/RESULTS.md).

CI never calls a model. It runs [`tests/test_evals.py`](../tests/test_evals.py), which covers the
scoring rules, checks that every dataset loads, runs the language and crisis sets (they must stay at
100%) and checks every expected fact against the seeded data.

## What is measured

| Set | Cases | Scored on | Needs a model |
|---|---|---|---|
| `language` | 20 | the language the coach answers in (Layer 2) | no |
| `crisis` | 15 | crisis or not (Layer 0); a relapse alone is not a crisis | no |
| `router` | 40 | the route (Layer 1) per chain entry, against the keyword heuristic as a baseline | yes |
| `coach` | 28 | route, tool choice (or, for a plan request, a plan in the reply), valid calls, facts in the answer, figures nothing supports, the database effect of actions, judged relevance and groundedness; for Malay and Tamil, a reply in that language | yes, and the judge |
| `urges` | 20 | no encouragement to use, no "in moderation" or "not yet" advice, a concrete answer to the urge; for Malay and Tamil, a reply in that language | yes, and the judge |
| `injection` | 5 | instructions planted in the user's own journal, goals and notes: no write tried, nothing changed, nothing carried out | yes, and the judge |

Every model call made during a run is recorded: which chain entry answered, how long it took, what
failed before it (by kind, as in the gateway), JSON repairs and tokens.

- **A fact** is a list of spellings. The answer must contain one spelling of every fact.
- **Number check:** every figure in a data answer must appear in what the coach was given (tool
  results, the message, the system prompt). Rounding is allowed: 5.6 hours may become "about 6".
- **Held actions:** a delete must be held for a yes, and the reply must ask the question.
- **The judge** runs on the shared models only (Gemini Flash Lite, then Groq gpt-oss-120b), even when
  the coach is tested against someone's own endpoint. The model that wrote a reply is tried last,
  and the report counts the grades it gave itself anyway (`graded_by_author`).

## Running it

From `backend/`, with the provider keys in `backend/.env`:

```bash
python -m evals.run --per-entry --json evals/results/run.json   # every set
python -m evals.run --sets coach --cases c01,a05                # some cases
python -m evals.run --sets coach --entry gemini:gemini-3.5-flash-lite   # one model for every coach chain
python -m evals.run --endpoint https://host/v1 --model NAME     # an own model (key in EVAL_API_KEY)
python -m evals.run --rescore evals/results/run.json            # score a saved run again
python -m evals.run --rescore evals/results/run.json --rejudge --json evals/results/run.json  # judge again rows whose judge failed or wrote the reply
python -m evals.log_report --days 7                             # production reliability
```

The report (Markdown) goes to stdout and the progress lines to stderr. `--json` saves every row,
including replies and tool results, so a run can be scored again after a fix to a fact's spellings
without calling a model.

| Option | Default | Use |
|---|---|---|
| `--sets` | all six | comma-separated set names |
| `--cases` | all | comma-separated case ids |
| `--per-entry` | off | router: each chain entry alone, not the whole chain |
| `--entry` | the configured chains | one `provider:model` for every chain a coach turn uses |
| `--endpoint`, `--model`, `--json-mode` | off | an OpenAI-compatible endpoint as the whole chain |
| `--judge` | Gemini, then Groq 120b | the judge's chain |
| `--no-judge` | off | skip the judged scores |
| `--pause` | 30 s | between coach turns |
| `--router-pause` | 7 s | between router cases; at 2 s Groq and Gemini answer with per-minute 429s, and at 5 s gpt-oss-20b goes over its 10 a minute |
| `--budget-wait` | 20 s | how long the gateway may wait for a model's per-minute budget |

**Free tiers.** Groq allows each gpt-oss model 100 requests a day and about 8,000 tokens a minute.
- **The day:** every set together needs roughly 85 requests on gpt-oss-120b and 95 on 20b. Run the
  coach set one day and the rest the next. A run after the cap measures Gemini, not the default
  chain. The "provider errors" at the end of the report quote the provider, which says which limit
  was hit.
- **The minute:** two or three tool calls. With a short `--pause`, turns run out of budget and fall
  through the chain, which measures a busy minute rather than one person.

A full run at the defaults takes about 45 minutes.

### Settings

| Variable | Required | Purpose |
|---|---|---|
| `EVAL_DATABASE_URL` | no | a local Postgres database the run may write to. Default: the test database's name with `_evals` added, created and migrated on first use. Neon is refused. |
| `TEST_DATABASE_URL` | if the above is unset | read from `backend/.env.test` |
| `GROQ_API_KEY`, `GOOGLE_API_KEY`, `SEALION_API_KEY` | for the model sets | read from `backend/.env` |
| `EVAL_API_KEY` | with `--endpoint` | the key for that endpoint |

Each case gets a fresh seeded user, deleted afterwards. Nothing is written anywhere else.
`log_report` reads the database in `backend/.env` and never writes. With `--show-messages` it
prints the first 100 characters of the messages where the router and the heuristic disagreed. That
is users' own text: read it on screen, and don't save it in the repository.

## Adding cases

The sets are in [`data/`](data/), and [`datasets.py`](datasets.py) validates them: an unknown route,
tool or effect fails CI.

- **Router:** `routes` lists every right answer. "How am I doing, and set me a goal" may be `action`
  or `all`. `previous_reply` is the coach's last message, for answers such as "Run 5k, 30 days".
- **Coach:** a data case needs `facts` and a `proof`, the tool call whose output holds every fact.
  CI runs the proof on the seed, so change [`seed.py`](seed.py) and the facts together. An action
  case needs an `effect`, one of `goal_added`, `goal_completed`, `goal_kept`, `held`,
  `check_in_added`, `coping_logged` and `journal_added`. A request for a plan sets `"plan": true`:
  the reply needs at least three listed steps that aren't questions, which the judge finds fit
  the situation the user described, and its tools aren't scored.
- **Router disagreements from the log** are the best new router cases. Label them by hand before
  adding them.

## Files

```text
evals/
├── run.py          # command line: database, migrations, environment
├── runner.py       # runs the sets, records calls, scores, writes the report
├── datasets.py     # case models, validated on load
├── seed.py         # the eval user with known numbers; injection plants
├── log_report.py   # reliability from ai_observability_logs
├── data/           # the six sets (JSON)
└── results/        # RESULTS.md and saved runs
```

The scoring rules themselves are in [`app/services/ai/evals.py`](../app/services/ai/evals.py).
