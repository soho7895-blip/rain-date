# The move desk contract

A **desk** is any agentic website that lets a planner ask about moving a booking, and lets the visitor confirm the move on the desk's own page. It is three actions on the site's action bridge (`actions.bridge` in `agent-manifest.json`, protocol `nsdeploy-actions-v1`).

| Action | Effect | Who may call | Where it runs |
| --- | --- | --- | --- |
| `quote_move` | read | everyone | hidden frame |
| `desk_move` | irreversible, confirmed in the window | planners the desk trusts | the desk's window |
| `desk_undo` | irreversible, confirmed in the window | planners the desk trusts | the desk's window |

Dates are `YYYY-MM-DD` in the desk's local calendar. Money is in whole cents.

## quote_move

```json
{ "bookingRef": "LT-77", "days": ["2027-01-09", "2027-01-10"] }
```

```json
{
  "ok": true,
  "vendor": "The Low Tide Five",
  "phone": "555 0126",
  "booking": { "ref": "LT-77", "what": "Two sets, 2 pm and 4 pm", "date": "2027-01-02", "day": "Saturday 2 January", "price": "$450" },
  "days": [
    { "date": "2027-01-09", "day": "Saturday 9 January", "free": false, "reason": "Playing at a wedding" },
    { "date": "2027-01-10", "day": "Sunday 10 January", "free": true, "feeCents": 0 }
  ],
  "moveTerms": "Moving is free.",
  "undo": { "feeCents": 15000, "minutes": 1440, "text": "Going back costs $150 within 24 hours." },
  "cancel": { "feeCents": 22500, "text": "Cancelling costs half the fee, $225." },
  "limits": {}
}
```

- 1 to 31 days a call. It holds nothing and changes nothing. A desk may accept a call without `days` and answer for days of its own choice; ours take the next eight weekend days.
- Ours read a past day as the next one of that date, when it is less than half a year off: an assistant asked about "10 January" may write an old year. Planners always send coming days.
- `day` is the date in words, so that an assistant never has to work out a weekday. Planners read `date` and may ignore it.
- `undo.feeCents` is `null` when the desk cannot take a move back. Planners put such a desk last.
- `undo.minutes` is how long going back stays possible.
- `limits` may hold weather limits in the same shape as in `vendors/bounce.json`.

## desk_move

```json
{ "moveId": "…", "bookingRef": "LT-77", "toDate": "2027-01-10", "expectedFeeCents": 0 }
```

Answers `{ "ok": true, "receipt": { "code", "ref", "from", "to", "feeCents", "undoFeeCents", "undoUntil" } }`, or `{ "ok": false, "code", "reason" }` when nothing changed.

A desk must:

1. Check everything again: the day may be gone and the fee may have changed since the quote. If the fee is not `expectedFeeCents`, refuse with `fee_changed`.
2. Show the booking, the two days and the fee, and wait for the visitor.
3. **Be idempotent.** The same `moveId`, booking and day returns the first receipt with `"already": true`. The planner uses this to find out what happened after a lost window.

| Code | Meaning for the planner |
| --- | --- |
| `visitor_closed` | The visitor did not decide. Ask again when they want to |
| `day_taken`, `same_day`, `unknown_booking`, `bad_request` | The desk says no. Stop and take the others back |
| `not_trusted` | Set by the client: the desk does not list this planner. The visitor has to move the booking with the vendor |
| `fee_changed` | Quote again before asking the visitor |

No answer at all (the window died after the request went out) is neither yes nor no. Call again with the same `moveId`.

## desk_undo

```json
{ "moveId": "…", "bookingRef": "LT-77" }
```

Answers `{ "ok": true, "backTo": "2027-01-02", "feeCents": 15000 }`. The terms are the ones on the receipt, not today's. Going back also drops the fee for the move itself. A second undo with the same `moveId` answers the same and charges nothing more. Refusals: `not_moved`, `no_undo`, `undo_expired`.

## Using it from your own site

`site/js/all-or-none/` has no dependencies.

```js
import { findDesk, readFrom, askInWindow } from "./all-or-none/desk-client.js";
import { safestOrder } from "./all-or-none/order.js";
import { startRun, nextStep, recordMove } from "./all-or-none/run.js";

const desk = await findDesk("https://soho7895-blip.github.io/rain-date/desks/band/low_tide_five");
const quote = await readFrom(desk, "quote_move", { bookingRef: "LT-77", days: ["2027-01-10"] });

const { order, worst } = safestOrder([
  { id: "band", undoFeeCents: 15000, undoMinutes: 1440 },
  { id: "marquee", undoFeeCents: 0, undoMinutes: 720 },
]); // marquee first, worst case $0

let run = startRun({ id: crypto.randomUUID(), toDate: "2027-01-10", order });
// In a click handler, or the browser blocks the window:
const answer = await askInWindow(desk, "desk_move", { moveId: run.id, bookingRef: "LT-77", toDate: "2027-01-10", expectedFeeCents: 0 });
run = recordMove(run, "band", answer);
```

Agents can also call the planner's public `safest_order` action, which wraps `safestOrder()`.
