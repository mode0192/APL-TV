#!/usr/bin/env node
"use strict";
/* Offline artwork regressions. Run the real app modules with controlled image/network
   completion so broken providers and late decodes are reproducible without TV hardware. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = process.env.APL_TEST_ROOT || path.join(__dirname, "..");
const tests = [];
function test(name, run) { tests.push({ name, run }); }
function plain(value) { return JSON.parse(JSON.stringify(value)); }
function deferred() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }

function browser() {
    let now = 1800000000000, nextTimer = 0;
    const timers = new Map(), requests = [], saved = {}, ids = {};
    class Node {
        constructor(tag) {
            this.tagName = tag.toUpperCase(); this.nodeName = this.tagName; this.nodeType = 1;
            this.children = []; this.parentNode = null; this.style = { setProperty(k,v) { this[k] = v; } }; this.className = "";
            this.scrollHeight = 1; this.offsetTop = this.offsetLeft = 0; this.offsetWidth = 300; this.offsetHeight = 180;
            this.classList = {
                contains: k => this.className.split(/\s+/).includes(k),
                add: k => { if (!this.classList.contains(k)) this.className = (this.className + " " + k).trim(); },
                remove: k => { this.className = this.className.split(/\s+/).filter(x => x !== k).join(" "); },
                toggle: (k, on) => { if (on === undefined) on = !this.classList.contains(k); this.classList[on ? "add" : "remove"](k); return on; }
            };
        }
        set innerHTML(value) { this.children.forEach(x => { x.parentNode = null; }); this.children = []; this.html = value; }
        get innerHTML() { return this.html || ""; }
        get firstChild() { return this.children[0] || null; }
        get offsetParent() { return this.parentNode; }
        get isConnected() { return document.body.contains(this); }
        appendChild(n) { if (n.parentNode) n.parentNode.removeChild(n); this.children.push(n); n.parentNode = this; return n; }
        insertBefore(n, before) { if (!before) return this.appendChild(n); if (n.parentNode) n.parentNode.removeChild(n); this.children.splice(this.children.indexOf(before), 0, n); n.parentNode = this; return n; }
        removeChild(n) { const i = this.children.indexOf(n); if (i >= 0) this.children.splice(i, 1); n.parentNode = null; return n; }
        replaceChild(n, old) { this.insertBefore(n, old); this.removeChild(old); }
        contains(n) { return this === n || this.children.some(c => c.contains(n)); }
        querySelectorAll(selector) { const out = []; const matches = n => selector[0] === "." ? n.classList.contains(selector.slice(1)) : n.tagName.toLowerCase() === selector; function walk(n) { n.children.forEach(c => { if (matches(c)) out.push(c); walk(c); }); } walk(this); return out; }
        querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
        setAttribute(k, v) { this[k] = v; }
        addEventListener() {}
        getContext() { return { drawImage() {} }; }
    }
    const document = { body: new Node("body"), documentElement: new Node("html"), createElement: tag => new Node(tag), addEventListener() {}, hidden: false };
    document.documentElement.appendChild(document.body);
    document.getElementById = id => {
        if (!ids[id]) { ids[id] = new Node("div"); ids[id].id = id; document.body.appendChild(ids[id]); }
        return ids[id];
    };
    function timeout(fn, ms) { const id = ++nextTimer; timers.set(id, { fn, at: now + (ms || 0) }); return id; }
    function run(ms = 0) {
        const until = now + ms; let steps = 0;
        for (;;) {
            const due = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
            if (!due.length) break;
            assert(++steps < 1000, "timer loop");
            const [id, t] = due[0]; now = t.at; timers.delete(id); t.fn();
        }
        now = until;
    }
    class Image extends Node {
        constructor() { super("img"); this.naturalWidth = this.width = 1280; this.naturalHeight = this.height = 720; }
        set src(url) { this.url = url; if (url) requests.push({ url, image: this }); }
        get src() { return this.url; }
        load(w = 1280, h = 720) { this.completed = true; this.naturalWidth = this.width = w; this.naturalHeight = this.height = h; if (this.onload) this.onload(); }
        error() { this.completed = true; if (this.onerror) this.onerror(); }
    }
    class Clock extends Date { static now() { return now; } }
    const TV = { t: s => s, lang: "en", locale: "en-US" };
    const context = vm.createContext({ TV, document, navigator: {}, localStorage: { getItem: k => saved[k] || null, setItem: (k, v) => { saved[k] = v; }, removeItem: k => { delete saved[k]; } },
        console: { log() {} }, Image, Date: Clock, Promise, URL, setTimeout: timeout, clearTimeout: id => timers.delete(id), setInterval() {}, clearInterval() {},
        requestAnimationFrame: fn => timeout(fn, 16), cancelAnimationFrame: id => timers.delete(id), addEventListener() {}, TV_KEYS: { tmdb: "fixture-key" } });
    context.window = context;
    function load(file) { vm.runInContext(fs.readFileSync(path.join(root, "app/js", file), "utf8"), context, { filename: file }); }
    load("core.js");
    TV.later = fn => timeout(fn, 0); TV.calm = (fn, ms) => timeout(fn, ms); TV.uncalm = id => timers.delete(id); TV.lift = () => {};
    TV.log = () => {}; TV.pushNav = () => {}; TV.popNav = () => {};
    TV.Nav = function () { this.index = 0; this.setTiles = (tiles, index) => { this.index = index; }; this.refocus = this.blur = () => {}; };
    function last(url) { const r = requests.filter(x => x.url === url).pop(); assert(r, "image was requested: " + url); return r.image; }
    async function settle(ms = 0) { run(ms); for (let i = 0; i < 15; i++) { await Promise.resolve(); run(); } }
    return { TV, context, document, load, run, settle, requests, last, timers, clock: ms => { now += ms; } };
}

test("normalizes provider URL strings, arrays and objects without losing signed queries", () => {
    const { TV } = browser(), url = "https://images.test/landscape?token=a%2Fb&width=1280";
    assert.equal(TV.imageUrl(["h", "", null, { url: "  " + url + "  " }]), url);
    assert.equal(TV.imageUrl({ src: "//images.test/still.jpg" }), "https://images.test/still.jpg");
    assert.equal(TV.imageUrl("h"), ""); assert.equal(TV.imageUrl({ nope: url }), "");
    assert.deepEqual(plain(TV.imageUrls([url, [url, { file_path: "/local.jpg" }]])), [url, "/local.jpg"]);
});

test("image loader tries broken, tiny and portrait candidates before a valid landscape", () => {
    const h = browser(), urls = ["broken", "tiny", "portrait", "good"].map(x => "https://images.test/" + x);
    let got = "", errors = 0;
    h.TV.loadImage(urls, { minAspect: 1.3, onload: (im, url) => { got = url; }, onerror: () => errors++ });
    h.last(urls[0]).error(); h.last(urls[1]).load(1, 1); h.last(urls[2]).load(500, 750); h.last(urls[3]).load();
    assert.equal(got, urls[3]); assert.equal(errors, 0);
    h.run(60000); assert.equal(got, urls[3]); assert.equal(errors, 0);
});

test("deduplicates resized candidates and reports exhaustion exactly once", () => {
    const h = browser(); let errors = 0;
    h.TV.loadImage(["https://image.tmdb.org/t/p/original/a.jpg", "https://image.tmdb.org/t/p/w500/a.jpg"], { size: "w1280", onerror: () => errors++ });
    h.last("https://image.tmdb.org/t/p/w1280/a.jpg").error(); h.run(60000);
    assert.equal(h.requests.length, 1); assert.equal(errors, 1);
});

test("timeout fallback cannot be overwritten by a late decode", async () => {
    const h = browser(), decode = deferred(); let got = "";
    const a = "https://images.test/a", b = "https://images.test/b";
    h.TV.loadImage([a, b], { timeout: 50, onload: (im, url) => { got = url; } });
    h.last(a).decode = () => decode.promise; h.last(a).load(); h.run(50); h.last(b).load();
    decode.resolve(); await h.settle(); assert.equal(got, b);
});

test("cancel and page-current guards suppress stale loads and further fallbacks", async () => {
    const h = browser(), decode = deferred(), url = "https://images.test/old"; let calls = 0;
    const cancel = h.TV.loadImage(url, { onload: () => calls++, onerror: () => calls++ });
    const old = h.last(url); old.decode = () => decode.promise; old.load(); cancel(); decode.resolve(); await h.settle();
    let current = true;
    h.TV.loadImage([url, "https://images.test/next"], { current: () => current, onload: () => calls++, onerror: () => calls++ });
    current = false; h.last(url).error(); h.run(60000);
    assert.equal(calls, 0); assert.equal(h.requests.length, 2);
});

function uiBrowser() {
    const h = browser(), TV = h.TV;
    TV.data = { resumeOf: () => null, watched: () => false, catOf: () => ({}), inMyList: () => false, sourceOf: () => null, versionKey: it => it.id, onChange: () => {} };
    TV.meta = { enabled: () => true, want: (it, cb) => cb(null), known: () => null, lookup: () => Promise.resolve(null), certBadge: () => "", imdbBadge: () => "", fmt: n => String(n), certs: () => Promise.resolve(null), similar: () => Promise.resolve([]), season: () => Promise.resolve(null) };
    h.load("ui.js"); return h;
}

test("wide card continues from broken provider and metadata landscapes to the metadata poster", async () => {
    const h = uiBrowser(), TV = h.TV;
    const a = "https://images.test/episode", b = "https://images.test/backdrop", c = "https://images.test/meta", poster = "https://images.test/poster";
    const m = { backdrop: c, backdrops: [c], poster, posters: [poster] };
    TV.meta.known = () => m; TV.meta.want = (it, cb) => cb(m); TV.meta.lookup = () => Promise.resolve(m);
    const card = TV.card.wide({ kind: "movie", title: "Test", backdrop: b }, { image: a }); h.document.body.appendChild(card); card._art();
    // Advance every attempted landscape, irrespective of metadata arriving before or after the provider.
    for (let i = 0; i < 12 && !card.querySelector(".card__img"); i++) {
        const r = h.requests[h.requests.length - 1]; assert(r, "fallback request");
        if (r.url === poster) r.image.load(500, 750); else r.image.error();
        await h.settle();
    }
    assert.equal(card.querySelector(".card__img").src, poster);
});

test("global background clears failed artwork and permits retry", async () => {
    const h = uiBrowser(), TV = h.TV, a = "https://images.test/a", b = "https://images.test/b";
    TV.bg(a); await h.settle(400); h.last(a).load(); await h.settle(400);
    assert(h.document.getElementById("bgImgA").classList.contains("is-on") || h.document.getElementById("bgImgB").classList.contains("is-on"));
    TV.bg(b); await h.settle(400); h.last(b).error(); await h.settle(400);
    ["bgImgA", "bgImgB"].forEach(id => assert(!h.document.getElementById(id).classList.contains("is-on")));
    TV.bg(b); await h.settle(400); assert.equal(h.requests.filter(r => r.url === b).length, 2);
});

test("a small provider landscape upgrades to sharp metadata while failed upgrades preserve it", async () => {
    for (const succeeds of [true, false]) {
        const h = uiBrowser(), result = deferred(), provider = "https://images.test/preview", sharp = "https://images.test/sharp";
        h.TV.meta.lookup = () => result.promise;
        const card = h.TV.card.wide({ kind: "movie", title: "Title", backdrop: provider }); h.document.body.appendChild(card); card._art();
        h.last(provider).load(160, 90); await h.settle(); assert.equal(card.querySelector(".card__img").src, provider);
        result.resolve({ backdrops: [sharp], backdrop: sharp }); await h.settle();
        if (succeeds) h.last(sharp).load(1280, 720); else h.last(sharp).error();
        await h.settle(); assert.equal(card.querySelector(".card__img").src, succeeds ? sharp : provider);
    }
});

test("known landscapes precede the provider thumbnail while an explicit episode image keeps priority", async () => {
    for (const explicit of [false, true]) {
        const h = uiBrowser(), provider = "https://images.test/preview", sharp = "https://images.test/sharp", episode = "https://images.test/episode";
        const m = { backdrops: [sharp], backdrop: sharp }; h.TV.meta.known = () => m; h.TV.meta.lookup = () => Promise.resolve(m);
        const card = h.TV.card.wide({ kind: "series", title: "Title", backdrop: provider }, explicit ? { image: episode } : {});
        h.document.body.appendChild(card); card._art();
        const expected = explicit ? episode : sharp; assert.equal(h.requests[0].url, expected);
        h.last(expected).load(640, 360); await h.settle(); assert.equal(card.querySelector(".card__img").src, expected);
    }
});

test("Live/Guide clearing defeats an already decoded background's queued paint", async () => {
    for (const screen of ["in-live", "in-guide"]) {
        const h = uiBrowser(), TV = h.TV, url = "https://images.test/a";
        TV.bg(url); await h.settle(400); h.last(url).load();
        h.document.body.classList.add(screen); TV.clearBg(); await h.settle(2000);
        ["bgImgA", "bgImgB"].forEach(id => assert(!h.document.getElementById(id).classList.contains("is-on")));
        TV.bg(url); await h.settle(400); assert.equal(h.requests.length, 1);
    }
});

function metaBrowser(seed) {
    const h = browser(), TV = h.TV, saved = Object.assign({}, seed), calls = [];
    const state = { searches: [], responses: {}, season: { episodes: [{ episode_number: 1, name: "Episode", still_path: "/still.jpg", runtime: 44 }] } };
    h.load("smart.js");
    TV.idb = { get: k => Promise.resolve(saved[k]), set: (k, v) => { saved[k] = plain(v); return Promise.resolve(true); } };
    TV.fetchJSON = url => {
        calls.push(url); const p = new URL(url).pathname.replace("/3", "");
        if (p.startsWith("/search/")) return Promise.resolve({ results: state.searches });
        if (p.includes("/season/")) return Promise.resolve(state.season);
        const m = p.match(/^\/(movie|tv)\/(\d+)$/);
        assert(m, "only fixture metadata requests: " + p);
        return Promise.resolve(state.responses[p] || { id: +m[2], title: "Exact title", overview: "Plot", poster_path: "/poster.jpg", backdrop_path: "/backdrop.jpg" });
    };
    h.load("meta.js"); return Object.assign(h, { saved, calls, state });
}
const want = (h, item, id) => new Promise(resolve => h.TV.meta.want(item, resolve, id));

test("metadata honors explicit, provider and reference IDs without ambiguous name search", async () => {
    const h = metaBrowser(), it = { kind: "movie", name: "Unmatchable label", tmdb: "88", _ref: { id: 99 } };
    assert.equal((await h.TV.meta.lookup(it, "77")).tmdbId, 77);
    assert.equal((await h.TV.meta.lookup(it)).tmdbId, 88);
    it.tmdb = "invalid"; assert.equal((await h.TV.meta.lookup(it)).tmdbId, 99);
    it.tmdb = " 00088 "; assert.equal((await want(h, it)).tmdbId, 88);
    assert.equal(h.TV.meta.known(it, 77).tmdbId, 77);
    assert.equal(h.calls.length, 3); assert(!h.calls.some(u => u.includes("/search/")));
});

test("a later authoritative ID recovers from a cached title miss", async () => {
    const h = metaBrowser(), it = { kind: "series", name: "New title" };
    assert.equal(await h.TV.meta.lookup(it), null);
    it.tmdb = "550"; assert.equal((await want(h, it)).tmdbId, 550);
    assert.equal(h.TV.meta.known(it).tmdbId, 550);
    assert(h.calls.some(u => u.includes("/tv/550?")));
});

test("negative metadata caches expire in memory and after restarting the app", async () => {
    const h = metaBrowser(), it = { kind: "movie", name: "New title" };
    assert.equal(await h.TV.meta.lookup(it), null); const saved = plain(h.saved), n = h.calls.length;
    h.clock(1800000); assert.equal(await want(h, it), null); assert.equal(h.calls.length, n);
    h.clock(1800001); h.state.searches = [{ id: 550, title: "New title", vote_count: 20 }];
    assert.equal((await want(h, it)).tmdbId, 550);
    const fresh = metaBrowser(saved); fresh.clock(1800000);
    assert.equal(await fresh.TV.meta.lookup(it), null); assert.equal(fresh.calls.length, 0);
    const expired = metaBrowser(saved); expired.clock(3600001); expired.state.searches = h.state.searches;
    assert.equal((await expired.TV.meta.lookup(it)).tmdbId, 550);
});

test("metadata cache isolates same-title IDs, media kinds and languages", async () => {
    const h = metaBrowser(), a = { kind: "movie", name: "Same title", tmdb: "10" }, b = { kind: "movie", name: "Same title", tmdb: "11" };
    assert.deepEqual((await Promise.all([h.TV.meta.lookup(a), h.TV.meta.lookup(b)])).map(m => m.tmdbId), [10, 11]);
    assert.equal(h.TV.meta.known(a).tmdbId, 10);
    h.TV.locale = "fr-FR"; h.TV.lang = "fr"; assert.equal(h.TV.meta.known(a), null);
    await h.TV.meta.lookup(a); await h.TV.meta.lookup({ kind: "series", name: a.name, tmdb: "10" });
    assert.equal(h.calls.length, 4); assert(h.calls[2].includes("language=fr-FR")); assert(h.calls[3].includes("/tv/10?"));
});

test("metadata selects sharp landscape alternatives and keeps a suitable primary first", async () => {
    const h = metaBrowser();
    h.state.responses["/movie/10"] = { id: 10, title: "Title", overview: "Plot", backdrop_path: "/small.jpg", images: {
        backdrops: [{ file_path: "/small.jpg", width: 300, height: 169 }, { file_path: "/portrait.jpg", width: 1000, height: 1500 }, { file_path: "/tiny.jpg", width: 30, height: 20 },
            { file_path: "/sharp.jpg", width: 1920, height: 1080 }, { file_path: "/sharp.jpg", width: 1920, height: 1080 }, { file_path: "/large.jpg", width: 3840, height: 2160 }, { file_path: "/four.jpg", width: 1920, height: 1080 }, { file_path: "/five.jpg", width: 1920, height: 1080 }],
        posters: [{ file_path: "/wrong-wide.jpg", width: 1920, height: 1080 }, { file_path: "/poster.jpg", width: 1000, height: 1500 }] } };
    const m = await h.TV.meta.lookup({ kind: "movie", name: "Title", tmdb: 10 });
    assert(m.backdrop.endsWith("/large.jpg")); assert.equal(m.backdrops.length, 4); assert.equal(new Set(m.backdrops).size, 4);
    assert(!m.backdrops.some(u => /portrait|tiny|small/.test(u))); assert.equal(m.posters.length, 1); assert(m.poster.endsWith("/poster.jpg"));
    h.state.responses["/movie/11"] = { id: 11, title: "Title", overview: "Plot", backdrop_path: "/selected.jpg", images: {
        backdrops: [{ file_path: "/selected.jpg", width: 1920, height: 1080 }, { file_path: "/larger.jpg", width: 3840, height: 2160 }], posters: [{ file_path: "/available.jpg", width: 1000, height: 1500 }] } };
    const selected = await h.TV.meta.lookup({ kind: "movie", tmdb: 11 });
    assert(selected.backdrop.endsWith("/selected.jpg")); assert(selected.poster.endsWith("/available.jpg"));
});

test("old episode cache refreshes to supported high-resolution stills", async () => {
    const h = metaBrowser({ "season:10:1:en": { at: 1800000000000, eps: { 1: { still: "https://image.tmdb.org/t/p/w500/stale.jpg" } } } });
    const s = await h.TV.meta.season(10, 1);
    assert.equal(s.eps[1].still, "https://image.tmdb.org/t/p/original/still.jpg"); assert.equal(s.eps[1].runtime, 44);
    const n = h.calls.length; await h.TV.meta.season(10, 1); assert.equal(h.calls.length, n);
});

test("provider catalogs and old saved rows preserve artwork and parent TMDb identity", async () => {
    const h = browser(), TV = h.TV; h.load("smart.js");
    const src = { id: "test", type: "xtream", name: "Fixture", server: "https://provider.test", user: "fixture", pass: "fixture" };
    TV.load = (key, fallback) => key === "sources" ? [src] : fallback;
    const answers = { "": { user_info: { auth: 1, status: "active" } }, get_live_categories: [], get_live_streams: [],
        get_vod_categories: [{ category_id: 1, category_name: "Movies" }], get_series_categories: [{ category_id: 2, category_name: "Series" }],
        get_vod_streams: [{ stream_id: 1, name: "Film", category_id: 1, stream_icon: { url: "https://images.test/poster.jpg" }, backdrop_path: ["h", "", "https://images.test/movie.jpg"], tmdb: "0", tmdb_id: "456" }],
        get_series: [{ series_id: 3, name: "Show", category_id: 2, cover: "https://images.test/poster.jpg", backdrop_path: "https://images.test/show.jpg", tmdb: "789" }],
        get_series_info: { episodes: { "1": [{ id: 31, season: 1, episode_num: 1, info: { movie_image: [], cover_big: { url: "https://images.test/episode.jpg" }, tmdb_id: "999" } }] }, info: {} } };
    TV.fetchJSON = url => { const action = new URL(url).searchParams.get("action") || ""; assert(action in answers); return Promise.resolve(answers[action]); };
    h.load("data.js"); const cat = await TV.data.loadSource(src, () => {});
    assert.equal(cat.movies.items[0].backdrop, "https://images.test/movie.jpg"); assert.equal(cat.movies.items[0].tmdb, "456");
    assert.equal(cat.series.items[0].backdrop, "https://images.test/show.jpg");
    for (const kind of ["movies", "series"]) {
        const restored = TV.data.unpack(TV.data.pack(cat[kind], kind, src.id), kind, src.id).items[0], item = cat[kind].items[0];
        assert.equal(restored.poster, item.poster); assert.equal(restored.backdrop, item.backdrop); assert.equal(restored.tmdb, item.tmdb);
    }
    const eps = await TV.data.seriesInfo(cat.series.items[0]); assert.equal(eps.seasons["1"][0].image, "https://images.test/episode.jpg");
    assert.equal(eps.seasons["1"][0].tmdb, "999"); assert.equal(cat.series.items[0].tmdb, "789");
    const old = { packed: 2, cats: [{ id: "test:1" }], dirs: ["https://images.test/"], rows: [["m8", 8, null, "Legacy", null, null, "0|legacy.jpg", 0, null, null, "mp4", true]] };
    const restored = TV.data.unpack(old, "movies", "test"); assert.equal(restored.items[0].srvDone, true); assert.equal(restored.items[0].poster, "https://images.test/legacy.jpg");
    assert.deepEqual(plain(TV.data.pack(restored, "movies", "test")), old);
});

function detailBrowser() {
    const h = uiBrowser(), TV = h.TV;
    TV.data.vodInfo = () => Promise.resolve(null); TV.data.seriesInfo = () => Promise.resolve(null);
    h.load("detail.js"); return h;
}

test("detail navigation prevents late loads and queued paints from replacing the current movie", async () => {
    const h = detailBrowser(), TV = h.TV, a = "https://images.test/a", b = "https://images.test/b";
    TV.detail.open({ id: "a", kind: "movie", name: "A", backdrop: a });
    const late = h.last(a);
    TV.detail.open({ id: "b", kind: "movie", name: "B", backdrop: b }); h.last(b).load(); await h.settle();
    late.load(); await h.settle();
    const bg = h.document.getElementById("detail").querySelector(".detail__bg"); assert.equal(bg.querySelector(".artwork-backdrop-img")?.src, b);
    TV.detail.open({ id: "a", kind: "movie", name: "A", backdrop: a });
    const decode = deferred(); h.last(a).decode = () => decode.promise; h.last(a).load();
    TV.detail.open({ id: "b", kind: "movie", name: "B", backdrop: b }); h.last(b).load(); await h.settle();
    decode.resolve(); await h.settle();
    assert.equal(bg.querySelector(".artwork-backdrop-img")?.src, b);
    TV.detail.open({ id: "a", kind: "movie", name: "A", backdrop: a }); h.last(a).load();
    TV.detail.open({ id: "b", kind: "movie", name: "B", backdrop: b }); await h.settle(); assert.notEqual(bg.querySelector(".artwork-backdrop-img")?.src, a);
});

test("movie and series details use provider backdrop strings and refresh broken catalog images", async () => {
    for (const kind of ["movie", "series"]) {
        const h = detailBrowser(), TV = h.TV, url = "https://images.test/provider-" + kind, it = { id: kind, kind, name: "Title", backdrop: "h" };
        const info = () => Promise.resolve({ info: Object.assign({ backdrop_path: url }, kind === "movie" ? { tmdb_id: "12bad", tmdb: "550" } : { tmdb: "12bad", tmdb_id: "550" }), seasons: {} });
        TV.data.vodInfo = TV.data.seriesInfo = info;
        TV.detail.open(it); await h.settle(); h.last(url).load(); await h.settle();
        assert.equal(h.document.getElementById("detail").querySelector(".detail__bg").querySelector(".artwork-backdrop-img")?.src, url);
        assert.equal(+it.tmdb, 550);
    }
});

async function finishImage(h, url, width, height) {
    for (let i = 0; i < 12; i++) {
        const pending = h.requests.filter(r => r.url === url && !r.image.completed);
        if (!pending.length) return;
        pending.forEach(r => r.image.load(width, height)); await h.settle();
    }
    assert.fail("repeated image requests did not settle");
}

test("a broken detail landscape falls through to a clear, fitted poster without a canvas", async () => {
    const h = detailBrowser(), TV = h.TV, bad = "https://images.test/broken", poster = "https://images.test/poster";
    TV.detail.open({ id: "a", kind: "movie", name: "A", backdrop: bad, poster }); h.last(bad).error(); await finishImage(h, poster, 500, 750);
    const bg = h.document.getElementById("detail").querySelector(".detail__bg");
    assert.equal(bg.querySelector(".artwork-backdrop-img")?.src, poster); assert.equal(bg.querySelector(".artwork-backdrop-img")?.style.objectFit, "contain"); assert.equal(bg.querySelector(".artwork-backdrop-img")?.style.objectPosition, "right center");
    assert.equal(bg.querySelector("canvas"), null);
});

test("series posters stay sharp at a bounded size in normal and Light Mode", async () => {
    for (const small of [false, true]) {
        const h = detailBrowser(), TV = h.TV; TV.SMALL = small;
        const poster = "https://image.tmdb.org/t/p/original/portrait.jpg", wideCheck = poster.replace("/original/", "/w780/");
        TV.detail.open({ id: "series", kind: "series", name: "كائنات", poster });
        await finishImage(h, wideCheck, 780, 1170);
        const fitted = poster.replace("/original/", small ? "/w342/" : "/w780/");
        h.last(fitted); await finishImage(h, fitted, small ? 342 : 780, small ? 513 : 1170);
        const bg = h.document.getElementById("detail").querySelector(".detail__bg");
        assert.equal(bg.querySelector(".artwork-backdrop-img")?.src, fitted); assert.equal(bg.querySelector(".artwork-backdrop-img")?.style.objectFit, "contain"); assert.equal(bg.querySelector("canvas"), null);
        assert(!h.requests.some(r => /\/original\/|\/w1280\//.test(r.url)));
    }
});

test("a wide provider cover wins over valid metadata and provider portraits", async () => {
    const h = detailBrowser(), TV = h.TV, portrait = "https://images.test/portrait", wide = "https://images.test/screenshot", metaPoster = "https://images.test/meta-poster";
    TV.meta.lookup = () => Promise.resolve({ poster: metaPoster, posters: [metaPoster] });
    TV.data.seriesInfo = () => Promise.resolve({ info: { cover_big: portrait, cover: wide }, seasons: {} });
    TV.detail.open({ id: "series", kind: "series", name: "Series", poster: portrait }); await h.settle();
    await finishImage(h, portrait, 780, 1170); h.last(wide).load(1280, 720); await h.settle();
    const bg = h.document.getElementById("detail").querySelector(".detail__bg");
    assert.equal(bg.querySelector(".artwork-backdrop-img")?.src, wide); assert.equal(bg.querySelector(".artwork-backdrop-img")?.style.objectFit, "cover"); assert.equal(bg.querySelector(".artwork-backdrop-img")?.style.objectPosition, "center");
    assert(!h.requests.some(r => r.url === metaPoster)); assert.equal(bg.querySelector("canvas"), null);
});

test("a landscape screenshot stored as the catalog poster remains a sharp full background", async () => {
    const h = detailBrowser(), url = "https://images.test/stalker-screenshot";
    h.TV.detail.open({ id: "series", kind: "series", name: "Series", poster: url }); await h.settle();
    h.last(url).load(1920, 1080); await h.settle();
    const bg = h.document.getElementById("detail").querySelector(".detail__bg");
    assert.equal(bg.querySelector(".artwork-backdrop-img")?.src, url); assert.equal(bg.querySelector(".artwork-backdrop-img")?.style.objectFit, "cover"); assert.equal(bg.querySelector("canvas"), null);
});

test("late landscape metadata replaces a fitted poster and failed upgrades preserve it", async () => {
    for (const succeeds of [true, false]) {
        const h = detailBrowser(), TV = h.TV, metadata = deferred(), poster = "https://images.test/portrait", landscape = "https://images.test/landscape";
        TV.meta.lookup = () => metadata.promise;
        TV.detail.open({ id: "series", kind: "series", name: "Series", poster }); await h.settle(); await finishImage(h, poster, 780, 1170);
        const bg = h.document.getElementById("detail").querySelector(".detail__bg"); assert.equal(bg.querySelector(".artwork-backdrop-img")?.style.objectFit, "contain");
        metadata.resolve({ tmdbId: 550, backdrop: landscape, backdrops: [landscape] }); await h.settle();
        if (succeeds) h.last(landscape).load(); else h.last(landscape).error();
        await h.settle();
        assert.equal(bg.querySelector(".artwork-backdrop-img")?.src, succeeds ? landscape : poster);
        assert.equal(bg.querySelector(".artwork-backdrop-img")?.style.objectFit, succeeds ? "cover" : "contain"); assert.equal(bg.querySelector(".artwork-backdrop-img")?.style.objectPosition, succeeds ? "center" : "right center");
    }
});

test("a prior title's queued poster cannot change the next title's image or sizing", async () => {
    const h = detailBrowser(), TV = h.TV, poster = "https://images.test/portrait", landscape = "https://images.test/next";
    TV.detail.open({ id: "old", kind: "series", name: "Old", poster }); await h.settle();
    h.last(poster).load(780, 1170); h.last(poster).load(780, 1170);
    TV.detail.open({ id: "new", kind: "movie", name: "New", backdrop: landscape }); h.last(landscape).load(); await h.settle();
    const bg = h.document.getElementById("detail").querySelector(".detail__bg");
    assert.equal(bg.querySelector(".artwork-backdrop-img")?.src, landscape); assert.equal(bg.querySelector(".artwork-backdrop-img")?.style.objectFit, "cover"); assert.equal(bg.querySelector(".artwork-backdrop-img")?.style.objectPosition, "center");
});

test("episode stills override low-quality provider images and use the Light Mode size", async () => {
    for (const small of [false, true]) {
        const h = detailBrowser(), TV = h.TV; TV.SMALL = small;
        const ep = { id: "e1", season: 1, episode: 1, image: "https://images.test/low-quality" }, still = "https://image.tmdb.org/t/p/original/still.jpg";
        const m = { tmdbId: 550 };
        TV.meta.lookup = () => Promise.resolve(m);
        TV.meta.season = () => Promise.resolve({ eps: { 1: { name: "Episode", still } } });
        TV.data.seriesInfo = () => Promise.resolve({ info: { tmdb_id: "550" }, seasons: { "1": [ep] } });
        TV.detail.open({ id: "series", kind: "series", name: "Series" }); await h.settle(); await h.settle(20);
        assert.equal(ep._still, still);
        const url = still.replace("/original/", small ? "/w300/" : "/original/"); h.last(url).load(1280, 720); await h.settle();
        const art = h.document.getElementById("detail").querySelector(".ep__art"); assert.equal(art.querySelector(".artwork-episode-img")?.src, url);
    }
});

test("broken episode stills and landscapes continue to the poster fallback", async () => {
    const h = detailBrowser(), TV = h.TV, ep = { id: "e1", season: 1, episode: 1, image: "https://images.test/broken-ep" }, poster = "https://images.test/poster";
    TV.data.seriesInfo = () => Promise.resolve({ info: {}, seasons: { "1": [ep] } });
    TV.detail.open({ id: "series", kind: "series", name: "Series", poster }); await h.settle(); await h.settle(20);
    h.last(ep.image).error(); h.last(poster).load(500, 750); await h.settle();
    assert.equal(h.document.getElementById("detail").querySelector(".ep__art").querySelector(".artwork-episode-img")?.src, poster);
});


test("loaded posters appear without waiting for the remote or explicit decode", () => {
    const h = uiBrowser(), TV = h.TV, url = "https://images.test/moving";
    TV.later = () => {}; // held remote: the idle queue never runs
    const c = TV.card.poster({ id: "one", kind: "movie", title: "One", poster: url });
    h.document.body.appendChild(c); c._art();
    let decoded = false;
    h.last(url).decode = () => { decoded = true; return new Promise(() => {}); };
    h.last(url).load(342, 513);
    assert.equal(c.querySelector(".card__img").src, url);
    assert.equal(decoded, false);
});

test("grid keeps nearby loaded cards and prepares adjacent rows while scrolling", () => {
    const h = uiBrowser(), TV = h.TV;
    const items = Array.from({length: 210}, (_,i) => ({ id: String(i), kind: "movie", title: "Title " + i, poster: "https://images.test/grid/" + i }));
    const clip = h.document.createElement("div"); h.document.body.appendChild(clip);
    const g = new TV.Grid({ clip, cols: 7, cw: 256, ch: 444, viewH: 820, make: TV.card.poster });
    g.set(items,0); const first = g.cardAt(0); h.last(items[0].poster).load(342,513);
    TV.keyAt = h.context.Date.now(); h.run(120);
    assert(g.cardAt(14), "next row prepared before idle");
    g.focus(28); h.run(100); g.focus(0);
    assert.equal(g.cardAt(0),first);
    assert.equal(first.querySelector(".card__img").src,items[0].poster);
    assert.equal(h.requests.filter(r => r.url === items[0].poster).length,1);
    for (let i = 7; i < 200; i += 7) { g.focus(i); TV.keyAt = h.context.Date.now(); h.run(16); }
    assert(Object.keys(g.cards).length <= 77, "bounded live cards");
    assert(!g.cardAt(0), "distant titles are released");
});

test("grid releases unfinished artwork and queued metadata outside the retained window", () => {
    const h = uiBrowser(), TV = h.TV; let canceled = 0, late;
    TV.meta.want = (it, cb) => { if (it.id === "0") late = cb; return () => { canceled++; }; };
    const items = Array.from({length: 140}, (_,i) => ({ id: String(i), kind: "movie", title: "Title " + i, poster: "https://images.test/prune/" + i }));
    const clip = h.document.createElement("div"); h.document.body.appendChild(clip);
    const g = new TV.Grid({ clip, cols: 7, cw: 256, ch: 444, viewH: 820, make: TV.card.poster });
    g.set(items,0);
    const old = g.cardAt(0), image = h.last(items[0].poster);
    g.focus(100); assert(canceled > 0); assert.equal(image.src,"");
    image.load(342,513); late({ poster: "https://images.test/late" }); h.run(30);
    assert(!old.querySelector(".card__img"));
    assert(!h.requests.some(r => r.url === "https://images.test/late"));
    const count = h.requests.length; g.stopSpare(); h.run(100);
    assert.equal(h.requests.length,count);
});

test("Light Mode retains a smaller grid window", () => {
    const h = uiBrowser(), TV = h.TV; TV.SMALL = true;
    const items = Array.from({length: 140}, (_,i) => ({id:String(i),kind:"series",title:"Title",poster:"https://images.test/light/"+i}));
    const g = new TV.Grid({clip:h.document.createElement("div"),cols:7,ch:444,viewH:820,make:TV.card.poster});
    g.set(items,0);
    for(let i=7;i<140;i+=7){ g.focus(i); h.run(60); assert(Object.keys(g.cards).length<=49); }
});

test("updating watched state preserves the loaded poster element", () => {
    const h = uiBrowser(), TV = h.TV, url = "https://images.test/watched";
    const clip = h.document.createElement("div"); h.document.body.appendChild(clip);
    const g = new TV.Grid({ clip, make: TV.card.poster });
    g.set([{id:"one",kind:"movie",title:"One",poster:url}],0);
    h.last(url).load(342,513); const c = g.cardAt(0), im = c.querySelector(".card__img");
    TV.data.watched = () => true; g.refreshCard(0);
    assert.equal(g.cardAt(0),c); assert.equal(c.querySelector(".card__img"),im);
    assert(c.querySelector(".card__seen"));
    assert.equal(h.requests.filter(r=>r.url===url).length,1);
});

test("missing-artwork jobs take priority and cancelled metadata does not fetch or paint", async () => {
    const h = metaBrowser(), callbacks=[];
    const item = i => ({kind:"movie",name:"Title "+i,tmdb:i});
    for(let i=1;i<=4;i++) h.TV.meta.want(item(i),()=>callbacks.push(i));
    h.TV.meta.want(item(5),()=>callbacks.push(5));
    const cancel = h.TV.meta.want(item(6),()=>callbacks.push(6));
    h.TV.meta.want(item(7),()=>callbacks.push(7),undefined,true);
    h.TV.meta.want(item(8),()=>callbacks.push(8));
    cancel();
    await h.settle();
    const ids=h.calls.map(url=>Number(new URL(url).pathname.split("/").pop()));
    assert.equal(ids[4],7);
    assert(!ids.includes(6)); assert(!callbacks.includes(6));
    assert(ids.includes(8));
});

test("search keeps matching artwork when refining or confirming a query", () => {
    const h = uiBrowser(), TV = h.TV;
    const a = {id:"a",kind:"movie",title:"Alpha",poster:"https://images.test/a-search"};
    const b = {id:"b",kind:"movie",title:"Beta",poster:"https://images.test/b-search"};
    const c = {id:"c",kind:"movie",title:"Gamma",poster:"https://images.test/c-search"};
    let scans = 0, keyboard;
    TV.data.search = q => { scans++; return {live:[], movies:q==="al"?[a,b]:[c,a], series:[]}; };
    TV.epg = {ensure() {}}; TV.shell = {focusOn:()=> "view"};
    TV.editText = o => { keyboard = o; };
    h.load("search.js"); TV.views.search.show(); TV.search.ask("al");
    const root = TV.$("v-search"), old = root.querySelectorAll(".card--poster")[0];
    h.last(a.poster).load(342,513); const image = old.querySelector(".card__img");
    assert(image);
    TV.views.search.enter(); TV.views.search.ok(); keyboard.onInput("alp"); h.run(280);
    const cards = root.querySelectorAll(".card--poster");
    assert.equal(cards[1],old); assert.equal(cards[1].querySelector(".card__img"),image);
    assert.equal(h.requests.filter(r=>r.url===a.poster).length,1);
    assert.equal(h.last(b.poster).src,"");
    const before = scans; keyboard.onDone("alp"); h.run(300); assert.equal(scans,before);
});



test("channel logos use the loaded image directly, keep fallbacks and retry after failure", () => {
    const h = uiBrowser(), TV = h.TV, node = TV.el("div"), a = "https://images.test/logo-a", b = "https://images.test/logo-b";
    const c = { name:"Channel", logo:[a,b] };
    TV.logoBox(node,c);
    h.last(a).error(); h.last(b).load(120,80);
    const image = node.querySelector(".artwork-logo-img");
    assert.equal(image,h.last(b)); assert.equal(image.src,b);
    TV.logoBox(node,c); assert.equal(node.querySelector(".artwork-logo-img"),image);
    assert.equal(h.requests.length,2);
    let state;
    const fail = {name:"Other",logo:"https://images.test/offline"};
    TV.logoBox(node,fail,ok=>state=ok); h.last(fail.logo).error(); assert.equal(state,false);
    TV.logoBox(node,fail,ok=>state=ok); assert.equal(h.requests.length,3);
    h.clock(30001); TV.logoBox(node,fail,ok=>state=ok);
    h.last(fail.logo).load(120,80); assert.equal(state,true);
});

test("channel logo replacement cancels the previous request and rejects late images", () => {
    const h = uiBrowser(), TV = h.TV, node=TV.el("div"), a="https://images.test/old-logo", b="https://images.test/new-logo";
    TV.logoBox(node,{name:"A",logo:a}); const old=h.last(a);
    TV.logoBox(node,{name:"B",logo:b}); assert.equal(old.src,"");
    old.load(100,100); assert(!node.querySelector(".artwork-logo-img"));
    h.last(b).load(100,100); assert.equal(node.querySelector(".artwork-logo-img").src,b);
});

test("live channel window prepares and retains actual neighboring logo elements", () => {
    const h=uiBrowser(),TV=h.TV,items=Array.from({length:90},(_,i)=>({name:"Channel "+i,logo:"https://images.test/live/"+i}));
    TV.sound={tick(){}};
    const list=new TV.HList({clip:TV.el("div"),step:336,viewW:1728,render:(ch,i,reuse)=>{
        const c=TV.el("div"), logo=reuse||TV.el("div"); TV.logoBox(logo,ch); c.appendChild(logo);return c;
    }});
    list.set(items,0); const old=list.cards[0]; h.last(items[0].logo).load(100,100);
    const image=old.querySelector(".artwork-logo-img");
    TV.keyAt=h.context.Date.now(); h.run(80); assert(list.cards[7]);
    list.focus(5);list.focus(0);assert.equal(list.cards[0],old);
    list.refresh();assert.equal(list.cards[0].querySelector(".artwork-logo-img"),image);
    assert.equal(h.requests.filter(r=>r.url===items[0].logo).length,1);
    for(let i=1;i<90;i++){list.focus(i);h.run(16);}
    assert(Object.keys(list.cards).length<=19);
});

test("guide row changes and EPG refresh keep the loaded logo element", () => {
    const h=uiBrowser(),TV=h.TV,channels=Array.from({length:25},(_,i)=>({id:String(i),num:i+1,name:"Channel "+i,logo:"https://images.test/guide/"+i}));
    let update;
    Object.assign(TV.data,{catalog:()=>({live:{chans:channels},epg:[1]}),sources:()=>[{}],channelsIn:()=>channels});
    TV.epg={range:()=>[],ensure(){},onUpdate:fn=>update=fn};
    TV.shell={focusOn:()=> "view"};TV.osd={isOpen:()=>false};TV.multiview={isOpen:()=>false};
    TV.sound={tick(){},edge(){}};TV.KEY={UP:38,DOWN:40,LEFT:37,RIGHT:39};
    h.load("guide.js");TV.views.guide.show();
    const root=TV.$("v-guide"), logo=root.querySelector(".grow__logo"); h.last(channels[0].logo).load(100,100);
    const image=logo.querySelector(".artwork-logo-img");
    TV.views.guide.key(TV.KEY.DOWN);update();
    assert.equal(root.querySelector(".grow__logo"),logo);
    assert.equal(logo.querySelector(".artwork-logo-img"),image);
    assert.equal(h.requests.filter(r=>r.url===channels[0].logo).length,1);
});

test("deferred Home rows do not request posters before the row is approached", () => {
    const h=uiBrowser(),TV=h.TV, item={id:"defer",kind:"movie",title:"Movie",poster:"https://images.test/defer"};
    const row=new TV.Strip({items:[item],make:TV.card.poster,deferArt:true});
    assert.equal(h.requests.length,0);
    row.setArtVisible(true); assert.equal(h.requests.length,1);
    h.last(item.poster).load(342,513);const im=row.cards[0].querySelector(".card__img");
    row.setArtVisible(false);row.setArtVisible(true);
    assert.equal(row.cards[0].querySelector(".card__img"),im); assert.equal(h.requests.length,1);
});

test("title logos keep their decoded element and cannot paint into a newer title", () => {
    const h=uiBrowser(),TV=h.TV,state={},wrap=TV.el("div"),t1=TV.el("div"),a="https://images.test/title";
    wrap.appendChild(t1); TV.titleLogo(state,t1,a,"title-logo");
    h.last(a).load(500,100);const image=wrap.querySelector(".title-logo");
    const t2=TV.el("div");wrap.appendChild(t2);TV.titleLogo(state,t2,a,"title-logo");
    assert.equal(wrap.querySelector(".title-logo"),image);assert.equal(h.requests.length,1);
    const t3=TV.el("div"),b="https://images.test/old-title",c="https://images.test/new-title";
    wrap.appendChild(t3);TV.titleLogo(state,t3,b,"title-logo");const old=h.last(b);
    TV.cancelTitleLogo(state);TV.titleLogo(state,t3,c,"title-logo");old.load(500,100);
    assert.equal(t3.parentNode,wrap);h.last(c).load(500,100);assert.equal(t3.parentNode,null);
});

test("episode metadata redraw keeps the same loaded thumbnail and upgrades without blanking", async () => {
    const h=detailBrowser(),TV=h.TV, provider="https://images.test/episode-provider", still="https://image.tmdb.org/t/p/original/episode-new.jpg";
    const episode={id:"e1",season:1,episode:1,image:provider}, season=deferred(), cert=deferred();
    TV.meta.lookup=()=>Promise.resolve({tmdbId:550});
    TV.meta.season=()=>season.promise;TV.meta.certs=()=>cert.promise;
    TV.data.seriesInfo=()=>Promise.resolve({info:{tmdb_id:550},seasons:{"1":[episode]}});
    TV.detail.open({id:"series",kind:"series",name:"Series"});await h.settle();await h.settle(20);
    h.last(provider).load(600,340);const root=TV.$("detail"),art=root.querySelector(".ep__art"),image=art.querySelector(".artwork-episode-img");
    assert(image);
    cert.resolve({});await h.settle();await h.settle(20);
    assert.equal(root.querySelector(".ep__art"),art); assert.equal(art.querySelector(".artwork-episode-img"),image);
    assert.equal(h.requests.filter(r=>r.url===provider).length,1);
    season.resolve({eps:{1:{name:"Name",still}}});await h.settle();await h.settle(20);
    assert.equal(art.querySelector(".artwork-episode-img"),image);
    h.last(still).load(); assert.equal(art.querySelector(".artwork-episode-img").src,still);
});

test("person photo upgrade preserves a usable photo and rejects stale responses", () => {
    const h=uiBrowser(),TV=h.TV,node=TV.el("div"),a="https://images.test/person-a",b="https://images.test/person-b";
    TV.photoBox(node,a,"Person","w185");h.last(a).load(185,278);const image=node.querySelector(".artwork-person-img");
    TV.photoBox(node,b,"Person","h632");assert.equal(node.querySelector(".artwork-person-img"),image);
    h.last(b).error();assert.equal(node.querySelector(".artwork-person-img"),image);
    TV.cancelPhoto(node);
});

test("a known search poster displays without waiting for an extra metadata lookup", () => {
    const h=uiBrowser(),TV=h.TV,url="https://image.tmdb.org/t/p/w342/search.jpg";
    TV.meta.want=()=>()=>{};
    const c=TV.card.poster({id:"x",kind:"movie",title:"Title",_ref:{poster:url}});
    c._art();h.last(url).load(342,513);assert.equal(c.querySelector(".card__img").src,url);
});

async function main() {
    let failed = 0;
    for (const t of tests) {
        try { await t.run(); console.log("ok - " + t.name); }
        catch (e) { failed++; console.error("FAIL - " + t.name + "\n" + e.stack); }
    }
    console.log((tests.length - failed) + "/" + tests.length + " artwork regressions passed");
    if (failed) process.exitCode = 1;
}
main();
