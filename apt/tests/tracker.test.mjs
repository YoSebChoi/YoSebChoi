// node --test apt/tests
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const T = createRequire(import.meta.url)("../tracker.js");
const H = T.HOUR, D = T.DAY;
const t0 = Date.parse("2026-10-01T09:00:00+09:00");

const art = (no, o = {}) => ({ atclNo: no, tradTpCd: "A1", bildNm: "101동", flrInfo: "13/25", spc1: "106.3", spc2: "84.65",
  prc: 85000, hanPrc: "8억 5,000", direction: "남향", rltrNm: "공인", atclCfmYmd: "26.10.01.", ...o });

test("parses floors and prices", () => {
  assert.deepEqual(T.parseFloor("13/25"), { floor: "13", total: 25 });
  assert.deepEqual(T.parseFloor("중/25"), { floor: "중", total: 25 });
  assert.equal(T.parseHanPrice("8억 5,000"), 85000);
  assert.equal(T.parseHanPrice("9억"), 90000);
  assert.equal(T.formatPrice(85000), "8억 5,000");
  assert.equal(T.formatPrice(90000), "9억");
});

test("the first snapshot is the inventory, not news", () => {
  const st = T.emptyState();
  const r = T.ingest(st, "111", t0, [art("1"), art("2", { flrInfo: "5/25" })]);
  assert.equal(r.added, 0);
  assert.equal(Object.keys(st.units).length, 2);
  assert.equal(st.events.length, 0);
});

test("several agents' articles for one flat are one unit", () => {
  const st = T.emptyState();
  T.ingest(st, "111", t0, [art("1"), art("2", { rltrNm: "다른공인", prc: 86000 })]);
  const units = Object.values(st.units);
  assert.equal(units.length, 1);
  assert.equal(units[0].lastPrice, 85000);
  assert.deepEqual(units[0].articles.sort(), ["1", "2"]);
});

test("a unit is gone after two misses and 20 hours, and a trade confirms it", () => {
  const st = T.emptyState();
  T.ingest(st, "111", t0, [art("1"), art("2", { flrInfo: "5/25" })]);
  T.ingest(st, "111", t0 + 6 * H, [art("2", { flrInfo: "5/25" })]);      // miss 1
  assert.equal(st.gone.length, 0);
  T.ingest(st, "111", t0 + 12 * H, [art("2", { flrInfo: "5/25" })]);     // miss 2 but only 12h
  assert.equal(st.gone.length, 0);
  const r = T.ingest(st, "111", t0 + 24 * H, [art("2", { flrInfo: "5/25" })]);
  assert.equal(r.gone, 1);
  assert.equal(st.gone[0].status, "거래 추정");
  assert.equal(st.gone[0].lastPrice, 85000);
  assert.equal(st.gone[0].lastSeen, t0);

  const trades = [
    { date: "2026-09-28", cx: "111", area: 84.65, floor: 7, price: 84000 },   // wrong floor
    { date: "2026-09-29", cx: "111", area: 84.7, floor: 13, price: 84000 },
  ].map(t => ({ ...t, id: T.tradeId(t) }));
  assert.equal(T.matchTrades(st, trades), 1);
  assert.equal(st.gone[0].status, "실거래 확인");
  assert.equal(st.gone[0].trade.floor, 13);
  assert.equal(T.matchTrades(st, trades), 0);   // not twice
});

test("a unit that comes back was only taken down", () => {
  const st = T.emptyState();
  T.ingest(st, "111", t0, [art("1"), art("9", { flrInfo: "3/25" })]);
  T.ingest(st, "111", t0 + 12 * H, [art("9", { flrInfo: "3/25" })]);
  T.ingest(st, "111", t0 + 30 * H, [art("9", { flrInfo: "3/25" })]);
  assert.equal(st.gone[0].status, "거래 추정");
  const r = T.ingest(st, "111", t0 + 5 * D, [art("77", { rltrNm: "새공인", prc: 83000 }), art("9", { flrInfo: "3/25" })]);
  assert.equal(r.back, 1);
  assert.equal(st.gone[0].status, "재등록");
  assert.equal(st.units[st.gone[0].unit].lastPrice, 83000);
});

test("an empty answer after many listings waits for a second one", () => {
  const st = T.emptyState();
  T.ingest(st, "111", t0, [1, 2, 3, 4, 5, 6].map(i => art(String(i), { flrInfo: `${i}/25` })));
  const r = T.ingest(st, "111", t0 + 24 * H, []);
  assert.equal(r.accepted, false);
  assert.equal(Object.keys(st.units).length, 6);
  T.ingest(st, "111", t0 + 48 * H, []);
  T.ingest(st, "111", t0 + 72 * H, []);
  assert.equal(st.gone.length, 6);
});

test("price cuts are events", () => {
  const st = T.emptyState();
  T.ingest(st, "111", t0, [art("1")]);
  const r = T.ingest(st, "111", t0 + H, [art("1", { prc: 83000, hanPrc: "8억 3,000" })]);
  assert.equal(r.priced, 1);
  assert.equal(st.events.at(-1).type, "price");
  assert.equal(st.listings["1"].history.length, 2);
});

test("other complexes are left alone", () => {
  const st = T.emptyState();
  T.ingest(st, "111", t0, [art("1")]);
  T.ingest(st, "222", t0 + 30 * H, [art("2")]);
  T.ingest(st, "222", t0 + 60 * H, [art("2")]);
  assert.equal(st.gone.length, 0);
  assert.ok(st.listings["1"]);
});

test("저/중/고 floors match by third", () => {
  assert.ok(T.floorFits("고", 25, 22));
  assert.ok(!T.floorFits("저", 25, 22));
  assert.ok(T.floorFits("중", 25, 12));
  assert.ok(T.floorFits("13", 25, 13));
  assert.ok(!T.floorFits("13", 25, 12));
});

test("prices in 원 become 만원, and the false price changes they made go away", () => {
  const st = T.emptyState();
  T.ingest(st, "111", t0, [art("1", { prc: 120000 })]);
  T.ingest(st, "111", t0 + H, [art("1", { prc: 1200000000 })]);   // a background check in 원 (now converted on the way in)
  assert.equal(st.listings["1"].price, 120000);
  assert.equal(st.events.filter(e => e.type === "price").length, 0);
  // what older checks left behind
  st.events.push({ t: t0, type: "price", cx: "111", unit: "u", from: 120000, to: 1200000000 });
  st.units[st.listings["1"].unit].lastPrice = 1200000000;
  T.repairPrices(st);
  assert.equal(st.events.filter(e => e.type === "price").length, 0);
  assert.equal(st.units[st.listings["1"].unit].lastPrice, 120000);
});

test("a deal from before we first saw the listing does not confirm it", () => {
  const st = T.emptyState();
  T.ingest(st, "111", t0, [art("1"), art("2", { flrInfo: "5/25" })]);
  T.ingest(st, "111", t0 + 12 * H, [art("2", { flrInfo: "5/25" })]);
  T.ingest(st, "111", t0 + 30 * H, [art("2", { flrInfo: "5/25" })]);
  const early = { date: "2026-09-10", cx: "111", area: 84.65, floor: 13, price: 84000 };   // 3 weeks before t0
  early.id = T.tradeId(early);
  assert.equal(T.matchTrades(st, [early]), 0);
  assert.equal(st.gone[0].status, "거래 추정");
  // one confirmed that way earlier goes back
  st.gone[0].status = "실거래 확인"; st.gone[0].trade = { ...early };
  T.matchTrades(st, []);
  assert.equal(st.gone[0].status, "거래 추정");
});

test("one flat under two floor labels is not gone when one label drops", () => {
  const st = T.emptyState();
  T.ingest(st, "111", t0, [art("1", { bildNm: "236동", flrInfo: "22/25", prc: 130000 }), art("2", { bildNm: "236동", flrInfo: "고/25", prc: 130000 })]);
  T.ingest(st, "111", t0 + 12 * H, [art("2", { bildNm: "236동", flrInfo: "고/25", prc: 130000 })]);
  T.ingest(st, "111", t0 + 30 * H, [art("2", { bildNm: "236동", flrInfo: "고/25", prc: 130000 })]);
  assert.equal(st.gone.length, 0);
  assert.ok(T.floorsMeet("22", "고", 25));
  assert.ok(!T.floorsMeet("3", "고", 25));
});

test("a deal far below the asking price does not confirm, and such a confirmation goes back", () => {
  const st = T.emptyState();
  T.ingest(st, "111", t0, [art("1", { prc: 130000 }), art("2", { flrInfo: "5/25" })]);
  T.ingest(st, "111", t0 + 12 * H, [art("2", { flrInfo: "5/25" })]);
  T.ingest(st, "111", t0 + 30 * H, [art("2", { flrInfo: "5/25" })]);
  const low = { date: "2026-10-02", cx: "111", area: 84.65, floor: 13, price: 112000 };   // 86% of 13억
  low.id = T.tradeId(low);
  assert.equal(T.matchTrades(st, [low]), 0);
  st.gone[0].status = "실거래 확인"; st.gone[0].trade = { ...low };
  T.matchTrades(st, []);
  assert.equal(st.gone[0].status, "거래 추정");
});

test("a 10억 listing sold for 9억 8,000 weeks before the ad came down is confirmed", () => {
  const st = T.emptyState();
  const t1 = Date.parse("2026-10-20T09:00:00+09:00");
  T.ingest(st, "111", t1, [art("1", { bildNm: "216동", flrInfo: "23/25", prc: 100000 }), art("2", { flrInfo: "5/25" })]);
  // the ad stays up until the balance is paid, then comes down on 11/24
  T.ingest(st, "111", t1 + 35 * D, [art("1", { bildNm: "216동", flrInfo: "23/25", prc: 100000 }), art("2", { flrInfo: "5/25" })]);
  T.ingest(st, "111", t1 + 35.5 * D, [art("2", { flrInfo: "5/25" })]);
  T.ingest(st, "111", t1 + 36.5 * D, [art("2", { flrInfo: "5/25" })]);
  assert.equal(st.gone.length, 1);
  const deal = { date: "2026-10-24", cx: "111", area: 84.7, floor: 23, price: 98000 };   // 32 days before
  deal.id = T.tradeId(deal);
  assert.equal(T.matchTrades(st, [deal]), 1);
  assert.equal(st.gone[0].status, "실거래 확인");
});

test("the 23층 deal goes to the 23층 flat, not to a 고층 flat seen first", () => {
  const st = T.emptyState();
  T.ingest(st, "111", t0, [art("1", { bildNm: "212동", flrInfo: "고/25", prc: 100000 }), art("2", { bildNm: "216동", flrInfo: "23/25", prc: 101000 }), art("3", { flrInfo: "5/25" })]);
  T.ingest(st, "111", t0 + 12 * H, [art("3", { flrInfo: "5/25" })]);
  T.ingest(st, "111", t0 + 30 * H, [art("3", { flrInfo: "5/25" })]);
  assert.equal(st.gone.length, 2);
  const deal = { date: "2026-10-02", cx: "111", area: 84.65, floor: 23, price: 98000 };
  deal.id = T.tradeId(deal);
  T.matchTrades(st, [deal]);
  const g23 = st.gone.find(g => g.floor === "23"), gHigh = st.gone.find(g => g.floor === "고");
  assert.equal(g23.status, "실거래 확인");
  assert.equal(gHigh.status, "거래 추정");
  assert.equal(T.nearTrades(gHigh, [deal]).length, 1);
});

test("a confirmation made first-come-first-served moves to the flat the deal fits best", () => {
  const st = T.emptyState();
  T.ingest(st, "111", t0, [art("1", { bildNm: "212동", flrInfo: "고/25", prc: 100000 }), art("2", { bildNm: "216동", flrInfo: "23/25", prc: 101000 }), art("3", { flrInfo: "5/25" })]);
  T.ingest(st, "111", t0 + 12 * H, [art("3", { flrInfo: "5/25" })]);
  T.ingest(st, "111", t0 + 30 * H, [art("3", { flrInfo: "5/25" })]);
  const deal = { date: "2026-10-02", cx: "111", area: 84.65, floor: 23, price: 98000 };
  deal.id = T.tradeId(deal);
  const gHigh = st.gone.find(g => g.floor === "고"), g23 = st.gone.find(g => g.floor === "23");
  gHigh.status = "실거래 확인"; gHigh.trade = { ...deal };   // what the old order did
  T.matchTrades(st, [deal]);
  assert.equal(g23.status, "실거래 확인");
  assert.equal(gHigh.status, "거래 추정");
  T.matchTrades(st, [deal]);   // stable: nothing new the second time
  assert.equal(st.events.filter(e => e.type === "trade").length, 1);
});

test("a flat taken down and put up again and again stays one row", () => {
  const st = T.emptyState();
  const other = art("2", { flrInfo: "5/25" });
  let t = t0;
  T.ingest(st, "111", t, [art("1", { bildNm: "216동", flrInfo: "7/25" }), other]);
  for (let round = 0; round < 3; round++) {
    t += 2 * D; T.ingest(st, "111", t, [other]);
    t += 1 * D; T.ingest(st, "111", t, [other]);          // gone
    t += 3 * D; T.ingest(st, "111", t, [art("1" + round, { bildNm: "216동", flrInfo: "7/25" }), other]);   // back
  }
  t += 2 * D; T.ingest(st, "111", t, [other]);
  t += 1 * D; T.ingest(st, "111", t, [other]);            // gone once more
  assert.equal(st.gone.length, 1);
  assert.equal(st.gone[0].status, "거래 추정");
  assert.equal(st.gone[0].relists, 3);
  // rows an earlier version left: merged into one
  const old = T.emptyState();
  for (let i = 0; i < 4; i++) old.gone.push({ unit: "u", cx: "111", firstSeen: t0 + i * D, lastSeen: t0 + (i + 1) * D, firstPrice: 100000 + i, lastPrice: 100000, status: i < 3 ? "재등록" : "거래 추정" });
  T.mergeRelists(old);
  assert.equal(old.gone.length, 1);
  assert.equal(old.gone[0].relists, 3);
  assert.equal(old.gone[0].firstSeen, t0);
  assert.equal(old.gone[0].firstPrice, 100000);
});
