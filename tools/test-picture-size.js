// Offline tests: the real player API, with fake AVPlay and HTML video backends.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "../app/js/player.js"), "utf8");
let passed = 0;
function setup(native, initial) {
    let saved = { pictureMode: initial }, rect, method, opens = 0, listener, resolveMedia;
    const timers = new Map(); let timerId = 0;
    const noop = () => {};
    const video = { style: {}, addEventListener: noop, removeAttribute: noop, play: noop, pause: noop, load: noop };
    const av = {
        getState: () => "NONE", close: noop, open: () => opens++,
        setListener: l => { listener = l; }, setDisplayRect: (...r) => { rect = r; },
        setDisplayMethod: m => { method = m; }, setBufferingParam: noop,
        prepareAsync: noop
    };
    const TV = { t: s => s, pref: k => saved[k], setPref: (k,v) => { saved[k] = v; },
        media: { resolve: () => ({then: fn => { resolveMedia = fn; }}) },
        onPref: noop, load: (k,d) => d, log: noop, ANDROID: native };
    const window = { TV, webapis: native ? { avplay: av } : undefined };
    const document = { addEventListener: noop, createElement: () => video,
        body: { classList: { toggle: noop }, firstChild: {}, insertBefore: noop } };
    vm.runInNewContext(source, { window, document, setTimeout: (fn,ms) => { const id = ++timerId; timers.set(id,{fn,ms}); return id; }, clearTimeout: id => timers.delete(id), setInterval: noop, clearInterval: noop });
    const player = TV.player;
    player.play("https://example.invalid/movie.mp4", {});
    return { player, frame: () => native ? rect : ["left","top","width","height"].map(k => parseFloat(video.style[k])),
        mode: () => native ? method : video.style.objectFit, opens: () => opens, saved,
        resolve: url => resolveMedia(url), retry: () => { listener.oncurrentplaytime(10000); listener.onerror("network"); const t = [...timers.values()].find(t => t.ms === 800); assert.ok(t); t.fn(); } };
}
for (const native of [true,false]) {
    const p = setup(native, "auto");
    assert.equal(p.player.pictureMode(), "fit"); assert.equal(p.player.defaultPictureMode(),"fit"); passed++;
    assert.equal(JSON.stringify(p.player.pictureOptions().map(o => o[1])), JSON.stringify(["Normal","Full","4:3","16:9","2.35:1"])); passed++;
    const fit = native ? "PLAYER_DISPLAY_MODE_LETTER_BOX" : "contain";
    const fill = native ? "PLAYER_DISPLAY_MODE_FULL_SCREEN" : "fill";
    for (const [mode, expected, method] of [
        ["fit",[0,0,1920,1080],fit], ["fill",[0,0,1920,1080],fill],
        ["4:3",[240,0,1440,1080],fill], ["16:9",[0,0,1920,1080],fill],
        ["2.35:1",[0,132,1920,817],fill], ["fit",[0,0,1920,1080],fit]
    ]) {
        p.player.setPicture(mode);
        assert.deepEqual(p.frame(), expected);
        assert.equal(p.mode(), method);
        assert.equal(p.player.pictureMode(),mode); assert.equal(p.saved.pictureDefault,undefined); passed++;
    }
    p.player.setPicture("4:3");
    p.player.setRect([100,50,800,450]);
    assert.deepEqual(p.frame(),[200,50,600,450]); passed++;
    p.player.setPicture("fill");
    assert.deepEqual(p.frame(),[100,50,800,450]); passed++;
    p.player.setPicture("constructor");
    assert.equal(p.player.pictureMode(),"fit");
    assert.equal(p.mode(),fit); passed++;
    // Another title always starts from Settings, not the current override.
    p.player.setPicture("2.35:1");
    p.player.play("https://example.invalid/next.mp4",{});
    assert.deepEqual(p.frame(),[0,0,1920,1080]);
    assert.equal(p.mode(),fit); assert.equal(p.player.pictureMode(),"fit"); passed++;
    if (native) { assert.equal(p.opens(),2); passed++; }

    p.player.setPicture("4:3");
    p.player.stop();
    assert.equal(p.player.pictureMode(),"fit"); passed++;
    p.player.play("https://example.invalid/movie.mp4",{});
    assert.equal(p.mode(),fit); passed++;

    // Only an explicit Settings choice persists, including when a title is open.
    p.player.setDefaultPicture("16:9");
    assert.equal(p.saved.pictureDefault,"16:9"); assert.equal(p.mode(),fill); passed++;
    p.player.setPicture("4:3");
    assert.equal(p.player.defaultPictureMode(),"16:9");
    assert.equal(p.saved.pictureDefault,"16:9"); passed++;
    p.player.setDefaultPicture("fill");
    assert.equal(p.player.pictureMode(),"4:3"); assert.deepEqual(p.frame(),[240,0,1440,1080]); passed++;
    p.player.play("https://example.invalid/another.mp4",{});
    assert.equal(p.player.pictureMode(),"fill"); assert.equal(p.mode(),fill); passed++;

    // Asynchronous provider resolution is still the same playback.
    p.player.play("media:fixture",{});
    p.player.setPicture("2.35:1");
    p.resolve("https://example.invalid/resolved.mp4");
    assert.deepEqual(p.frame(),[0,132,1920,817]); passed++;
    if (native) {
        p.retry(); assert.equal(p.player.pictureMode(),"2.35:1");
        assert.deepEqual(p.frame(),[0,132,1920,817]); passed++;
    }
    // An old global ratio written by a previous build must not leak into new playback.
    const old = setup(native,"4:3");
    assert.equal(old.player.pictureMode(),"fit"); assert.equal(old.mode(),fit);
    assert.equal(old.saved.pictureMode,"4:3"); passed++;
}
console.log(passed + "/" + passed + " picture size regressions passed");
