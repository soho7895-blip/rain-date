// Reading the weather service, with its answers played by the test.
import assert from "node:assert/strict";
import test from "node:test";

const { findPlaces, liveForecast } = await import("../dist/js/forecast.js");
const answer = body => ({ ok: true, json: async () => body });

test("a place search that fails once is tried again", async () => {
  let calls = 0;
  const places = await findPlaces("Leeds", async (url, { signal }) => {
    assert.ok(signal instanceof AbortSignal, "it never waits for good");
    if (++calls === 1) throw new TypeError("Load failed");
    return answer({ results: [{ name: "Leeds", admin1: "England", country: "United Kingdom", latitude: 53.79648, longitude: -1.54785 }] });
  });
  assert.equal(calls, 2);
  assert.deepEqual(places, [{ name: "Leeds, England, United Kingdom", lat: 53.79648, lon: -1.54785 }]);
});

test("a read is tried again after a quick failure, and given up in the end", async () => {
  const { again } = await import("../dist/js/again.js");
  let calls = 0;
  assert.equal(await again(async () => { if (++calls < 3) throw new Error("answered 503"); return "here"; }, [1, 1]), "here");
  calls = 0;
  await assert.rejects(again(async () => { calls++; throw new Error("answered 503"); }, [1, 1]), /503/);
  assert.equal(calls, 3);
});

test("a service that stays silent is named in plain words", async () => {
  await assert.rejects(liveForecast({ name: "Leeds", lat: 53.8, lon: -1.55 }, async () => { throw new DOMException("The operation timed out.", "TimeoutError"); }), /^Error: The weather service did not answer\.$/);
});

test("the forecast sends a rounded position, and leaves out days without one", async () => {
  let asked;
  const { days, place } = await liveForecast({ name: "Leeds", lat: 53.79648, lon: -1.54785 }, async url => {
    asked = url;
    return answer({ daily: { time: ["2027-01-02", "2027-01-03"], precipitation_probability_max: [53, null], precipitation_sum: [1.2, null], wind_gusts_10m_max: [20.6, null] } });
  });
  assert.equal(asked.searchParams.get("latitude"), "53.80");
  assert.equal(asked.searchParams.get("longitude"), "-1.55");
  assert.equal(place, "Leeds");
  assert.deepEqual(days, { "2027-01-02": { chance: 53, mm: 1.2, gustMph: 21 } });
});
