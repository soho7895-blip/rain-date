// Draws the page from the store, and turns clicks into store calls.
import { daysBetween, longDate, money, shortDate, weekdayName } from "./dates.js";
import { h, svg } from "./dom.js";
import { cancelCost } from "./planner.js";

const $ = selector => document.querySelector(selector);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const NUMBER = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const list = names => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export class View {
  /**
   * :param store: The EventStore.
   * :param actions: What needs the network or a window: ask, move, takeBack, useLive...
   */
  constructor(store, actions) {
    this.store = store;
    this.actions = actions;
    this.message = "";
    store.addEventListener("change", () => this.draw());
    this.draw();
  }

  /** Show a line of news in the status area. */
  say(text) {
    this.message = text;
    this.draw();
  }

  draw() {
    const focused = document.activeElement?.dataset?.key;
    this.drawHead();
    this.drawBoard();
    this.drawPlan();
    this.drawNotice();
    if (focused) document.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  // ---- The headline: what the sky will do, and what to do about it ----

  drawHead() {
    const { event, forecast } = this.store.state;
    const { days, best } = this.store.comparison();
    const now = days[0];
    const status = this.store.status();
    const done = status === "done";
    const shown = done ? days.find(day => day.date === this.store.state.chosen) : now;
    document.body.dataset.sky = shown?.sky || "unknown";
    $("#event-name").textContent = event.name;
    $("#event-facts").replaceChildren(
      done ? h("s", {}, longDate(event.date)) : longDate(event.date),
      done ? ` ${longDate(this.store.state.chosen)}` : ` (${this.fromNow(event.date)})`,
    );
    $("#headline").textContent = this.headline(now, best, status);
    $("#lede").textContent = this.lede(now, best, status);
    $("#forecast-source").replaceChildren(...this.sourceLine(forecast));
    $("#say").textContent = this.message;
    const waiting = this.store.unanswered("desk");
    const main = $("#main-action");
    main.replaceChildren();
    if (this.store.state.asking) {
      main.append(h("button", { class: "primary", disabled: true }, "Asking…"));
    } else if (waiting.length && !this.store.busy()) {
      main.append(h("button", { class: "primary", "data-key": "ask", onclick: this.actions.ask }, `Ask ${waiting.length === 1 ? waiting[0].name : `all ${waiting.length} vendors`} about other days`));
    } else if (!status && best) {
      main.append(h("button", { class: "primary", "data-key": "pick-best", onclick: () => this.pick(best) }, `Plan the move to ${shortDate(best)}`));
    } else if (this.store.fellThrough()) {
      main.append(h("button", { class: "primary", "data-key": "plan-again", onclick: () => this.planAgain() }, "Pick another day"));
    } else if (done && this.store.state.event.example) {
      main.append(h("button", { class: "plain", "data-key": "again", onclick: () => this.actions.startAgain() }, "Start again"));
    }
  }

  fromNow(date) {
    const days = daysBetween(this.store.today(), date);
    return days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
  }

  headline(now, best, status) {
    const { chosen } = this.store.state;
    if (status === "done") return `Moved to ${longDate(chosen)}.`;
    if (status === "undone") return "Everyone is back on the old day.";
    if (status === "stopped") return "Someone said no.";
    if (status === "unknown") return "One answer went missing.";
    if (!this.store.state.event.bookings.length) return "Who is coming?";
    if (!now.weather) return this.store.state.forecast.source === "none" ? "Where is it?" : "Too early for a forecast.";
    return `${now.weather.chance}% chance of rain.`;
  }

  lede(now, best, status) {
    const { event, chosen, run } = this.store.state;
    const count = event.bookings.length;
    if (status === "done") {
      const moved = run.order.filter(id => run.steps[id].status === "moved").length;
      return `${NUMBER[moved] || moved} ${moved === 1 ? "vendor has" : "vendors have"} confirmed the new day, for ${money(this.store.spentCents())} in fees. Now tell the neighbours.`;
    }
    if (status === "undone") return `Nothing is split across two days. Going back cost ${money(this.store.spentCents())}.`;
    if (status === "stopped" && this.store.fellThrough()) return "Nobody had moved yet, so nothing changed. Pick another day, or ask them again.";
    if (status === "stopped") return "Nobody is stranded yet. Take the others back, or carry on without this vendor.";
    if (status === "unknown") return "Check with that vendor before anyone else moves.";
    if (!count) return "Add the people you have booked. Some have a site this page can ask. For the rest, it writes the message and you fill in what they say.";
    const waiting = event.bookings.filter(booking => !booking.answer).length;
    if (waiting) return `${NUMBER[count] || count} ${count === 1 ? "vendor is" : "vendors are"} booked for that day, and they do not know each other. To move, every one of them has to say yes to the same new day.`;
    if (chosen) return `${longDate(chosen)} works. The steps are below.`;
    if (best) return `Everyone has answered. ${longDate(best)} is the best day they share.`;
    return "Everyone has answered, and no day works for all of them. Mark a vendor as nice to have, allow more rain, or add a day.";
  }

  sourceLine(forecast) {
    if (forecast.source === "example") {
      return ["Example forecast, made up for this example. ", h("button", { class: "link", "data-key": "live", onclick: this.actions.pickPlace }, "Use a real place")];
    }
    if (forecast.source === "live") {
      return [`Forecast for ${forecast.place}, from `, h("a", { href: "https://open-meteo.com/" }, "Open-Meteo"), ". ", h("button", { class: "link", "data-key": "live", onclick: this.actions.pickPlace }, "Change place")];
    }
    return [h("button", { class: "link", "data-key": "live", onclick: this.actions.pickPlace }, "Choose the place, to see its forecast")];
  }

  // ---- The board: one column of sky per day, one row per vendor ----

  drawBoard() {
    const { event, chosen } = this.store.state;
    const { days, best } = this.store.comparison();
    const locked = this.store.busy();
    const board = $("#board");
    board.style.setProperty("--days", days.length);
    board.hidden = !event.bookings.length;
    const head = h("tr", {}, h("td", { class: "corner" }), days.map(day => this.dayHead(day, day.date === best, day.date === chosen)));
    const rows = event.bookings.map(booking => h("tr", {},
      h("th", { scope: "row" },
        h("span", { class: "who" }, booking.name),
        h("span", { class: "what" }, booking.what || (booking.kind === "phone" ? "By phone or message" : "")),
        h("label", { class: "need" },
          h("input", { type: "checkbox", checked: booking.must, disabled: locked, "data-key": `need-${booking.id}`, onchange: event_ => this.report(this.store.setNeeded(booking.id, event_.target.checked)) }),
          "Must be there"),
        booking.kind === "phone" && !locked ? h("button", { class: "link", "data-key": `phone-${booking.id}`, onclick: () => this.actions.phone(booking.id) }, booking.answer ? "Change their answer" : "Write to them") : null,
      ),
      days.map(day => this.cell(day, day.cells[booking.id], booking))));
    const foot = h("tr", { class: "verdicts" }, h("th", { scope: "row" }, h("span", { class: "who" }, "All together")), days.map(day => this.verdict(day, day.date === chosen, locked)));
    board.replaceChildren(
      h("caption", {}, `${event.name}: which days each vendor can do`),
      h("thead", {}, head), h("tbody", {}, rows), h("tfoot", {}, foot),
    );
    this.drawControls(locked);
    this.showDay(chosen || best);
  }

  /** On a narrow screen, bring a newly found or chosen day into view, beside the names. */
  showDay(date) {
    if (date === this.shownDay) return;
    this.shownDay = date;
    const head = date && ($("#board .day.chosen") || $("#board .day.best"));
    if (!head) return;
    const names = $("#board .corner").offsetWidth;
    $(".scroll").scrollLeft = head.offsetLeft - names - 14;
  }

  /** A day's column head, with its rain drawn from the forecast. */
  dayHead(day, best, chosen) {
    const { weather } = day;
    return h("th", { scope: "col", class: `day ${day.sky}${best ? " best" : ""}${chosen ? " chosen" : ""}` },
      h("div", { class: "day-in" },
      weather ? this.rain(weather) : null,
      day.isNow ? h("span", { class: "tag" }, "Booked day") : best && !chosen ? h("span", { class: "tag" }, "Best day") : null,
      h("span", { class: "weekday" }, weekdayName(day.date).slice(0, 3)),
      h("span", { class: "date" }, String(Number(day.date.slice(8)))),
      h("span", { class: "month" }, shortDate(day.date).split(" ")[2]),
      h("span", { class: "chance" }, weather ? `${weather.chance}% rain` : "No forecast yet"),
      h("span", { class: "gust" }, weather ? `gusts ${weather.gustMph} mph` : "")),
    );
  }

  /** More chance, more streaks. More rain, longer drops. More wind, more slant. */
  rain({ chance, mm, gustMph }) {
    const streaks = Math.round(chance / 6);
    const drop = 5 + Math.min(26, mm * 2);
    const gap = 34 - Math.min(18, chance / 6);
    const lean = Math.min(90, gustMph * 2);
    const lines = [];
    for (let i = 0; i < streaks; i++) {
      const x = ((i + 0.5) / streaks) * (110 + lean);
      lines.push(svg("line", {
        x1: x.toFixed(1), y1: -40, x2: (x - lean).toFixed(1), y2: 220,
        "stroke-dasharray": `${drop.toFixed(0)} ${gap.toFixed(0)}`, "stroke-dashoffset": (i * 37) % 60,
      }));
    }
    return svg("svg", { class: "rain", viewBox: "0 0 110 210", preserveAspectRatio: "xMidYMid slice", "aria-hidden": "true" }, lines);
  }

  cell(day, cell, booking) {
    const picked = day.date === this.store.state.chosen ? " picked" : "";
    if (day.isNow) return h("td", { class: "cell now" }, h("span", {}, "Booked"));
    if (cell.state === "waiting") return h("td", { class: "cell waiting" }, h("span", { class: "sr" }, "Not asked yet"), "?");
    if (cell.state === "yes") return h("td", { class: `cell yes${picked}` }, h("b", {}, "Yes"), h("span", {}, cell.feeCents ? money(cell.feeCents) : "Free"));
    return h("td", { class: `cell no${booking.must ? "" : " spare"}${picked}` }, h("b", {}, "No"), h("span", {}, cell.reason));
  }

  verdict(day, chosen, locked) {
    if (day.isNow) return h("td", { class: "cell verdict now" }, h("span", {}, { dry: "Stay put", unknown: "No forecast" }[day.sky] || "Too wet"));
    if (day.verdict === "waiting") return h("td", { class: "cell verdict waiting" }, h("span", {}, "Waiting"));
    if (day.verdict === "no") {
      const wet = day.sky === "wet" || day.sky === "chancy";
      return h("td", { class: "cell verdict no" }, h("span", {}, wet ? "Too wet" : `${plural(day.blockers.length, "vendor")} can't`));
    }
    const label = `${money(day.costCents)}${day.verdict === "without" ? `, without ${plural(day.without.length, "vendor")}` : ""}`;
    return h("td", { class: `cell verdict ok${chosen ? " picked" : ""}` },
      h("b", {}, label),
      h("button", { class: chosen ? "chosen" : "", disabled: locked, "aria-pressed": String(chosen), "data-key": `pick-${day.date}`, onclick: () => (chosen ? this.report(this.store.unchoose()) : this.pick(day.date)) }, chosen ? "Chosen" : "Choose"));
  }

  drawControls(locked) {
    const { event } = this.store.state;
    const box = $("#controls");
    box.hidden = !event.bookings.length;
    box.replaceChildren(
      h("fieldset", { disabled: locked }, h("legend", {}, "Days that suit you"),
        SHORT_WEEKDAYS.map((name, day) => h("label", { class: "chip" },
          h("input", {
            type: "checkbox", checked: event.weekdays.includes(day), "data-key": `weekday-${day}`,
            onchange: change => this.report(this.store.setLimits({ weekdays: change.target.checked ? [...event.weekdays, day] : event.weekdays.filter(entry => entry !== day) })),
          }), name))),
      h("fieldset", { disabled: locked }, h("legend", {}, "Rain you could live with"),
        h("label", { class: "slider" },
          h("input", {
            type: "range", min: "0", max: "90", step: "5", value: String(event.rainLimit), "data-key": "rain-limit", "aria-label": "Highest chance of rain",
            onchange: change => this.report(this.store.setLimits({ rainLimit: Number(change.target.value) })),
          }), h("output", {}, `up to ${event.rainLimit}%`))),
    );
  }

  report(result) {
    this.say(result.ok ? "" : result.reason);
  }

  pick(date) {
    const result = this.store.chooseDay(date);
    this.report(result);
    if (result.ok) $("#plan").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }

  planAgain() {
    this.report(this.store.planAgain());
    $("#headline").scrollIntoView({ block: "center" });
  }

  // ---- The plan: who to ask, in which order, and the way back ----

  drawPlan() {
    $("#start-again").textContent = this.store.state.event.example ? "Reset the example" : "Go back to the example";
    const box = $("#plan");
    const { event, run, chosen } = this.store.state;
    box.hidden = !run;
    if (!run) return;
    const status = this.store.status();
    const plan = this.store.plan();
    const off = cancelCost(event);
    const worst = plan ? plan.worst : { cents: 0, stuck: [] };
    const last = this.store.booking(run.order.at(-1));
    const why = worst.stuck.length
      ? `${list(worst.stuck.map(id => this.store.booking(id).name))} did not say they can go back. Ring them before you start.`
      : run.order.length === 1 ? `Only ${last.name} has to move. If they say no, nothing has changed.`
      : `Whoever charges most to go back is asked last. If ${last.name} says no at the very end, taking everyone else back costs ${money(worst.cents)}.`;
    box.replaceChildren(...[
      h("h2", {}, status === "undone" ? "Everyone is back" : `${status === "done" ? "Moved" : "Moving"} to ${longDate(chosen)}`),
      h("div", { class: "sums" },
        h("p", {}, h("b", {}, money(plan?.costCents ?? this.store.spentCents())), " to move"),
        h("p", {}, h("b", {}, money(off)), " to call it off"),
        h("p", {}, h("b", {}, money(worst.cents)), " at worst, to go back")),
      h("p", { class: "why" }, why),
      h("ol", { class: "steps" }, run.order.map(id => this.step(id, run.steps[id], status))),
      this.wayBack(status),
    ].filter(Boolean));
  }

  step(id, step, status) {
    const booking = this.store.booking(id);
    const { chosen } = this.store.state;
    const isNext = this.store.next() === id;
    const fee = booking.answer?.days?.find(day => day.date === chosen)?.feeCents ?? 0;
    const terms = booking.answer?.undo?.text;
    const words = {
      todo: isNext ? `${fee ? money(fee) : "Free"}. ${terms}` : `${fee ? money(fee) : "Free"}. ${terms}`,
      moved: step.receipt ? `Confirmed${step.receipt.code ? `, receipt ${step.receipt.code}` : ""}.${this.undoUntil(step.receipt)}` : "Confirmed.",
      refused: `Said no: ${step.reason}`,
      unknown: "Their answer never came back. They may or may not have moved. Asking again is safe: the same move never happens twice.",
      undone: `Back on ${longDate(this.store.state.event.date)}${step.undoFeeCents ? `, for ${money(step.undoFeeCents)}` : ", free"}.`,
      dropped: `Going ahead without them. Tell them, so they can cancel: ${booking.answer?.cancel?.text || "ask about their fee."}`,
    }[step.status];
    const buttons = [];
    if (step.status === "todo" && isNext) buttons.push(...this.moveButtons(booking));
    if (step.status === "unknown") buttons.push(...(booking.kind === "desk"
      ? [h("button", { class: "primary", "data-key": `move-${id}`, onclick: () => this.actions.move(id) }, `Check with ${booking.name}`)]
      : this.moveButtons(booking)));
    if (step.status === "refused") {
      buttons.push(h("button", { "data-key": `retry-${id}`, onclick: () => this.store.tryAgain(id) }, "Ask again"));
      buttons.push(h("button", { "data-key": `drop-${id}`, onclick: () => this.store.goWithout(id) }, "Go on without them"));
    }
    if (step.status === "moved" && status === "stopped" && this.store.takeBackOrder()[0] === id) {
      buttons.push(h("button", { class: "primary", "data-key": `back-${id}`, onclick: () => this.actions.takeBack(id) }, `Take ${booking.name} back`));
    }
    return h("li", { class: `step ${step.status}${isNext ? " next" : ""}` },
      h("div", { class: "step-text" }, h("b", {}, booking.name), h("p", {}, words), step.note ? h("p", { class: "note" }, step.note) : null),
      buttons.length ? h("div", { class: "step-buttons" }, buttons) : null);
  }

  moveButtons(booking) {
    if (booking.kind === "desk") return [h("button", { class: "primary", "data-key": `move-${booking.id}`, onclick: () => this.actions.move(booking.id) }, `Open ${booking.name}`)];
    return [
      h("span", { class: "note" }, "Ring or message them, then:"),
      h("button", { class: "primary", "data-key": `yes-${booking.id}`, onclick: () => this.actions.phoned(booking.id, true) }, "They said yes"),
      h("button", { "data-key": `no-${booking.id}`, onclick: () => this.actions.phoned(booking.id, false) }, "They said no"),
    ];
  }

  undoUntil(receipt) {
    if (!receipt.undoUntil) return "";
    const until = new Date(receipt.undoUntil);
    return ` They can go back until ${until.toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}.`;
  }

  wayBack(status) {
    if (status !== "running" && status !== "done") return null;
    const moved = this.store.takeBackOrder();
    if (!moved.length) return null;
    return h("details", { class: "way-back" },
      h("summary", {}, "Changed your mind?"),
      h("p", {}, "You can take everyone back to the old day, last one first."),
      h("button", { "data-key": "back-first", onclick: () => this.actions.takeBack(moved[0]) }, `Take ${this.store.booking(moved[0]).name} back`));
  }

  // ---- The notice ----

  drawNotice() {
    const box = $("#notice");
    const done = this.store.status() === "done";
    box.hidden = !done;
    if (!done) return;
    const text = $("#notice-text");
    const wanted = this.store.state.notice || this.store.plainNotice();
    if (document.activeElement !== text && text.value !== wanted) text.value = wanted;
  }
}
