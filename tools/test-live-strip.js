// Exercise the real horizontal channel list and its scroll anchor.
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
const TV = { $: () => null, hhmm: () => "", el: () => new Node(), t: s => s,
    clamp: (n,a,b) => Math.min(b,Math.max(a,n)), uncalm() {}, calm() {}, lift() {}, sound: { tick: () => ticks++ } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../app/js/ui.js"),"utf8"),
    {window:{TV,navigator:{},addEventListener() {}},setInterval() {},requestAnimationFrame() {},cancelAnimationFrame() {}});
function list(n, index=0, left=true) {
    const changes=[], opts={clip:new Node(),step:336,viewW:1728,render:()=>new Node(),onFocus:(i,it)=>changes.push(it.id)};
    if(left) opts.focusSlot=0;
    const row=new TV.HList(opts);
    row.set(Array.from({length:n},(_,i)=>({id:i})),index);row.setActive(true);
    return {row,changes};
}
let passed=0;
function test(name,fn){fn();passed++;console.log("ok - "+name);}
function onlyFocused(row,index){
    const focused=Object.keys(row.cards).filter(k=>row.cards[k].classList.contains("is-focused")).map(Number);
    assert.deepEqual(focused,index===null?[]:[index],"exactly the selected channel is highlighted");
}
function anchored(row,index){
    assert.equal(row.index,index);assert.equal(row.current().id,index);
    assert.equal(row.scroll,index*336);
    assert.equal(row.inner.style.transform,"translateX("+(-index*336)+"px)");
    assert.equal(parseFloat(row.cards[index].style.left)-row.scroll,0);
    assert(row.cards[index].classList.contains("is-focused"));
    onlyFocused(row,index);
}
test("First Right moves the cards immediately and keeps focus at the left anchor",()=>{
    const {row,changes}=list(50),first=row.cards[0],before=ticks;
    anchored(row,0);assert.equal(row.move(1),true);anchored(row,1);
    assert(!first.classList.contains("is-focused"));assert.equal(changes.at(-1),1);assert.equal(ticks,before+1);
    assert.equal(row.move(1),true);anchored(row,2);
});
test("Left reverses scrolling smoothly all the way back to the first channel",()=>{
    const {row}=list(50,8);anchored(row,8);
    for(let i=7;i>=0;i--){assert.equal(row.move(-1),true);anchored(row,i);}
    const before=ticks;assert.equal(row.move(-1),false);assert.equal(ticks,before);
});
test("The end of the strip retains the original scroll cap and last channel remains selectable",()=>{
    const {row}=list(20);const cap=20*336-1728+336*0.4;
    for(let i=1;i<20;i++){assert.equal(row.move(1),true);assert.equal(row.scroll,Math.min(i*336,cap));assert(row.cards[i].classList.contains("is-focused"));}
    assert.equal(row.current().id,19);assert.equal(row.move(1),false);
});
test("A short row does not scroll into empty space",()=>{
    const {row}=list(4);for(let i=1;i<4;i++){assert.equal(row.move(1),true);assert.equal(row.scroll,0);assert(row.cards[i].classList.contains("is-focused"));}
    for(const n of [0,1]){const {row:r}=list(n);assert.equal(r.move(1),false);assert.equal(r.move(-1),false);assert.equal(r.scroll,0);}
});
test("Reopening a list at an existing channel uses the same left anchor",()=>{
    const {row}=list(50,12);anchored(row,12);
    row.set(row.items,9);anchored(row,9);
});
test("Other horizontal lists retain their default anchor",()=>{
    const {row}=list(50,0,false);
    row.move(1);assert.equal(row.scroll,0);row.move(1);assert.equal(row.scroll,336);
});
test("Moving left onto a newly created card removes the previous white focus border",()=>{
    const {row}=list(50,12);
    assert.equal(row.cards[11],undefined,"previous channel is not rendered yet");
    const previous=row.cards[12];
    assert.equal(row.move(-1),true);
    anchored(row,11);
    assert(!previous.classList.contains("is-focused"),"old channel must lose focus");
    for(let i=10;i>=0;i--){assert.equal(row.move(-1),true);anchored(row,i);}
});
test("Reversing repeatedly and jumping to a distant channel never leaves a second focus border",()=>{
    const {row}=list(100,10);
    for(const i of [9,10,8,9,7,40,39,38,39,4,3,2,1,0]){
        row.focus(i);anchored(row,i);
    }
    row.setActive(false);onlyFocused(row,null);
    row.focus(26);onlyFocused(row,null);
    row.setActive(true);onlyFocused(row,26);
    row.refresh();anchored(row,26);
});
test("Live TV opts into the first-position anchor",()=>{
    const s=fs.readFileSync(path.join(__dirname,"../app/js/live.js"),"utf8");
    assert.match(s,/new TV\.HList\(\{[^\n]*focusSlot: 0/);
});
console.log(passed+"/"+passed+" live channel strip regressions passed");
