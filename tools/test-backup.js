// Exercise the real storage-layer backup code without external dependencies.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "../app/js/core.js"), "utf8");
const storageCode = source.slice(source.indexOf('    var PFX = "apltv."'), source.indexOf("    var DEFAULTS ="));
const dbCode = source.slice(source.indexOf("    var dbp = null;"), source.indexOf("    /* ---------- log (kept in memory;"));
function fixture(initialLocal = [], initialDb = [], options = {}) {
    const local = new Map(initialLocal), records = new Map(initialDb);
    const localStorage = {
        get length() { return local.size; },
        key: i => Array.from(local.keys())[i] ?? null,
        getItem: k => local.has(k) ? local.get(k) : null,
        removeItem: k => local.delete(k),
        setItem(k, v) { if (options.quotaKey === k) { options.quotaKey = null; throw Error("quota"); } local.set(k, String(v)); }
    };
    const db = {
        transaction(name, mode) {
            assert.equal(name, "kv");
            const copy = new Map(records);
            let pending = 0, aborted = false;
            const tx = {
                abort() { if (aborted) return; aborted = true; setImmediate(() => tx.onabort?.()); },
                objectStore() {
                    return {
                        openCursor() {
                            const all = Array.from(copy.entries()), rq = {};
                            let i = 0;
                            function advance() {
                                schedule(rq, () => i === all.length ? null : {
                                    key: all[i][0], value: all[i++][1], continue: advance
                                });
                            }
                            advance(); return rq;
                        },
                        clear() { return request(() => copy.clear()); },
                        put(value, key) { return request(() => { if (options.failKey === key) throw Error("put failed"); copy.set(key, value); }); },
                        get(key) { return request(() => copy.get(key)); },
                        delete(key) { return request(() => copy.delete(key)); }
                    };
                }
            };
            function request(fn) { const rq = {}; schedule(rq, fn); return rq; }
            function schedule(rq, fn) {
                pending++;
                setImmediate(() => {
                    if (aborted) return;
                    try { rq.result = fn(); rq.onsuccess?.(); }
                    catch (e) { tx.error = e; tx.abort(); }
                    pending--;
                    if (!pending && !aborted) setImmediate(() => {
                        if (pending || aborted) return;
                        if (mode === "readwrite") { records.clear(); for (const [k, v] of copy) records.set(k, v); }
                        tx.oncomplete?.();
                    });
                });
            }
            return tx;
        }
    };
    const indexedDB = {open() { const rq = {}; setImmediate(() => { if (options.noDb) rq.onerror(); else { rq.result = db; rq.onsuccess(); } }); return rq; }};
    const TV = {VERSION: "test", log() {}}, context = vm.createContext({TV, global: {localStorage, indexedDB}});
    vm.runInContext(storageCode + dbCode, context);
    return {TV, local, records};
}
function input(text, size = 32768) { let at = 0; return () => { const chunk = text.slice(at, at + size); at += chunk.length; return chunk; }; }
async function dump(f) { let chunks = []; await f.TV.backup.write(s => { chunks.push(s); return true; }); return chunks.join(""); }
const obj = x => JSON.parse(JSON.stringify(x));
const prior = [["apltv.prefs", '{"homeRows":["old"]}'], ["apltv.old", '"old"'], ["apltv.bundle", "installed-code"], ["unrelated", "keep"]];
const local = [["apltv.prefs", '{"homeRows":["new"],"homeFeatured":false,"liveLastCategory":"live:1","moviesLastCategory":"movies:2","seriesLastCategory":"series:3","futureSetting":true}'], ["apltv.sources", '[{"id":"src","pass":"secret"}]'], ["apltv.favs", '["src|42"]'], ["apltv.futureKey", '{"name":"العربية 🚀"}'], ["apltv.bundle", "never export"], ["apltv.blackbox", "diagnostics"], ["apltv.helperPort", "1818"], ["unrelated", "no"]];
const database = [["cat:src", {rows: [1,2,3]}], ["future:feature", {notes: "العربية\n🚀", large: "x".repeat(100000)}], ["future:undefined", undefined]];
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log("ok - " + name); }
(async () => {
    const backup = await dump(fixture(local, database));
    await test("Round trip automatically includes future settings, local keys and database keys", async () => {
        const f = fixture(prior, [["old", 42]]);
        await f.TV.backup.restore(input(backup, 17));
        assert.deepEqual(Array.from(f.local.keys()).sort(), ["apltv.bundle","apltv.favs","apltv.futureKey","apltv.prefs","apltv.sources","unrelated"].sort());
        for (const [key, value] of local.slice(0,4)) assert.equal(f.local.get(key),value);
        assert.deepEqual(obj(f.records.get("future:feature")), database[1][1]);
        assert.deepEqual(obj(f.records.get("cat:src")),database[0][1]);
        assert(f.records.has("future:undefined")); assert.equal(f.records.get("future:undefined"),undefined);
        assert(!f.records.has("old"));
        assert.equal(f.local.get("apltv.bundle"),"installed-code");
        assert.equal(f.local.get("unrelated"),"keep");
    });
    await test("Transient and executable keys are not exported", async () => {
        assert(!backup.includes("never export")); assert(!backup.includes("diagnostics")); assert(!backup.includes("apltv.helperPort"));
    });
    await test("Corrupt, truncated, foreign and unsupported-version files cannot replace data", async () => {
        for (const bad of ["{}", backup.replace('"version":1','"version":999'), backup.slice(0,-30), backup+"{}\n", backup+"null\n", backup.replace('"store":"kv"','"store":"other"')]) {
            const f = fixture(prior,[["old",42]]);
            await assert.rejects(f.TV.backup.restore(input(bad, 19)));
            assert.deepEqual(Array.from(f.local),prior);
            assert.deepEqual(Array.from(f.records),[["old",42]]);
            assert.equal(f.TV.save("after",true),true);
        }
    });
    await test("Reject an executable key and duplicate keys even with a valid header", async () => {
        const lines=backup.trimEnd().split("\n");
        const malicious=JSON.parse(lines[1]);malicious.entries.push(["apltv.bundle","bad"]);
        for (const bad of [[lines[0],JSON.stringify(malicious),...lines.slice(2)].join("\n"), [...lines.slice(0,-1),lines[2],lines.at(-1)].join("\n")]) {
            const f=fixture(prior,[["old",42]]);
            await assert.rejects(f.TV.backup.restore(input(bad)));
            assert.deepEqual(Array.from(f.local),prior);
            assert.deepEqual(Array.from(f.records),[["old",42]]);
        }
    });
    await test("Malformed portable JSON and prototype-changing fields are rejected without changing data", async () => {
        const lines=backup.trimEnd().split("\n");
        for (const value of ["not valid JSON", '{"__proto__":{"bad":true}}']) {
            const record=JSON.parse(lines[1]);record.entries.push(["apltv.future-malformed",value]);
            const trailer=JSON.parse(lines.at(-1));trailer.local++;
            const bad=[lines[0],JSON.stringify(record),...lines.slice(2,-1),JSON.stringify(trailer)].join("\n")+"\n";
            const f=fixture(prior,[["old",42]]);
            await assert.rejects(f.TV.backup.restore(input(bad)));
            assert.deepEqual(Array.from(f.local),prior);assert.deepEqual(Array.from(f.records),[["old",42]]);
        }
    });
    await test("Database and localStorage failures roll back the restore", async () => {
        for(const options of [{failKey:"future:feature"},{quotaKey:"apltv.futureKey"}]) {
            const f=fixture(prior,[["old",42]],options);
            await assert.rejects(f.TV.backup.restore(input(backup)));
            assert.deepEqual(obj(Array.from(f.local).sort()),obj(prior.slice().sort()));
            assert.deepEqual(Array.from(f.records),[["old",42]]);
        }
    });
    await test("Old app state cannot overwrite the restored records before restart", async () => {
        const f=fixture(prior,[]);
        await f.TV.backup.restore(input(backup));
        assert.equal(f.TV.save("prefs",{}),false);f.TV.drop("sources");
        assert.equal(await f.TV.idb.set("cat:src",{}),false);
        await f.TV.idb.del("cat:src");await f.TV.idb.prune("future:");
        assert.equal(f.local.get("apltv.prefs"),local[0][1]);assert(f.local.has("apltv.sources"));
        assert.deepEqual(obj(f.records.get("cat:src")),database[0][1]);assert(f.records.has("future:feature"));
    });
    await test("UTF-16 surrogate pairs are not split across native write chunks", async () => {
        const f = fixture([], [["long","x".repeat(32731) + "🚀" + "x".repeat(32768)]]);
        let parts = [];
        await f.TV.backup.write(chunk => {
            assert(chunk.length <= 32768);
            assert(!/[\uD800-\uDBFF]$/.test(chunk));
            assert(!/^[\uDC00-\uDFFF]/.test(chunk));
            parts.push(chunk); return true;
        });
        const target = fixture();
        await target.TV.backup.restore(input(parts.join(""), 19));
        assert.equal(target.records.get("long"),f.records.get("long"));
    });
    await test("Unavailable IndexedDB and write errors fail without pretending to save", async () => {
        await assert.rejects(dump(fixture(prior,[],{noDb:true})));
        await assert.rejects(fixture(prior,[],{noDb:true}).TV.backup.restore(input(backup)));
        const f=fixture(local,database);let writes=0;
        await assert.rejects(f.TV.backup.write(() => ++writes<4));
    });
    await test("Empty backup replaces data without removing unrelated storage", async () => {
        const empty=await dump(fixture()), f=fixture(prior,[["old",42]]);
        await f.TV.backup.restore(input(empty));
        assert.deepEqual(Array.from(f.local),prior.slice(2));assert.equal(f.records.size,0);
    });
    console.log(passed+"/"+passed+" backup regressions passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
