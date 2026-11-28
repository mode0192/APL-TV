// Exercise the actual shared category picker and menu rendering.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source=name=>fs.readFileSync(path.join(__dirname,"../app/js",name+".js"),"utf8");
function node(tag,cls,html) {
    return {tag,cls,html:html||"",children:[],classList:{add(){},remove(){}},
        appendChild(c){this.children.push(c);},set innerHTML(s){this.children=[];this.html=s;}};
}
function setup(cats, prefs={}) {
    const root=node("div"),panel=node("div");root.firstChild=panel;
    let last,nav;
    const D={catalog:()=>({live:{cats},movies:{cats},series:{cats}}),catNameHidden:()=>false,groupLabel:()=> "مجموعات عربية"};
    const TV={pref:k=>prefs[k],$:()=>root,icon:()=>"<svg></svg>",Nav:function(o){nav=o;this.setTiles=(tiles,i)=>{o.focused=i;};},pushNav(){},popNav(){}};
    const esc=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
    const context=vm.createContext({TV,D,el:node,esc,T:s=>s});
    const ui=source("ui"),live=source("live"),a=ui.indexOf("    TV.menu ="),b=ui.indexOf("    /* ---------- alert ---------- */",a);
    assert(a>=0&&b>a);
    vm.runInContext(ui.slice(a,b),context);
    const menu=TV.menu;TV.menu=(title,items)=>{last={title,items};return menu(title,items);};
    const i=live.indexOf("    function pickCategory("),j=live.indexOf("\n    }",i);
    assert(i>=0&&j>i);
    vm.runInContext(live.slice(i,j+6),context);
    return {TV,pick:context.pickCategory,last:()=>last,nav:()=>nav,rows:()=>panel.children.find(e=>e.cls==="menu__list").children};
}
let passed=0;function test(name,fn){fn();passed++;console.log("ok - "+name);}
const samples=["English News","قنوات الأخبار","AR | قنوات الأخبار","أفلام 4K - Netflix","Netflix | مسلسلات عربية 2026"];
function counted(html,name,count){
    assert(html.includes("<span class='menu__label menu__label--counted' dir='ltr'>"));
    assert(html.includes("<bdi class='menu__name' dir='auto'>"+name+"</bdi><span class='menu__count' dir='ltr'>· "+count+"</span>"));
}
for(const kind of ["live","movies","series"])test(kind+" categories keep name and count separate regardless of language",()=>{
    const cats=samples.map((name,i)=>({id:"p:"+i,name,count:101+i}));
    const f=setup(cats);let selected;
    f.pick("p:2",c=>selected=c,[],kind);
    f.last().items.forEach((r,i)=>{assert.equal(r.label,cats[i].name);assert.equal(r.labelCount,cats[i].count);counted(f.rows()[i].html,cats[i].name,cats[i].count);});
    assert.equal(f.nav().focused,2);assert(f.rows()[2].html.includes("menu__check"));
    f.nav().onSelect(2);assert.equal(selected,cats[2]);
});
test("Tags and provider text remain escaped and counts remain outside the name",()=>{
    const f=setup([{id:"p",tag:"EG",name:"عربي <test> & 4K",count:500}]);
    f.pick(null,()=>{},[],"live");
    counted(f.rows()[0].html,"EG · عربي &lt;test&gt; &amp; 4K",500);
    assert(!f.rows()[0].html.includes("<test>"));
});
test("Country/group rows and nested category rows use the same isolated count rendering",()=>{
    const cats=Array.from({length:41},(_,i)=>({id:"p:"+i,name:"قنوات "+i,count:123,grp:"eg"}));
    const f=setup(cats);f.pick("p:20",()=>{},[],"live");
    counted(f.rows()[0].html,"مجموعات عربية",41);
    f.nav().onSelect(0);counted(f.rows()[20].html,"قنوات 20",123);
});
test("Uncounted entries and unrelated menu items keep their original appearance",()=>{
    const f=setup([{id:"p",name:"Category",count:1}]);
    f.pick(null,()=>{},[{id:"all",name:"All Channels"}],"live");
    assert.equal(f.rows()[0].html,"<span class='menu__label'>All Channels</span>");
    f.TV.menu("Other",[{label:"Settings"},{label:"A & B",check:true}]);
    assert.equal(f.rows()[0].html,"<span class='menu__label'>Settings</span>");
    assert(f.rows()[1].html.startsWith("<span class='menu__label'>A &amp; B</span>"));
});
test("Long names can shrink but the isolated count cannot",()=>{
    const css=fs.readFileSync(path.join(__dirname,"../app/css/tv.css"),"utf8");
    assert.match(css,/\.menu__label--counted\s*\{[^}]*display:\s*flex;[^}]*direction:\s*ltr;/);
    assert.match(css,/\.menu__name\s*\{[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/);
    assert.match(css,/\.menu__count\s*\{[^}]*flex:\s*none;/);
});
console.log(passed+"/"+passed+" category count direction regressions passed");
