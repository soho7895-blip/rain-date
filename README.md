# Rain Date

**Move the whole event, or none of it.**

An outdoor party has a road permit, tents, a food truck, a band and a bouncy castle, each from a different small business. When rain is forecast, all of them have to agree on the same new day. If four move and the fifth cannot, the party is split over two days, and going back costs money.

Rain Date asks every vendor's own agentic website which days it can do, finds the day that works for all of them, and then moves the bookings one at a time in the order that costs least if someone says no.

[Open the planner](https://soho7895-blip.github.io/rain-date/) · [Watch the demo, 1:46](https://youtu.be/yHqg6ymfTtM) · [A vendor's own site](https://soho7895-blip.github.io/rain-date/desks/band/) · [The contract between them](docs/move-desk.md) · [Make your own desk](https://soho7895-blip.github.io/rain-date/make/)

The event, the vendors, their prices and their calendars are examples. Nothing is really booked.

## Try it

1. Press **Ask all 5 vendors**. The page first shows what each vendor will receive: a booking number and some dates, never a name.
2. Read the board. Saturday fails because the band is at a wedding. Sunday works for everyone, for $80.
3. Press **Plan the move**, then open each vendor's window in the order shown. Every window is on that vendor's site.
4. In the band's window, press **say no**. The page works out how to take the other four back: $25. If the band had been asked first, the worst case would have been $175.

None of this needs an AI key, and neither do the **quick answers** beside the assistant: which day, who to ask first, and what changes if a vendor can't come. To use the assistant, sign in with Otari or add your own key from any OpenAI-compatible provider in its AI model settings, and ask, for example, "Could we do the Friday if the bouncy castle can't come?" or paste a text message from a vendor who has no website.

## The idea

Six websites on the [Open Agentic Web](https://github.com/cognizant-ai-labs/agentic-web), and no server between them.

```mermaid
flowchart LR
  you([Organiser]) --> planner
  subgraph planner [Rain Date: the planner]
    p[rain_date_planner] --> r[reply_reader]
    p --> n[notice_writer]
  end
  planner -- "quote_move: free days and fees (hidden frame)" --> desks
  planner -- "desk_move, desk_undo (the vendor's own window)" --> desks
  p -- "questions in plain language" --> desks
  subgraph desks [Five vendors, five sites, five agents]
    permit
    marquee
    kitchen
    band
    bounce
  end
```

Databases solve "all of them or none of them" with a coordinator that can lock every row. Independent businesses will never hand a stranger that lock. So Rain Date does what a careful person would do:

- **Ask everyone before changing anything.** Quotes are reads and change nothing.
- **Ask the hardest to undo last.** Every vendor publishes what it costs to go back. [`safestOrder()`](site/js/all-or-none/order.js) puts whoever cannot go back last, then whoever charges most.
- **Never guess.** If a window closes without an answer, that step is "unknown". The page stops and asks the same vendor again with the same `moveId`, which can never move a booking twice.
- **Take back in reverse** when someone refuses, then pick another day with fresh answers. Or go on without them.

`safest_order` is also a public action, so any other agent on the web can call it for its own bookings: a wedding, a film shoot, a school trip.

## The agents

| Site | Agent | What it does | What it may touch |
| --- | --- | --- | --- |
| Planner | `rain_date_planner` | Compares days, answers "what if", asks vendors | The board. No tool moves a booking |
| Planner | `reply_reader` | Turns "sat 16th fine, sunday no can do" into days and fees | One vendor's answer |
| Planner | `notice_writer` | Writes the notice for neighbours in any language | The notice box, after everyone moved |
| Each vendor | its desk agent | Answers about food, power, space, terms and free days | Its own calendar |

Fees, totals, the verdict on each day and the order are computed in code. Models read, explain and write.

## Safety

- **No agent can move, cancel or pay.** The planner has no such tool, so no prompt or pasted message can make it happen. A vendor's `desk_move` opens a window on the vendor's own site and waits for a person.
- Vendors accept `desk_move` and `desk_undo` only from planners named in their settings. Quotes are open to everyone.
- The first request to a vendor happens after you agree to the exact list of what is sent.
- A vendor's reply, a pasted message and another site's answer are treated as data. Text is drawn as text, never as HTML.
- API keys stay in the browser. On a shared host such as github.io, every project of the same account shares one origin, so use a key with a spending limit.

## Run it

Needs Node 22.

```sh
npm install
npm start              # builds dist/ and serves http://127.0.0.1:8080/
npm test               # rules, order, manifests, pages in jsdom
npm run test:days      # the same rules on each of the next 28 days
node tests/live.mjs    # a visit to the published site, laptop and phone (BROWSERS=webkit,firefox for Safari and Firefox)
node tests/browser.mjs # the whole flow in Google Chrome, vendors on another origin
```

To publish, set the address: `node tools/build.mjs --base https://example.org/rain-date/`. Vendors can live anywhere: pass `--desks desks.json` with one address per vendor.

The live demo keeps the vendors under one address, each with its own manifest, agent, bridge and storage key. The browser test runs them on a different origin from the planner, which is how real vendors would be.

Any provider that speaks the OpenAI chat format works, a local one included. **Compare open models** and **Demo video** in `.github/workflows/` run the assistant on a small open model on GitHub's own machines, with no key. The runtime gives each message 90 seconds, which is plenty for a hosted model. Those machines have no graphics card, so there the page's clock is slowed to match, and the video marks every wait it speeds up. There, `gpt-oss:20b` read the pasted reply correctly, had the food truck's own agent answer the question about nuts, and declined to move anyone without asking. Smaller models were less dependable, which is why the plan is built on the board and never on the assistant's words.

## What is where

| Folder | |
| --- | --- |
| `site/` | The planner |
| `site/js/all-or-none/` | The library: order, run state and desk client. Plain modules, no dependencies |
| `vendor-kit/`, `vendors/` | One kit, and one JSON file per vendor. [How to use it](docs/vendor-kit.md) |
| `site/make/` | The page that makes a vendor's site from a form, in the browser |
| `shared/` | Dates, drawing helpers and styles both use |
| `tools/`, `tests/`, `video/` | Build, tests, and the script of the demo video |
| `vendor/agentify-website/` | The challenge's reference runtime, unchanged |

## Limits

- The demo desks keep receipts in the visitor's browser. A real business would keep them on its server; the contract stays the same.
- Between a quote and a move a vendor may take another booking. The desk then refuses and says why, and nothing changes.
- The example weather is made up so that the demo always looks the same. With a place, the page uses the free Open-Meteo forecast, which reaches 16 days ahead.

Code under [Apache-2.0](LICENSE). See [NOTICE](NOTICE) for what comes from elsewhere.
