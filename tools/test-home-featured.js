// Exercise actual Home render/navigation and the preference toggle with offline fixtures.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = name => fs.readFileSync(path.join(__dirname,"../app/js",name+".js"),"utf8");
const K={LEFT:37,UP:38,RIGHT:39,DOWN:40};
function node(tag,cls,html){
    const classes=new Set((cls||"").split(/\s+/).filter(Boolean));
    return {tag,cls:cls||"",html:html||"",children:[],style:{},parentNode:null,offsetTop:170,
        classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c)},
        appendChild(n){this.insertBefore(n,null);},
        insertBefore(n,other){if(n.parentNode)n.parentNode.removeChild(n);this.children.splice(other?this.children.indexOf(other):this.children.length,0,n);n.parentNode=this;},
        removeChild(n){this.children.splice(this.children.indexOf(n),1);n.parentNode=null;},
        set innerHTML(s){this.children.forEach(c=>c.parentNode=null);this.children=[];this.html=s;},get innerHTML(){return this.html;}};
}
function fixture(saved={},opts={}){
    const prefs={homeFeatured:true,...saved},root=node("div"),body=node("body"),timers=new Map(),intervals=new Map(),lookups=[],backdrops=[],opened=[],noop=()=>{};
    let seq=0,focus="tabs",playlist=!opts.noPlaylist,redraws=0;
    const movie={id:"feature",kind:"movie",title:"Featured movie",backdrop:"feature.jpg"},channel={id:"channel",kind:"channel",name:"News"},other={id:"other",kind:"movie",title:"Another movie",backdrop:"other.jpg"};
    const catalog={live:{cats:[]},movies:{cats:[]},series:{cats:[]}};
    let resolveRating;
    const rating=new Promise(resolve=>{resolveRating=resolve;});
    const D={catalog:()=>playlist?catalog:null,sources:()=>playlist?[{}]:[],continueWatching:()=>[],favChannels:()=>[],recentChannels:()=>opts.emptyRows?[]:[channel],
        recentlyWatched:()=>[],catNameHidden:()=>false,resumeOf:()=>null,onChange:noop,channelsIn:()=>[],
        itemsIn:(kind,id)=>opts.emptyRows||kind!=="movies"?[]:id==="new"?[movie,other]:[]};
    const TV={data:D,SMALL:!!opts.small,KEY:K,t:s=>s,esc:String,el:node,$:id=>{assert.equal(id,"v-home");return root;},
        icon:s=>s,views:{},pref:k=>prefs[k],setPref:(k,v)=>{prefs[k]=v;},debounce:f=>f,
        shell:{screen:{},focusOn:()=>focus},topNav:()=>TV.shell.screen,
        bg:v=>backdrops.push(v),clearBg:()=>backdrops.push(""),
        imageUrls:values=>values.reduce((out,v)=>out.concat(v||[]),[]),
        meta:{genres:()=>new Promise(()=>{}),lookup:item=>{lookups.push(item);return new Promise(()=>{});},bannerSafe:()=>rating,known:()=>null,clearQueue:noop},
        epg:{onUpdate:noop},osd:{isOpen:()=>false},sound:{tick:noop,edge:noop},card:{},
        Nav:function(o){this.tiles=[];this.index=0;this.setTiles=t=>{this.tiles=t;};this.blur=noop;this.refocus=noop;this.move=noop;this.key=noop;this.ok=()=>o.onSelect(this.index);},
        Strip:function(o){this.root=node("div","row",o.title);this.items=o.items;this.cards=[];this.active=false;this.current=()=>this.items[0];this.setActive=on=>{this.active=on;};this.move=()=>true;this.focus=()=>o.onFocus(0,this.items[0]);},
        live:{play:item=>opened.push(item.id)},detail:{open:item=>opened.push(item.id),play:item=>opened.push(item.id)},
        setup:{phone:()=>opened.push("setup"),remote:noop,media:noop}};
    const context=vm.createContext({window:{TV},TV,document:{body},setTimeout:fn=>{let id=++seq;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),
        setInterval:fn=>{let id=++seq;intervals.set(id,fn);return id;},clearInterval:id=>intervals.delete(id)});
    const home=source("home").replace(/\}\)\(window\);\s*$/, `
    TV.bannerFixture=function(){return {featured:featured.slice(), zone:zone, hero:heroEl, rows:rowsEl, page:page, nav:heroNav, strips:strips.slice()};};
})(window);`);
    vm.runInContext(home,context);
    const settings=source("settings"),start=settings.indexOf("    function toggleRow("),end=settings.indexOf("\n    }",start);
    const row=settings.split("\n").find(l=>l.includes('toggleRow(T("Home Featured Banner")'));
    assert(row);
    vm.runInContext("var T=TV.t; function redraw(){TV.recordRedraw();}\n"+settings.slice(start,end+6)+"\nfunction bannerSetting(){var rows=[];"+row+"return rows[0];}",context);
    TV.recordRedraw=()=>redraws++;
    const view=TV.views.home;
    return {TV,prefs,view,root,body,lookups,backdrops,intervals,opened,resolveRating,state:()=>TV.bannerFixture(),setting:()=>vm.runInContext("bannerSetting()",context),
        show(){focus="tabs";view.show();},enter(){focus="view";view.enter();},hide(){view.hide();focus="tabs";},redraws:()=>redraws,
        drain(){while(timers.size){const [id,fn]=timers.entries().next().value;timers.delete(id);fn();}}};
}
let passed=0;
async function test(name,fn){await fn();passed++;console.log("ok - "+name);}
(async()=>{
    await test("Featured banner stays enabled by default with normal Home rows and actions",()=>{
        const f=fixture();f.show();f.enter();f.drain();const s=f.state();
        assert.equal(f.setting().value,"On");assert(s.featured.length);assert.equal(s.zone,-1);
        assert.equal(s.hero.style.display,"");assert.equal(s.rows.style.paddingTop,"0");assert.equal(s.nav.tiles.length,2);
        assert(s.strips.some(r=>r.root.html==="New Movies"));assert.equal(f.intervals.size,1);f.view.ok();assert.equal(f.opened[0],"feature");
    });
    await test("Off hides and clears the complete banner, skips its metadata/rotation, and starts at the first row",()=>{
        const f=fixture({homeFeatured:false});f.show();f.enter();f.drain();const s=f.state();
        assert.equal(f.setting().value,"Off");assert.equal(s.featured.length,0);assert.equal(s.hero.style.display,"none");assert.equal(s.hero.children.length,0);
        assert.equal(s.nav,null);assert.equal(s.rows.style.paddingTop,"170px");assert.equal(s.zone,0);assert(s.strips[0].active);
        assert.equal(f.intervals.size,0);assert.equal(f.lookups.length,0);assert.equal(f.backdrops.at(-1),"");
        assert(!f.body.classList.contains("in-rows"));assert.equal(f.view.key(K.UP),false);
        f.view.ok();assert.equal(f.opened[0],"channel");f.view.key(K.DOWN);assert.equal(f.state().zone,1);f.view.key(K.UP);assert.equal(f.state().zone,0);
    });
    await test("Toggling through the settings row persists, preserves Home row configuration and cancels late banner artwork",async()=>{
        const layout=[{id:"recent-channels",hidden:false},{id:"new-movies",hidden:false}];
        const f=fixture({homeRows:layout});f.show();f.enter();f.drain();
        f.setting().run();assert.equal(f.prefs.homeFeatured,false);assert.equal(f.setting().value,"Off");assert.deepEqual(f.prefs.homeRows,layout);
        assert.equal(f.state().nav,null);assert.equal(f.intervals.size,0);assert.equal(f.state().zone,0);
        f.resolveRating(true);await Promise.resolve();await Promise.resolve();
        assert.equal(f.backdrops.at(-1),"");
        f.hide();f.show();f.enter();assert.equal(f.state().hero.style.display,"none");
        f.hide();f.setting().run();assert.equal(f.prefs.homeFeatured,true);f.show();f.enter();
        assert.equal(f.state().hero.style.display,"");assert.equal(f.state().zone,-1);assert.equal(f.intervals.size,1);assert.equal(f.redraws(),2);
    });
    await test("No rows and no-playlist onboarding remain safe with the banner disabled",()=>{
        const empty=fixture({homeFeatured:false},{emptyRows:true,small:true});empty.show();empty.enter();empty.view.ok();empty.view.key(K.LEFT);empty.view.key(K.DOWN);assert.equal(empty.view.key(K.UP),false);
        const f=fixture({homeFeatured:false},{noPlaylist:true});f.show();f.enter();
        assert.equal(f.state().nav.tiles.length,3);f.view.ok();assert.equal(f.opened[0],"setup");assert.equal(f.view.key(K.UP),false);
    });
    const core=source("core");assert.match(core,/var DEFAULTS\s*=\s*\{[^}]*homeFeatured:\s*true/);
    console.log(passed+"/"+passed+" Home featured banner regressions passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
