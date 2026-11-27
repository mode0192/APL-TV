// Offline tests: the real player API, with fake AVPlay and HTML video backends.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "../app/js/player.js"), "utf8");
let passed = 0;
function setup(native, initial) {
    let pref = initial, rect, method, opens = 0;
    const noop = () => {};
    const video = { style: {}, addEventListener: noop, removeAttribute: noop, play: noop };
    const av = {
        getState: () => "NONE", close: noop, open: () => opens++,
        setListener: noop, setDisplayRect: (...r) => { rect = r; },
        setDisplayMethod: m => { method = m; }, setBufferingParam: noop,
        prepareAsync: noop
    };
    const TV = { t: s => s, pref: () => pref, setPref: (k,v) => { pref = v; },
        onPref: noop, load: (k,d) => d, log: noop, ANDROID: native };
    const window = { TV, webapis: native ? { avplay: av } : undefined };
    const document = { addEventListener: noop, createElement: () => video,
        body: { classList: { toggle: noop }, firstChild: {}, insertBefore: noop } };
    vm.runInNewContext(source, { window, document, setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop });
    const player = TV.player;
    player.play("https://example.invalid/movie.mp4", {});
    return { player, frame: () => native ? rect : ["left","top","width","height"].map(k => parseFloat(video.style[k])),
        mode: () => native ? method : video.style.objectFit, opens: () => opens };
}
for (const native of [true,false]) {
    const p = setup(native, "auto");
    assert.equal(p.player.pictureMode(), "fit"); passed++;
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
        assert.equal(p.player.pictureMode(),mode); passed++;
    }
    p.player.setPicture("4:3");
    p.player.setRect([100,50,800,450]);
    assert.deepEqual(p.frame(),[200,50,600,450]); passed++;
    p.player.setPicture("fill");
    assert.deepEqual(p.frame(),[100,50,800,450]); passed++;
    p.player.setPicture("constructor");
    assert.equal(p.player.pictureMode(),"fit");
    assert.equal(p.mode(),fit); passed++;
    p.player.setPicture("2.35:1");
    p.player.play("https://example.invalid/next.mp4",{});
    assert.deepEqual(p.frame(),[0,132,1920,817]); passed++;
    if (native) { assert.equal(p.opens(),2); passed++; }
}
console.log(passed + "/" + passed + " picture size regressions passed");
