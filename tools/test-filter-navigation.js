// Exercise the actual Live TV and VOD filter bars with a minimal DOM and data fixture.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = name => fs.readFileSync(path.join(__dirname,"../app/js",name+".js"),"utf8");
const K = {LEFT:37,UP:38,RIGHT:39,DOWN:40,CH_UP:427,CH_DOWN:428};
function node(tag, cls, html) {
    const classes = new Set((cls||"").split(/\s+/).filter(Boolean));
    return {tag,html:html||"",style:{},children:[],offsetLeft:0,offsetWidth:200,
        classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k),toggle:(k,on)=>on?classes.add(k):classes.delete(k)},
        appendChild(n){n.parentNode=this;this.children.push(n);},
        removeChild(n){this.children.splice(this.children.indexOf(n),1);},
        querySelector(sel){return this.children.find(n=>n.classList.contains(sel.slice(1)))||null;},
        set innerHTML(v){this.html=v;this.children=[];},get innerHTML(){return this.html;}};
}
function fixture(prefs={}, grouped=false) {
    prefs={...prefs}; const noop=()=>{}, roots=new Map(), calls=[], menus=[], grids=[];
    const data={};
    for(const key of ["live","movies","series"]){
        data[key]={cats:[{id:key+":a",name:key+" A",count:1,kind:key,grp:"eg"},{id:key+":b",name:key+" B",count:1,kind:key,grp:"eg"}],items:[{}]};
        if(grouped)for(let i=0;i<40;i++)data[key].cats.push({id:key+":"+i,name:"Extra "+i,count:1,grp:"eg"});
    }
    const list=(key,id)=>{calls.push([key,id]);return id==="empty"?[]:[{id:key+"/"+id,title:id,name:id}];};
    function List(opts){this.items=[];this.index=0;this.active=false;this.set=(items,i)=>{this.items=items;this.index=i||0;};
        this.update=items=>this.set(items,this.index);this.setActive=on=>{this.active=on;};this.current=()=>this.items[this.index];
        this.move=()=>false;this.draw=this.refreshCard=this.stopSpare=noop;
        if(opts.clip&&opts.cols){opts.clip.appendChild(node("div","vod__gridin"));grids.push(this);}
    }
    const D={catalog:()=>data,sources:()=>[{}],favIds:()=>["f"],chanGroups:()=>[],channelsIn:id=>list("live",id),
        recentlyWatched:()=>[{}],itemsIn:list,catNameHidden:name=>name==="hidden",offCats:()=>false,topReady:()=>true,genreReady:()=>true,
        groupLabel:()=>"Egypt",onChange:noop};
    const TV={t:s=>s,esc:s=>String(s),el:node,icon:()=>"",KEY:K,$:id=>{if(!roots.has(id))roots.set(id,node("div"));return roots.get(id);},
        pref:k=>prefs[k],setPref:(k,v)=>{prefs[k]=v;},load:(k,d)=>d,data:D,smart:{fold:s=>s},views:{},card:{poster:noop},
        HList:List,Grid:List,debounce:f=>f,uncalm:noop,calm:noop,onPref:noop,epg:{onUpdate:noop,ensure:noop},
        player:{stop:noop},osd:{isOpen:()=>false},multiview:{isOpen:()=>false},shell:{focusOn:()=>"view"},
        meta:{genres:()=>new Promise(()=>{}),clearQueue:noop},lift:noop,sound:{edge:noop,tick:noop},digit:()=>-1,clearBg:noop,bg:noop,
        menu:(title,items)=>menus.push({title,items}),detail:{open:noop}};
    const context=vm.createContext({window:{TV},document:{body:node("body")},setInterval:noop,clearTimeout:noop,setTimeout:noop});
    const live=source("live").replace(/\}\)\(window\);\s*$/, `
    // Playback and EPG are not part of the filter behavior being tested.
    showInfo=function(){};schedulePreview=function(){};
    TV.filterFixture=function(){return {chips:chipEls, cats:cats, index:chipIndex, cards:cards, category:cats[catIndex]&&cats[catIndex].id};};
})(window);`);
    const ui=source("ui"), start=ui.indexOf("    TV.filterFade = function");
    assert(start>=0);
    vm.runInContext("var TV=window.TV;\n"+ui.slice(start,ui.indexOf("    /* ---------- backdrop",start)),context);
    vm.runInContext(live,context);vm.runInContext(source("vod"),context);
    return {TV,D,data,prefs,calls,menus,grids,roots,live:()=>TV.filterFixture(),last:()=>menus.at(-1)};
}
function start(f,key){const v=f.TV.views[key];v.show();v.enter();v.key(K.UP);return v;}
function vodChips(f,key){return f.roots.get("v-"+key).children[0].children[0].children;}
function focusVod(f,key,v,match){const chips=vodChips(f,key),from=chips.findIndex(c=>c.classList.contains("is-focused")),to=chips.findIndex(c=>c.html.includes(match));assert(from>=0&&to>=0,match);for(let i=from;i!==to;i+=Math.sign(to-from))v.key(to>from?K.RIGHT:K.LEFT);}
function checked(menu,label){const item=menu.items.find(x=>x.label.includes(label));assert(item,label);assert(item.check);assert(item.focus);return item;}
let passed=0;function test(name,fn){fn();passed++;console.log("ok - "+name);}
test("Live TV filters update on Left/Right and return to the remembered category without opening a popup",()=>{
    const f=fixture({liveCat:"fav",liveLastCategory:"live:b"}),v=start(f,"live");
    v.key(K.LEFT);assert.equal(f.live().category,"live:b");assert.equal(f.prefs.liveCat,"live:b");assert.equal(f.live().cards.active,false);
    v.key(K.RIGHT);assert.equal(f.live().category,"fav");v.key(K.RIGHT);assert.equal(f.live().category,"recent");
    v.key(K.LEFT);v.key(K.LEFT);assert.equal(f.live().category,"live:b");assert.equal(f.menus.length,0);
    v.ok();checked(f.last(),"live B");f.last().items.find(x=>x.label.includes("live A")).run();
    assert.equal(f.prefs.liveLastCategory,"live:a");assert.equal(f.live().category,"live:a");
});
test("Live TV remembers a category across tab visits and falls back if it was removed",()=>{
    const f=fixture({liveCat:"fav",liveLastCategory:"live:b"}),v=start(f,"live");
    v.hide();v.show();v.enter();v.key(K.UP);v.key(K.LEFT);assert.equal(f.live().category,"live:b");
    v.key(K.RIGHT);f.data.live.cats[1].off=true;v.hide();v.show();v.enter();v.key(K.UP);v.key(K.LEFT);assert.equal(f.live().category,"all");
    v.ok();checked(f.last(),"All Channels");
});
for(const key of ["movies","series"])test(key+" switches content on focus, restores its own category and keeps Sort an OK-only command",()=>{
    const f=fixture({[key+"Cat"]:key+":b",autoCategoryGroups:false}),v=start(f,key);
    focusVod(f,key,v,"New");assert.equal(f.prefs[key+"Cat"],"recent");
    focusVod(f,key,v,"Top Rated");assert.equal(f.prefs[key+"Cat"],"top");
    focusVod(f,key,v,"My List");assert.equal(f.prefs[key+"Cat"],"mylist");
    focusVod(f,key,v,"Recently Watched");assert.equal(f.prefs[key+"Cat"],"watched");
    focusVod(f,key,v,"Sort");assert.notEqual(f.prefs[key+"Cat"],"sort");assert.equal(f.menus.length,0);
    v.ok();assert.equal(f.last().title,"Sort By");
    focusVod(f,key,v,key+" B");assert.equal(f.prefs[key+"Cat"],key+":b");
    assert.equal(f.prefs[key+"LastCategory"],key+":b");
    v.ok();checked(f.last(),key+" B");f.last().items.find(x=>x.label.includes(key+" A")).run();
    assert.equal(f.prefs[key+"LastCategory"],key+":a");
    assert.equal(f.prefs[key+"Cat"],key+":a");assert(f.grids[0].active);
});
test("Movies and Series remember different categories and recover from removed categories",()=>{
    const f=fixture({moviesCat:"movies:a",seriesCat:"series:b",autoCategoryGroups:false});
    const m=start(f,"movies");focusVod(f,"movies",m,"New");m.hide();
    const s=start(f,"series");focusVod(f,"series",s,"New");s.hide();
    m.show();m.enter();m.key(K.UP);focusVod(f,"movies",m,"movies A");assert.equal(f.prefs.moviesCat,"movies:a");
    focusVod(f,"movies",m,"New");m.hide();f.data.movies.cats[0].off=true;m.invalidate();m.show();m.enter();m.key(K.UP);
    const chips=vodChips(f,"movies");const target=chips.findIndex(c=>c.html.includes("All"));assert(target>=0);focusVod(f,"movies",m,"All");assert.equal(f.prefs.moviesCat,"all");
    assert.equal(f.prefs.seriesLastCategory,"series:b");
});
test("Grouped picker retains the current group and category",()=>{
    const f=fixture({liveCat:"fav",liveLastCategory:"live:b",autoCategoryGroups:true},true),v=start(f,"live");
    v.key(K.LEFT);v.ok();const group=checked(f.last(),"Egypt");group.run();checked(f.last(),"live B");
});
function fade(root) {
    const a=root.classList.contains("filter-in-a"), b=root.classList.contains("filter-in-b");
    assert(!(a&&b));return a?"a":b?"b":null;
}
test("Live filter changes animate without replacing the bar or delaying navigation",()=>{
    const f=fixture({liveCat:"fav",liveLastCategory:"live:b"}),v=start(f,"live"),root=f.roots.get("v-live");
    const chips=f.live().chips.slice();
    assert.equal(fade(root),null);
    v.key(K.LEFT);assert.equal(fade(root),"a");assert.equal(f.live().category,"live:b");
    v.key(K.RIGHT);assert.equal(fade(root),"b");assert.equal(f.live().category,"fav");
    v.key(K.RIGHT);assert.equal(fade(root),"a");assert.equal(f.live().category,"recent");
    assert.deepEqual(f.live().chips,chips);assert(f.live().chips.every((c,i)=>c===chips[i]));
    v.key(K.DOWN);assert.equal(fade(root),"a");assert.equal(f.live().cards.active,true);
    v.hide();assert.equal(fade(root),null);
});
for(const key of ["movies","series"])test(key+" uses an interruptible fade on real filter changes only",()=>{
    const f=fixture({[key+"Cat"]:"recent",[key+"LastCategory"]:key+":b",autoCategoryGroups:false}),v=start(f,key),root=f.roots.get("v-"+key);
    assert.equal(fade(root),null);
    v.key(K.RIGHT);assert.equal(fade(root),"a");assert.equal(f.prefs[key+"Cat"],"top");
    v.key(K.LEFT);assert.equal(fade(root),"b");assert.equal(f.prefs[key+"Cat"],"recent");
    v.key(K.RIGHT);assert.equal(fade(root),"a");assert.equal(f.prefs[key+"Cat"],"top");
    focusVod(f,key,v,key+" B");assert.equal(f.prefs[key+"Cat"],key+":b");
    const selected=fade(root);assert(selected);
    v.ok();assert.equal(fade(root),selected);checked(f.last(),key+" B");
    f.last().items.find(x=>x.label.includes(key+" A")).run();assert.notEqual(fade(root),selected);
    v.key(K.UP);
    // The independent branch retains the original Sort-first layout.
    const sortFirst=vodChips(f,key)[0].html.includes("Sort");
    focusVod(f,key,v,sortFirst?"New":"Recently Watched");const before=fade(root);
    focusVod(f,key,v,"Sort");assert.equal(fade(root),before);
    v.hide();assert.equal(fade(root),null);
});
test("Animations disabled leaves content selection immediate, with no fade",()=>{
    const f=fixture({liveCat:"fav",liveLastCategory:"live:b",moviesCat:"movies:a",motion:false,autoCategoryGroups:false});
    const l=start(f,"live");l.key(K.LEFT);assert.equal(f.live().category,"live:b");assert.equal(fade(f.roots.get("v-live")),null);
    const m=start(f,"movies");focusVod(f,"movies",m,"New");assert.equal(f.prefs.moviesCat,"recent");assert.equal(fade(f.roots.get("v-movies")),null);
});
test("Filter fade uses the main view's duration, easing and reduced-motion rule",()=>{
    const css=fs.readFileSync(path.join(__dirname,"../app/css/tv.css"),"utf8");
    assert.match(css,/\.view\.is-on\s*\{[^}]*animation:\s*viewIn 260ms var\(--ease\)/);
    for(const name of ["viewIn","filterIn"])assert.match(css,new RegExp("@keyframes "+name+" \\{ from \\{ opacity: 0; \\} to \\{ opacity: 1; \\} \\}"));
    assert.match(css,/\.filter-in-a\s*>\s*\.vod__grid[^\{]*\{[^}]*animation:\s*viewIn 260ms var\(--ease\)/);
    assert.match(css,/\.filter-in-b\s*>\s*\.vod__grid[^\{]*\{[^}]*animation:\s*filterIn 260ms var\(--ease\)/);
    assert.match(css,/\.reduce-motion[^\{]*\{[^}]*animation:\s*none !important/);
});
console.log(passed+"/"+passed+" filter navigation regressions passed");
