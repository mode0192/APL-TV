// Exercise the real Home layout model, queued row rendering, and settings actions.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = name => fs.readFileSync(path.join(__dirname,"../app/js",name+".js"),"utf8");
function node(tag,cls,html) {
    const classes=new Set();
    return {className:cls||"",text:html||"",children:[],style:{},parentNode:null,offsetTop:0,
        classList:{toggle(){},remove(c){classes.delete(c);},add(c){classes.add(c);},contains(c){return classes.has(c);}},
        appendChild(n){this.insertBefore(n,null);},
        insertBefore(n,other){if(n.parentNode)n.parentNode.removeChild(n);const i=other?this.children.indexOf(other):this.children.length;this.children.splice(i,0,n);n.parentNode=this;},
        removeChild(n){this.children.splice(this.children.indexOf(n),1);n.parentNode=null;},
        set innerHTML(s){this.children.forEach(c=>c.parentNode=null);this.children=[];}
    };
}
function setup(saved={},small=false){
    let prefs={...saved}, seq=0, menus, pickedKind, redrawIndex, alert;
    const timers=new Map(),requests=[], rowRoots=node("div"), noop=()=>{}, data={
        live:{cats:[{id:"provider:1",name:"News",count:30},{id:"provider:2",name:"Sports",count:30},{id:"provider:3",name:"Music",count:30},{id:"provider:4",name:"Kids",count:30},{id:"provider:5",name:"Local",count:1},{id:"hidden",name:"Hidden",count:30,off:true},{id:"adult",name:"Adult",count:30,adult:true}]},
        movies:{cats:[{id:"provider:1",name:"Action",count:99},{id:"provider:6",name:"Cinema",count:99},{id:"filtered",name:"Filtered",count:99}]},
        series:{cats:[{id:"provider:1",name:"Drama",count:99}]}
    };
    const item=(id,kind="movie")=>({id,kind,title:id});
    const D={catalog:()=>data,sources:()=>[{}],favChannels:()=>[],recentChannels:()=>[item("recent","channel")],continueWatching:()=>[{item:item("resume"),resume:{}}],
        recentlyWatched:()=>[item("watched")],catNameHidden:name=>name==="Filtered",onChange:noop,
        channelsIn:id=>{requests.push("live/"+id);return Array.from({length:60},(_,i)=>item(id+"/"+i,"channel"));},
        itemsIn:(kind,id)=>{requests.push(kind+"/"+id);if(id==="top"||id.startsWith("g:"))return ready[id]?[item(kind+"/"+id)]:[];return Array.from({length:60},(_,i)=>item(kind+"/"+id+"/"+i,kind==="movies"?"movie":"series"));}};
    let ready={};
    const TV={data:D,SMALL:small,t:s=>s,esc:s=>s,el:node,debounce:f=>f,pref:k=>prefs[k],setPref:(k,v)=>{prefs[k]=JSON.parse(JSON.stringify(v));},
        meta:{genres:()=>new Promise(()=>{})},epg:{onUpdate:noop},card:{},views:{},sound:{tick:noop,edge:noop},shell:{focusOn:()=>"tabs"},
        Strip:function(o){this.root=node("div","row",o.title);this.items=o.items;this.current=()=>this.items[0];this.setActive=noop;this.cards=[];},
        alert:o=>{alert=o;},toast:noop,
        live:{pickCategory:(cur,cb,top,kind)=>{pickedKind=kind;cb(data[kind].cats[0]);}}};
    const context=vm.createContext({window:{TV},TV,document:{body:node("body")},setTimeout:f=>{const id=++seq;timers.set(id,f);return id;},clearTimeout:id=>timers.delete(id),setInterval:noop,clearInterval:noop});
    const home=source("home").replace(/\}\)\(window\);\s*$/, `
    TV.homeFixture = {build:function(root){rowsEl=root;buildRows();}, late:function(){appendRows(true);}, names:function(){genreNames.movies28="Action";},
        ids:function(){return strips.map(function(s){return s.opts.rowId;});}, strips:function(){return strips;}, zone:function(i){if(i!==undefined)zone=i;return zone;}};
})(window);`);
    vm.runInContext(home,context);
    const settings=source("settings"), page=settings.slice(settings.indexOf("    function homeRowsPage()"),settings.indexOf("    function themesPage()"));
    vm.runInContext("var T=TV.t; function redraw(i){ TV.recordRedraw(i); }\n"+page,context);
    TV.recordRedraw=i=>redrawIndex=i;
    // Use the real shared popup and navigation methods, not a mock that calls row actions directly.
    const menuRoot=node("div"), panel=node("div"), stack=[];
    menuRoot.firstChild=panel;menuRoot.appendChild(panel);
    TV.$=id=>{assert.equal(id,"menu");return menuRoot;};
    TV.lift=noop;
    TV.pushNav=n=>stack.push(n);
    TV.popNav=n=>{assert.equal(stack.pop(),n);};
    const navSource=source("nav"), navEnd="    TV.Nav = Nav;";
    vm.runInContext(navSource.slice(navSource.indexOf("    function Nav(opts)"),navSource.indexOf(navEnd)+navEnd.length),context);
    const uiSource=source("ui"), menuStart=uiSource.indexOf("    TV.menu = function");
    vm.runInContext("var el=TV.el, esc=TV.esc;\n"+uiSource.slice(menuStart,uiSource.indexOf("    /* ---------- alert",menuStart)),context);
    const realMenu=TV.menu;
    TV.menu=(title,items,o)=>{menus=items;return realMenu(title,items,o);};
    const menuNav=()=>stack.at(-1);
    function select(label){const i=menus.findIndex(r=>r.label===label);assert(i>=0,label);menuNav().focus(i);menuNav().ok();}

    function drain(){let n=0;while(timers.size){if(++n>1000)throw Error("timer loop");const [id,fn]=timers.entries().next().value;timers.delete(id);fn();}}
    return {TV,D,data,requests,ready,root:rowRoots,model:TV.homeRows,fixture:TV.homeFixture,
        render(){TV.homeFixture.build(rowRoots);drain();return Array.from(TV.homeFixture.ids());},drain,
        prefs:()=>prefs,page:()=>vm.runInContext("homeRowsPage()",context),menu:()=>menus,menuNav,select,ok:()=>menuNav().ok(),back:()=>menuNav().onBack(),menuOpen:()=>menuRoot.classList.contains("is-open"),
        pickedKind:()=>pickedKind,redraw:()=>redrawIndex,alert:()=>alert};
}
const ids=f=>Array.from(f.model.list(),r=>r.id);
let passed=0;function test(name,fn){fn();passed++;console.log("ok - "+name);}
test("Untouched default layout retains original row order and auto categories",()=>{
    const f=setup();
    assert.deepEqual(f.render(),["continue","recent-channels","my-list","recent-watched","trending-movies","trending-series","new-movies","new-series","cat:live:provider:1","cat:live:provider:2","cat:live:provider:3","cat:live:provider:4"]);
    assert.equal(f.prefs().homeRows,undefined);
    assert(!ids(f).includes("cat:live:provider:5"));
});
test("Favorites and recent channels are independently configurable after editing",()=>{
    const f=setup();f.D.favChannels=()=>[{id:"fav",kind:"channel"}];
    assert(!f.render().includes("recent-channels"));assert(f.render().includes("favorites"));
    f.model.toggle("recent-channels");assert(f.render().includes("favorites"));assert(f.render().includes("recent-channels"));
    f.model.toggle("favorites");assert(!f.render().includes("favorites"));assert(f.render().includes("recent-channels"));
});
test("Move, hide and restore built-in rows without evaluating hidden row contents",()=>{
    const f=setup();f.model.move("new-movies",-ids(f).indexOf("new-movies"));f.model.toggle("my-list");f.model.toggle("trending-movies");
    f.requests.length=0;const rendered=f.render();assert.equal(rendered[0],"new-movies");assert(!rendered.includes("my-list"));assert(!f.requests.includes("movies/mylist"));assert(!f.requests.includes("movies/trend"));
    f.model.toggle("my-list");assert(f.render().includes("my-list"));
});
test("Add categories for all three media types, deduplicate same IDs only within a type",()=>{
    const f=setup();for(const kind of ["live","movies","series"])assert(f.model.add(kind,"provider:1")>=0);
    f.model.add("live","provider:5");f.model.add("movies","provider:6");f.model.add("movies","provider:1");
    const list=ids(f);for(const kind of ["live","movies","series"])assert.equal(list.filter(id=>id==="cat:"+kind+":provider:1").length,1);
    const rendered=f.render();assert(rendered.includes("cat:live:provider:5"));assert(rendered.includes("cat:movies:provider:6"));assert(rendered.includes("cat:series:provider:1"));
    assert.equal(f.fixture.strips().find(s=>s.opts.rowId==="cat:movies:provider:1").items.length,30);
    assert.equal(f.fixture.strips().find(s=>s.opts.rowId==="cat:live:provider:1").items.length,24);
});
test("Global category filters are respected and unavailable categories remain saved",()=>{
    const f=setup();assert.equal(f.model.add("live","hidden"),-1);assert.equal(f.model.add("live","adult"),-1);assert.equal(f.model.add("movies","filtered"),-1);
    f.model.add("movies","provider:6");f.data.movies.cats[1].off=true;f.requests.length=0;
    assert(!f.render().includes("cat:movies:provider:6"));assert(!f.requests.includes("movies/provider:6"));
    assert.equal(f.model.list().find(r=>r.id==="cat:movies:provider:6").available,false);
    f.data.movies.cats[1].off=false;assert(f.render().includes("cat:movies:provider:6"));
});
test("Late top-rated and genre rows appear in saved order without duplicates or losing selection",()=>{
    const f=setup();f.model.move("top-movies",-ids(f).indexOf("top-movies"));
    f.model.move("genre:movies:28",1-ids(f).indexOf("genre:movies:28"));
    f.render();f.fixture.zone(1);const selected=f.fixture.strips()[1];
    f.ready.top=true;f.ready["g:28"]=true;f.fixture.names();
    f.fixture.late();f.fixture.late();f.drain();
    const result=Array.from(f.fixture.ids());assert.deepEqual(result.slice(0,2),["top-movies","genre:movies:28"]);assert.equal(result.filter(x=>x==="top-movies").length,1);
    assert.equal(f.fixture.strips()[f.fixture.zone()],selected);
    f.model.toggle("top-movies");f.render();f.fixture.late();f.drain();assert(!f.fixture.ids().includes("top-movies"));
});
test("Saved layout survives restart, removal, and reset",()=>{
    const f=setup();f.model.add("series","provider:1");f.model.toggle("continue");f.model.move("cat:series:provider:1",-ids(f).indexOf("cat:series:provider:1"));
    const b=setup(f.prefs());assert.equal(b.render()[0],"cat:series:provider:1");assert(!b.render().includes("continue"));
    b.model.remove("cat:series:provider:1");assert(!ids(b).includes("cat:series:provider:1"));
    b.model.remove("continue");assert(ids(b).includes("continue"));
    b.model.reset();assert.equal(b.prefs().homeRows,null);assert.equal(b.render()[0],"continue");
});
test("Light Mode retains its reduced artwork limits and expensive row restrictions",()=>{
    const f=setup({},true);f.model.add("movies","provider:1");f.requests.length=0;
    const rendered=f.render();assert(!rendered.includes("trending-movies"));assert(!f.requests.includes("movies/top"));
    assert.equal(f.fixture.strips().find(s=>s.opts.rowId==="cat:movies:provider:1").items.length,20);
    assert.equal(rendered.filter(x=>x.startsWith("cat:live:")).length,1);
});
test("All rows can be hidden safely, with an empty-state message",()=>{
    const f=setup();ids(f).forEach(id=>{if(!f.model.list().find(r=>r.id===id).hidden)f.model.toggle(id);});
    assert.deepEqual(f.render(),[]);assert.equal(f.root.children[0].text,"No Home rows to show.");
});
test("Actual Home settings row actions add, hide, move, remove and reset",()=>{
    const f=setup();const page=f.page();page.rows[0].run();f.select("Series");assert.equal(f.pickedKind(),"series");assert(!f.menuOpen());
    const key="cat:series:provider:1",i=ids(f).indexOf(key);assert(i>=0);assert.equal(f.redraw(),i+1);
    f.page().rows[i+1].run();f.select("Hide");assert(f.model.list().find(r=>r.id===key).hidden);assert(!f.menuOpen());
    f.page().rows[i+1].run();f.select("Move to Top");assert.equal(ids(f)[0],key);assert(f.menuOpen());
    f.select("Remove");assert(!ids(f).includes(key));assert.equal(f.redraw(),1);assert(!f.menuOpen());
    f.page().rows.at(-1).run();f.alert().buttons[1].run();assert.equal(f.prefs().homeRows,null);
});
test("Repeated Move Up and Move Down keep the same popup, focused button and row",()=>{
    const f=setup(), key="new-movies", start=ids(f).indexOf(key);
    f.page().rows[start+1].run();const nav=f.menuNav();
    f.select("Move Up");const up=nav.current();
    assert(f.menuOpen());assert.equal(f.menuNav(),nav);assert.equal(ids(f).indexOf(key),start-1);
    f.ok();f.ok();assert.equal(nav.current(),up);assert(up.classList.contains("is-focused"));
    assert.equal(ids(f).indexOf(key),start-3);assert.equal(f.redraw(),start-2);
    f.select("Move Down");const down=nav.current();f.ok();
    assert.equal(nav.current(),down);assert.equal(ids(f).indexOf(key),start-1);assert.equal(f.redraw(),start);
    f.back();assert(!f.menuOpen());assert.equal(f.menuNav(),undefined);assert.equal(f.redraw(),start);
});
test("Move to Top and Bottom remain available and safe at both boundaries",()=>{
    const f=setup(), key="new-series", start=ids(f).indexOf(key);
    f.page().rows[start+1].run();const nav=f.menuNav();
    f.select("Move to Top");const top=nav.current();f.ok();assert.equal(ids(f)[0],key);assert.equal(nav.current(),top);
    f.select("Move Up");const up=nav.current();f.ok();assert.equal(ids(f)[0],key);assert.equal(nav.current(),up);
    f.select("Move to Bottom");const bottom=nav.current();f.ok();assert.equal(ids(f).at(-1),key);assert.equal(nav.current(),bottom);
    f.select("Move Down");const down=nav.current();f.ok();assert.equal(ids(f).at(-1),key);assert.equal(nav.current(),down);
    assert(f.menuOpen());assert.equal(f.menuNav(),nav);assert.equal(f.redraw(),ids(f).length);
    f.select("Move Up");assert.equal(ids(f).indexOf(key),ids(f).length-2);
    f.select("Hide");assert(!f.menuOpen());assert(f.model.list().find(r=>r.id===key).hidden);assert.equal(f.redraw(),ids(f).length-1);
});
console.log(passed+"/"+passed+" Home row customization regressions passed");
