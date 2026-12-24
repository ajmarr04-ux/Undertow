# Goal prompts

Set the main chat to Opus and auto mode. Paste one block at a time. Start the next module only after you have done the `needs-me` session at the end of the last one.

If a goal stops at 60 turns, paste the same block again. It continues from `docs/progress.md`.


## Module 1: Testable core

```text
/goal Every session in docs/modules/module-1.md before the first one tagged needs-me is done, in order. For each session: start a new subagent of the type named in "Builder" and give it only that session. When it reports, review its diff against the spec sections it names, then run `npm run check` yourself and show the output. Send any problems back to the same subagent, at most 3 rounds. When every "Done when" item holds, commit, tick the items, update docs/progress.md, and print one line in this form: SESSION 1.x DONE | tests: N passed | done-when: N/N | commit: hash. The goal is met when that line has been printed for every session before needs-me, and you have then told me what to open and what to look for. Do not push. Do not weaken a test or change docs/spec.md to finish a session. Stop if a session still fails after 3 rounds, if you need a decision from me, or after 60 turns.
```

## Module 2: Wide coast and camera

```text
/goal Every session in docs/modules/module-2.md before the first one tagged needs-me is done, in order. For each session: start a new subagent of the type named in "Builder" and give it only that session. When it reports, review its diff against the spec sections it names, then run `npm run check` yourself and show the output. Send any problems back to the same subagent, at most 3 rounds. When every "Done when" item holds, commit, tick the items, update docs/progress.md, and print one line in this form: SESSION 2.x DONE | tests: N passed | done-when: N/N | commit: hash. The goal is met when that line has been printed for every session before needs-me, and you have then told me what to open and what to look for. Do not push. Do not weaken a test or change docs/spec.md to finish a session. Stop if a session still fails after 3 rounds, if you need a decision from me, or after 60 turns.
```

## Module 3: The loop

```text
/goal Every session in docs/modules/module-3.md before the first one tagged needs-me is done, in order. For each session: start a new subagent of the type named in "Builder" and give it only that session. When it reports, review its diff against the spec sections it names, then run `npm run check` yourself and show the output. Send any problems back to the same subagent, at most 3 rounds. When every "Done when" item holds, commit, tick the items, update docs/progress.md, and print one line in this form: SESSION 3.x DONE | tests: N passed | done-when: N/N | commit: hash. The goal is met when that line has been printed for every session before needs-me, and you have then told me what to open and what to look for. Do not push. Do not weaken a test or change docs/spec.md to finish a session. Stop if a session still fails after 3 rounds, if you need a decision from me, or after 60 turns.
```

## Module 4: The first sea

```text
/goal Every session in docs/modules/module-4.md before the first one tagged needs-me is done, in order. For each session: start a new subagent of the type named in "Builder" and give it only that session. When it reports, review its diff against the spec sections it names, then run `npm run check` yourself and show the output. Send any problems back to the same subagent, at most 3 rounds. When every "Done when" item holds, commit, tick the items, update docs/progress.md, and print one line in this form: SESSION 4.x DONE | tests: N passed | done-when: N/N | commit: hash. The goal is met when that line has been printed for every session before needs-me, and you have then told me what to open and what to look for. Do not push. Do not weaken a test or change docs/spec.md to finish a session. Stop if a session still fails after 3 rounds, if you need a decision from me, or after 60 turns.
```

## Module 5: The Harbour Sea

```text
/goal Every session in docs/modules/module-5.md before the first one tagged needs-me is done, in order. For each session: start a new subagent of the type named in "Builder" and give it only that session. When it reports, review its diff against the spec sections it names, then run `npm run check` yourself and show the output. Send any problems back to the same subagent, at most 3 rounds. When every "Done when" item holds, commit, tick the items, update docs/progress.md, and print one line in this form: SESSION 5.x DONE | tests: N passed | done-when: N/N | commit: hash. The goal is met when that line has been printed for every session before needs-me, and you have then told me what to open and what to look for. Do not push. Do not weaken a test or change docs/spec.md to finish a session. Stop if a session still fails after 3 rounds, if you need a decision from me, or after 60 turns.
```

## Module 6: The Moored Sea

```text
/goal Every session in docs/modules/module-6.md before the first one tagged needs-me is done, in order. For each session: start a new subagent of the type named in "Builder" and give it only that session. When it reports, review its diff against the spec sections it names, then run `npm run check` yourself and show the output. Send any problems back to the same subagent, at most 3 rounds. When every "Done when" item holds, commit, tick the items, update docs/progress.md, and print one line in this form: SESSION 6.x DONE | tests: N passed | done-when: N/N | commit: hash. The goal is met when that line has been printed for every session before needs-me, and you have then told me what to open and what to look for. Do not push. Do not weaken a test or change docs/spec.md to finish a session. Stop if a session still fails after 3 rounds, if you need a decision from me, or after 60 turns.
```

## Module 7: Make it pop

```text
/goal Every session in docs/modules/module-7.md before the first one tagged needs-me is done, in order. For each session: start a new subagent of the type named in "Builder" and give it only that session. When it reports, review its diff against the spec sections it names, then run `npm run check` yourself and show the output. Send any problems back to the same subagent, at most 3 rounds. When every "Done when" item holds, commit, tick the items, update docs/progress.md, and print one line in this form: SESSION 7.x DONE | tests: N passed | done-when: N/N | commit: hash. The goal is met when that line has been printed for every session before needs-me, and you have then told me what to open and what to look for. Do not push. Do not weaken a test or change docs/spec.md to finish a session. Stop if a session still fails after 3 rounds, if you need a decision from me, or after 60 turns.
```

## Module 8: Ship it

```text
/goal Every session in docs/modules/module-8.md before the first one tagged needs-me is done, in order. For each session: start a new subagent of the type named in "Builder" and give it only that session. When it reports, review its diff against the spec sections it names, then run `npm run check` yourself and show the output. Send any problems back to the same subagent, at most 3 rounds. When every "Done when" item holds, commit, tick the items, update docs/progress.md, and print one line in this form: SESSION 8.x DONE | tests: N passed | done-when: N/N | commit: hash. The goal is met when that line has been printed for every session before needs-me, and you have then told me what to open and what to look for. Do not push. Do not weaken a test or change docs/spec.md to finish a session. Stop if a session still fails after 3 rounds, if you need a decision from me, or after 60 turns.
```
