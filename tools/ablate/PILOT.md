# The pilot: the principles checklist, two tasks

Two merged pull requests, each run twice by a fresh agent (the checklist in its prompt, and without), the same issue text, no tests shown. Lint and types were read from CI on each run's own branch; the tests are the pull request's own, run over what the agent left. The type errors CI named in `RunSteps.test.ts` are in the pull request's own test file laid over both runs, and the same in both, so they are not counted.

| Task | Rule | Run | Checks first try | Format | Lint | Types | Diff (lines) | Test lines | Own tests |
| --- | --- | --- | --- | --- | --- | --- | ---: | ---: | --- |
| arrow-drag | principles | with | yes | yes | yes | yes | 66 | 70 | pass |
| arrow-drag | principles | without | no | no | yes | no | 77 | 51 | pass |
| run-step-waits | principles | with | yes | yes | yes | yes | 19 | 11 | pass |
| run-step-waits | principles | without | yes | yes | yes | yes | 11 | 12 | pass |

Rule `principles`: **keep**: runs with it passed more checks or tests, and were not much larger.

What this shows, and does not: the one difference is one run, `arrow-drag` without the checklist, which left a file the formatter would change and a type error (a spread of a value typed `never`). On `run-step-waits` the two runs were equal, and the run with the checklist was the larger (19 lines against 11). With two tasks and one run apart this is a first look at the method, not a result: the call is "keep, for now", to be tested again on ten. The "Not run:" report has not been run yet.
