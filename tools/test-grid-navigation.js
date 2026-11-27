// Exercise the real shared grid, including scrolling and visible focus.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
class Node {
    constructor() {
        this.style = {}; this.children = []; this.classes = new Set();
        this.classList = {
            add: k => this.classes.add(k), remove: k => this.classes.delete(k),
            contains: k => this.classes.has(k),
            toggle: (k,on) => on ? this.classes.add(k) : this.classes.delete(k)
        };
    }
    appendChild(n) { this.children.push(n); n.parentNode = this; }
    removeChild(n) { this.children.splice(this.children.indexOf(n),1); }
    set innerHTML(s) { this.children = []; }
}
let ticks = 0;
const TV = { $: () => null, hhmm: () => "", el: () => new Node(), t: s => s, clamp: (n,a,b) => Math.min(b,Math.max(a,n)),
    uncalm() {}, calm() {}, lift() {}, sound: { tick: () => ticks++ } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../app/js/ui.js"),"utf8"), {window:{TV,navigator:{},addEventListener() {}},setInterval() {},requestAnimationFrame() { return 1; },cancelAnimationFrame() {}});
function grid(n, wrapRows = true, cols = 7) {
    const changes = [], g = new TV.Grid({ clip: new Node(), cols, wrapRows, cw:256, ch:444, viewH:820,
        make: () => new Node(), onFocus: i => changes.push(i) });
    g.set(Array.from({length:n},(_,i) => ({id:i})),0); g.setActive(true);
    return {g,changes};
}
let passed = 0;
function test(name,fn) { fn(); passed++; console.log("ok - " + name); }
test("Right crosses row boundary, updates actual focus and scrolls", () => {
    const {g,changes} = grid(20);
    g.focus(6); const old = g.cardAt(6), before = ticks;
    assert.equal(g.move("right"),true);
    assert.equal(g.index,7); assert.equal(g.current().id,7);
    assert.equal(changes.at(-1),7); assert.equal(ticks,before+1);
    assert.equal(old.classList.contains("is-focused"),false);
    assert.equal(g.cardAt(7).classList.contains("is-focused"),true);
    assert.ok(g.scroll > 0);
    assert.equal(g.cardAt(7).style.left,"0px");
});
test("Left reverses the wrap and returns to the previous row", () => {
    const {g} = grid(20); g.focus(7);
    assert.equal(g.move("left"),true); assert.equal(g.index,6);
    assert.equal(g.cardAt(6).classList.contains("is-focused"),true); assert.equal(g.scroll,0);
});
test("Last partial row stops on the final available title", () => {
    const {g} = grid(9); g.focus(6);
    assert.equal(g.move("right"),true); assert.equal(g.index,7);
    assert.equal(g.move("right"),true); assert.equal(g.index,8);
    const before = ticks; assert.equal(g.move("right"),false); assert.equal(g.index,8); assert.equal(ticks,before);
});
test("Full last row stops at the final title and first item stops on Left", () => {
    const {g} = grid(14); g.focus(13);
    assert.equal(g.move("right"),false); assert.equal(g.index,13);
    g.focus(0); assert.equal(g.move("left"),false); assert.equal(g.index,0);
});
test("Up and Down retain column and short-row clamping", () => {
    const {g} = grid(9); g.focus(5);
    assert.equal(g.move("up"),false); assert.equal(g.move("down"),true); assert.equal(g.index,8);
    assert.equal(g.move("down"),false); assert.equal(g.move("up"),true); assert.equal(g.index,1);
});
test("An empty or single-title grid does not pretend to move", () => {
    for (const n of [0,1]) { const {g} = grid(n); const before = ticks;
        for (const dir of ["left","right","up","down"]) assert.equal(g.move(dir),false);
        assert.equal(ticks,before); assert.equal(g.index,0);
    }
});
test("Other grids keep the original behavior unless they opt in", () => {
    const {g} = grid(20,false); g.focus(6);
    assert.equal(g.move("right"),false); assert.equal(g.index,6);
    g.focus(7); assert.equal(g.move("left"),false); assert.equal(g.index,7);
});
test("Both VOD screens share the grid configured for row wrapping", () => {
    const s = fs.readFileSync(path.join(__dirname,"../app/js/vod.js"),"utf8");
    assert.match(s,/new TV\.Grid\(\{[^\n]*wrapRows: true/);
    assert.match(s,/make\("movies"/); assert.match(s,/make\("series"/);
});
console.log(passed + "/" + passed + " grid navigation regressions passed");
