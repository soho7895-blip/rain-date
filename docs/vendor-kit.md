# Give a business its own desk

One settings file makes a complete agentic website for a small business: a page with its terms, a booking form, an assistant that answers for it, and the [move desk](move-desk.md) that lets planners ask which days are free.

**Without any tools:** fill in [Make your own desk](https://soho7895-blip.github.io/rain-date/make/) and download the finished site as a zip. It is put together in your browser, and it is the same site that the commands below build. The zip also holds your answers as `settings.json`.

**With Node 22:**

```sh
cp vendors/bounce.json my-shop.json     # then edit it
node tools/build.mjs --only my-shop.json
```

`dist/` now holds the site. Put it on any static host with https, for example GitHub Pages or Netlify. Its network address is the site's address plus the `network` name, such as `https://my-shop.example/my_shop`. Anyone can paste that into **Add a vendor** in Rain Date, or into the `allowed_peers` and tools of their own agentic site.

## The settings

| Field | |
| --- | --- |
| `id`, `network`, `name`, `trade`, `about` | Who you are. `network` is lower case with underscores |
| `phone`, `email`, `color` | Shown on the page. The colour needs enough contrast with white text |
| `facts` | Short sentences the assistant may repeat: what you bring, need and allow |
| `bookings` | `ref`, `what`, `date`, `priceCents`, `paidCents`. No names: this file is public |
| `calendar.minNoticeDays`, `closedWeekdays` | 0 is Sunday |
| `calendar.taken` | `{ "day": "2027-05-08", "why": "Fully booked" }` |
| `fees.move`, `fees.cancel` | Rules from most notice to least. The first one whose `noticeDays` still holds is used |
| `fees.undo` | What going back costs and for how many minutes. Use `"cents": null` if you never take a move back |
| `limits.maxGustMph`, `limits.text` | Optional weather limit. Planners then rule out windy days |
| `planners` | Optional. The sites that may open your move window. Rain Date's own address by default |
| `example` | Marks a made-up vendor and shows the rehearsal button. Leave it out |

Every fee and rule also has a `text`: the sentence people read. Keep it in step with the numbers.

On your site, a customer who looks up their booking finds a link to the planner. It opens Rain Date with your business filled in, so they can bring in everyone else they booked. The details travel behind the `#` of the link, which no server sees, and the planner asks before it uses them:

```
https://soho7895-blip.github.io/rain-date/#add?vendor=Juniper+Sound&ref=JS-101&day=2027-05-08&url=https://juniper.example/juniper_sound
```

Any site with a [move desk](move-desk.md) can use the same link. `what`, a few words on the booking, is optional.

## Before you take real bookings

This kit is static: the settings are public and receipts stay in the visitor's browser. That is enough to publish terms and free days, and to try the flow. To take real moves, keep the same three actions and replace two things in `vendor-kit/js/desk.js` with calls to your booking system:

- `booking(ref)`, so booking numbers are looked up on your server
- `ReceiptStore`, so a receipt is stored with its `moveId` where you can see it

Every rule about days, fees and going back lives in that one class, and `tests/desk.test.mjs` checks it.

## Check it

```sh
node tools/serve.mjs dist --port 8080
# in a copy of github.com/cognizant-ai-labs/agentic-web:
node conformance/check_site.mjs http://127.0.0.1:8080/ --local-site
```
