# Plan: a monitor that shows what is at work

Asked for by the author on 2026-12-31: a separate web server that shows which parts are active, without slowing search down.
Branch `monitor`, straight into `main`. Separate from the [UI plan](ui.md).

## How it works

- `npm run monitor` starts its own program on http://localhost:3100, for this machine only. Search does not depend on it.
- It asks each part itself every 2 seconds, so it still shows the others when the API is down.
- It asks nothing while nobody has the page open, or while the tab is hidden.
- The API and the ML service count what they do, in memory. `GET /activity` of the API answers only this machine.
- Only numbers and names of programs. Never a search text, a question or an address.

## What each state means

| State | Meaning |
|---|---|
| Working | Did something in the last 2 seconds |
| Ready | Answers, and has nothing to do |
| Off | Nothing listens there, or it is not set up |
| Problem | It is there, but does not answer as it should |

## Limits

- The page and the emulators are only checked for an open port. It does not look at what is deployed inside the emulators.
- Workers are recognized by their database connection, so one that stops still shows for up to 40 seconds.
- Queue and workers were tested with made-up readings only, because no queue is set up on this machine.
- No history: the numbers cover at most the last minute. Metrics and alarms for AWS are still slice 7 of [platform.md](platform.md).
