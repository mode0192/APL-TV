// Verify the real shell's tab filtering and the actual Settings toggle handler.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = name => fs.readFileSync(path.join(__dirname,"../app/js",name+".js"),"utf8");
function node(text="") {
    const classes=new Set();
    return {text,children:[],style:{},classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k),toggle:(k,on)=>on?classes.add(k):classes.delete(k)},
        appendChild(c){this.children.push(c);},set innerHTML(s){this.children=[];}};
}
const core=source("core"),app=source("app"),settings=source("settings");
const defaults=core.slice(core.indexOf("    var DEFAULTS ="),core.indexOf("    var prefs ="));
const prefCode=core.slice(core.indexOf("    TV.pref ="),core.indexOf("    TV.onPref ="));
const toggle=settings.slice(settings.indexOf("    function toggleRow("),settings.indexOf("    function typeLabel("));
const rowSource=settings.split("\n").find(l=>l.includes('toggleRow(T("Guide Tab"), "guideTab"'));
assert(rowSource);
function setup(saved={},small=false){
    const elements=new Map(),events=[],noop=()=>{};
    const TV={SMALL:small,t:s=>s,esc:s=>s,icon:s=>s,el:(tag,cls,text)=>node(text),
        $:id=>{if(!elements.has(id))elements.set(id,node());return elements.get(id);},
        data:{onChange:noop},save:(k,v)=>{saved={...v};},views:{},epg:{clear(){throw Error("Tab toggle must not clear EPG");},loadAll(){throw Error("Tab toggle must not reload EPG");}}};
    for(const id of ["home","live","guide","sports","movies","series","search","settings"])
        TV.views[id]={show:()=>events.push("show "+id),hide:()=>events.push("hide "+id),blur:noop,enter:noop};
    const context=vm.createContext({window:{TV},TV,document:{querySelectorAll:()=>[]},setTimeout:noop,clearTimeout:noop});
    vm.runInContext(defaults+"\nvar prefs = "+JSON.stringify(saved)+"; var prefListeners=[];\n"+prefCode,context);
    const shell=app.split("    /* ---------- opened by another app")[0]+"\n buildTabs();\n})(window);";
    vm.runInContext(shell,context);
    vm.runInContext("var T=TV.t, rows=[]; function redraw(){}\n"+toggle+"\n"+rowSource,context);
    return {TV,row:context.rows[0],tabs:()=>TV.$("tabs").children.map(c=>c.text),events,saved:()=>saved};
}
let passed=0;
function test(name,fn){fn();passed++;console.log("ok - "+name);}
test("Guide is shown by default on existing and fresh installations",()=>{
    const f=setup();assert.equal(f.TV.pref("guideTab"),true);assert(f.tabs().includes("Guide"));assert.equal(f.row.value,"On");
});
test("Settings switch hides Guide immediately and preserves Settings focus and EPG",()=>{
    const f=setup({tvGuide:true});f.TV.shell.go("settings",true);
    f.row.run();assert(!f.tabs().includes("Guide"));assert(f.tabs().includes("Sports"));
    assert.equal(f.TV.pref("tvGuide"),true);assert.equal(f.TV.shell.current(),"settings");assert.equal(f.TV.shell.focusOn(),"view");
    assert.equal(f.saved().guideTab,false);assert.equal(f.events.includes("hide settings"),false);
    f.row.run();assert(f.tabs().includes("Guide"));assert.equal(f.TV.pref("guideTab"),true);
});
test("Hidden preference persists on restart and Sports remains independent",()=>{
    const a=setup({sportsTab:false});a.row.run();const b=setup(a.saved());
    assert(!b.tabs().includes("Guide"));assert(!b.tabs().includes("Sports"));assert.equal(b.row.value,"Off");
    b.row.run();assert(b.tabs().includes("Guide"));assert(!b.tabs().includes("Sports"));
});
test("Existing Light Mode guide-data restriction remains unchanged",()=>{
    const f=setup({tvGuide:false},true);assert(!f.tabs().includes("Guide"));
    f.TV.setPref("tvGuide",true);f.TV.shell.retab();assert(f.tabs().includes("Guide"));
    f.row.run();assert(!f.tabs().includes("Guide"));assert.equal(f.TV.pref("tvGuide"),true);
    const normal=setup({tvGuide:false});assert(normal.tabs().includes("Guide"));
});
test("If Guide is removed while current, the shell returns to Home and rejects opening a hidden tab",()=>{
    const f=setup();f.TV.shell.go("guide",true);f.row.run();
    assert.equal(f.TV.shell.current(),"home");assert(f.events.includes("hide guide"));
    f.TV.shell.go("guide",true);assert.equal(f.TV.shell.current(),"home");
});
console.log(passed+"/"+passed+" Guide tab regressions passed");
