// Exercise the real Live TV view and the shell's Return/Back dispatch.
// Only the starting view state, TV DOM and playback preferences are mocked.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
function source(name) { return fs.readFileSync(path.join(__dirname,"../app/js",name+".js"),"utf8"); }
function node(tag,cls,html) {
    const classes = new Set((cls || "").split(/\s+/).filter(Boolean));
    return { tag, textContent: html || "", style: {}, children: [], offsetLeft: 0, offsetWidth: 200,
        classList: { add: k => classes.add(k), remove: k => classes.delete(k), contains: k => classes.has(k),
            toggle: (k,on) => on ? classes.add(k) : classes.delete(k) },
        appendChild(c) { this.children.push(c); }
    };
}
const K = {LEFT:37,UP:38,RIGHT:39,DOWN:40,RETURN:10009,ESC:27,BACKSPACE:8,CH_UP:427,CH_DOWN:428};
const liveSource = source("live").replace(/\}\)\(window\);\s*$/, `
    TV.liveFixture = function (list, selectedZone, empty) {
        cards = list; zone = selectedZone; visible = true;
        // The independent Return branch also runs on the original Live TV UI.
        if (typeof emptyMode !== "undefined") emptyMode = empty;
        catIndex = 3; if (typeof chipIndex !== "undefined") chipIndex = 0;
        cats = [{id:"pick"},{id:"fav"},{id:"recent"},{id:"provider"}];
        chipStrip = TV.el("div"); chipEls = cats.map(function () { return TV.el("div"); });
        cards.setActive(!empty && zone === "cards"); paintChips();
        return { category: function () { return cats[catIndex].id; },
                 zone: function () { return zone; }, chips: chipEls };
    };
})(window);`);
const shellSource = source("app").split("    /* ---------- opened by another app")[0] + `
    TV.shellFixture = function () {
        buildTabs(); current = "live"; tabIndex = 1; focusOn = "view"; paintTabs(); return tabEls;
    };
})(window);`;
function fixture(index,zone="cards",empty=false) {
    const elements = new Map(), noop = () => {};
    const TV = { t:s=>s, esc:s=>s, el:node, icon:s=>s, KEY:K,
        $: id => { if(!elements.has(id)) elements.set(id,node("div")); return elements.get(id); },
        data:{onChange:noop}, epg:{onUpdate:noop}, player:{}, pref:()=>false, setPref:noop, lift:noop,
        isBack:k=>[K.RETURN,K.ESC,K.BACKSPACE].includes(k), digit:()=>-1, sound:{tick:noop,edge:noop} };
    const sandbox = {window:{TV}, document:{querySelectorAll:()=>[]},setInterval:noop,clearTimeout:noop,setTimeout:noop};
    vm.runInNewContext(liveSource,sandbox);
    vm.runInNewContext(shellSource,sandbox);
    const list = { index, scroll:index*336, active:false, moves:0, items:empty?[]:Array.from({length:80},(_,i)=>({id:"ch"+i})),
        setActive(on){this.active=on;}, focus(i){this.index=i;this.scroll=i*336;this.moves++;}, current(){return this.items[this.index];},
        move(d){this.focus(this.index+d);return true;} };
    const tabs = TV.shellFixture(), view = TV.liveFixture(list,zone,empty);
    return { TV, list, view, tabs, back:k=>TV.shell.screen.key(k), ok:()=>TV.shell.screen.ok() };
}
let passed=0;
function test(name,fn){fn();passed++;console.log("ok - "+name);}
for (const code of [K.RETURN,K.ESC,K.BACKSPACE]) test("Back key "+code+" moves focus to the Live TV tab without resetting channel selection",()=>{
    const f=fixture(37), before=f.list.scroll;
    f.back(code);
    assert.equal(f.TV.shell.focusOn(),"tabs");assert.equal(f.TV.shell.current(),"live");
    assert(f.tabs[1].classList.contains("is-focused"));assert.equal(f.list.active,false);
    assert.equal(f.list.index,37);assert.equal(f.list.scroll,before);assert.equal(f.list.moves,0);
    assert.equal(f.view.category(),"provider");
    f.ok();assert.equal(f.TV.shell.focusOn(),"view");assert.equal(f.list.active,true);assert.equal(f.list.index,37);
});
test("Back from category chips returns directly to the tab",()=>{
    const f=fixture(23,"chips"); f.back(K.RETURN);
    assert.equal(f.TV.shell.focusOn(),"tabs");assert.equal(f.list.index,23);assert.equal(f.view.category(),"provider");
    assert(f.view.chips.every(c=>!c.classList.contains("is-focused")));
});
test("Back from first channel or an empty Live TV page returns to the tab",()=>{
    for(const empty of [false,true]){const f=fixture(0,"cards",empty);f.back(K.RETURN);assert.equal(f.TV.shell.focusOn(),"tabs");assert.equal(f.list.moves,0);}
});
test("Down from the tabs preserves the installed Down-entry behavior and the same channel",()=>{
    const f=fixture(19);f.back(K.RETURN);f.TV.shell.screen.key(K.DOWN);
    // The separate tab-down-filter-navigation feature changes Down to enter
    // the chips. The standalone Return fix must not depend on that feature.
    if (source("app").includes('toView("down")')) {
        assert.equal(f.view.zone(),"chips");assert.equal(f.list.active,false);
        f.TV.shell.screen.key(K.DOWN);
    }
    assert.equal(f.view.zone(),"cards");assert.equal(f.list.active,true);assert.equal(f.list.index,19);
});
console.log(passed+"/"+passed+" Live TV Back regressions passed");
