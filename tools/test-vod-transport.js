// Offline VOD transport: run the real bar and D-pad handlers using a small DOM fixture.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
let passed = 0;
function test(name, fn) { fn(); passed++; console.log("ok - " + name); }
class Node {
    constructor(tag = "div", cls = "") {
        this.tag = tag; this.className = cls; this.style = {}; this.children = []; this.offsetWidth = 1728;
        this.classList = {
            contains: c => this.className.split(" ").includes(c),
            add: c => { if (!this.classList.contains(c)) this.className += " " + c; },
            remove: c => { this.className = this.className.split(" ").filter(x => x !== c).join(" "); },
            toggle: (c, on) => this.classList[on ? "add" : "remove"](c)
        };
    }
    get firstChild() { return this.children[0]; }
    setAttribute(k, v) { this[k] = v; }
    set innerHTML(s) {
        this.html = s; this.children = [];
        const stack = [this];
        for (const m of s.matchAll(/<(\/?)([\w-]+)([^>]*)>|([^<]+)/g)) {
            if (m[4]) { if (stack.length > 1) { const n = stack[stack.length - 1]; n.html = (n.html || "") + m[4]; } continue; }
            if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
            const cls = /class=['"]([^'"]*)['"]/.exec(m[3]);
            const node = new Node(m[2], cls ? cls[1] : "");
            node.parentNode = stack[stack.length - 1]; node.parentNode.children.push(node);
            if (!/\/$/.test(m[3])) stack.push(node);
        }
    }
    get innerHTML() { return this.html || ""; }
    querySelectorAll(sel) {
        const parts = sel.split(" ");
        const matches = (n, p) => p[0] === "." ? n.classList.contains(p.slice(1)) : n.tag === p;
        const out = [];
        const walk = n => n.children.forEach(c => {
            if (matches(c, parts[parts.length - 1])) {
                let a = c.parentNode, i = parts.length - 2;
                for (; a && i >= 0; a = a.parentNode) if (matches(a, parts[i])) i--;
                if (i < 0) out.push(c);
            }
            walk(c);
        });
        walk(this); return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0]; }
}
const source = fs.readFileSync(path.join(__dirname, "../app/js/osd.js"), "utf8");
const injected = source.replace(/\}\)\(window\);\s*$/, `
    TV.fixture = function (r, b, v) {
        root = r; bar = b; vod = v; mode = "vod"; open = true; zone = "track"; vb = null;
        drawVod(); show();
        return { key: screen.key, ok: screen.ok, draw: drawVod,
            tabs: function () { return vb.tabDefs.map(function (t) { return t.id; }); },
            topCount: function () { return vb.icons.length; },
            bottomCount: function () { return vb.tabs.length; } };
    };
})(window);`);
function fixture(v) {
    let paused = false, toggles = 0, seeks = [], pos = 46;
    const noop = () => {}, K = { LEFT: 1, RIGHT: 2, UP: 3, DOWN: 4, PAUSE: 5, PLAY: 6, PLAYPAUSE: 7 };
    const TV = { t: s => s, esc: s => s, KEY: K, data: {}, icon: k => "[" + k + "]",
        duration: v => String(v), hhmm: () => "01:56", clamp: (v,a,b) => Math.min(b,Math.max(a,v)),
        digit: () => -1, isBack: k => k === 99, sound: { tick: noop, edge: noop },
        player: { state: () => paused ? "PAUSED" : "PLAYING", duration: () => 6000, position: () => pos,
            toggle: () => { paused = !paused; toggles++; return !paused; },
            pause: () => { paused = true; }, resume: () => { paused = false; },
            seekTo: s => { seeks.push(s); pos = s; } }
    };
    vm.runInNewContext(injected, { window: { TV }, setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop });
    const root = new Node(), bar = new Node(), api = TV.fixture(root, bar, { title: "Movie", ...v });
    return { api, K, bar, play: () => bar.querySelector(".pv__play"), focused: () => bar.querySelector(".is-focused"),
        toggles: () => toggles, seeks };
}
test("movie has left play/pause and right Start Over, separate from upper icons", () => {
    const f = fixture({});
    assert.deepEqual(Array.from(f.api.tabs()), ["play", "restart"]);
    assert.equal(f.api.topCount(), 4); assert.equal(f.api.bottomCount(), 2);
    assert.match(f.bar.innerHTML, /pv__tabs[^]*pv__play[^]*Start Over/);
    assert.equal(f.bar.querySelector(".pv__pp"), undefined);
});
test("Down focuses Play/Pause, OK toggles and stays focused, icon follows playback", () => {
    const f = fixture({});
    assert.equal(f.play().innerHTML, "[pause]");
    f.api.key(f.K.DOWN); assert.equal(f.focused(), f.play());
    f.api.ok(); assert.equal(f.toggles(), 1); assert.equal(f.play().innerHTML, "[play]");
    assert.equal(f.focused(), f.play());
    f.api.ok(); assert.equal(f.toggles(), 2); assert.equal(f.play().innerHTML, "[pause]");
});
test("Right reaches Start Over; OK seeks to zero; Up returns to upper controls via timeline", () => {
    const f = fixture({});
    f.api.key(f.K.DOWN); f.api.key(f.K.RIGHT);
    assert.equal(f.focused().classList.contains("pv__tab"), true);
    f.api.ok(); assert.deepEqual(f.seeks, [0]); assert.equal(f.toggles(), 0);
    f.api.key(f.K.UP); assert.equal(f.focused().classList.contains("pv__btn"), true);
    assert.notEqual(f.focused(), f.play());
});
test("physical Pause and Play update the displayed icon", () => {
    const f = fixture({});
    f.api.key(f.K.PAUSE); assert.equal(f.play().innerHTML, "[play]");
    f.api.key(f.K.PLAY); assert.equal(f.play().innerHTML, "[pause]");
});
test("episodes keep Previous and Next and single-episode titles still have Play/Pause", () => {
    const f = fixture({ ep: {}, prev: {}, next: {} });
    assert.deepEqual(Array.from(f.api.tabs()), ["play","prev","next"]);
    f.api.key(f.K.DOWN); assert.equal(f.focused(), f.play());
    f.api.key(f.K.RIGHT); assert.equal(f.focused().innerHTML, "Previous Episode");
    f.api.key(f.K.RIGHT); assert.equal(f.focused().innerHTML, "Next Episode");
    const g = fixture({ep: {}});
    assert.deepEqual(Array.from(g.api.tabs()), ["play"]);
    g.api.key(g.K.DOWN); g.api.ok(); assert.equal(g.toggles(), 1);
});
console.log(passed + "/" + passed + " VOD transport regressions passed");
