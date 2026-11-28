/* ============================================================
   detail.js: a movie's or a series' page, Apple TV style.
   The first screen: backdrop, the title's logo, IMDb rating, year,
   genres, runtime, the real plot (TMDB, in your language), the buttons,
   director and cast, all laid out one under the other (nothing can
   overlap, however long the plot is). Below, as you go down: seasons and
   episodes (watched ones ticked), the movie's saga, "More Like This"
   (TMDB's recommendations found in your catalog) and the cast.
   OK held: watched / not watched, hide this title.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    var root, inner, bgEl, item = null, meta = null, btnNav = null, zone = "btns", zones = ["btns"], isOpen = false, token = 0;
    var seasons = {}, seasonKeys = [], seasonIndex = 0, seasonEls = [], seasonRow = null, epStrip = null, tmdbTv = 0;
    var certInfo = null, mainEl, sectionEl, castStrip = null, castEl = null, extras = [], extraLists = {}, onCloseCb = null, history = [], lastClosed = null;
    var providerArt = {}, bgRequest = 0, bgLoads = [], bgKey = "", bgKind = "";

    function build() {
        root = TV.$("detail");
        root.innerHTML = "";
        bgEl = el("div", "detail__bg");
        root.appendChild(bgEl);
        root.appendChild(el("div", "detail__scrim"));
        inner = el("div", "detail__in");
        root.appendChild(inner);
    }

    function cancelBg() {
        bgRequest++;
        bgLoads.forEach(function (cancel) { cancel(); });
        bgLoads = [];
    }
    function resetBg() {
        bgKind = "";
        bgEl.style.backgroundImage = "";
        bgEl.style.backgroundSize = "";
        bgEl.style.backgroundPosition = "";
        bgEl.style.webkitMaskImage = "";
        bgEl.style.maskImage = "";
    }
    function posterMask(im) {
        var w = bgEl.clientWidth || 1920, h = bgEl.clientHeight || 1080;
        var fitted = Math.min(w, h * (im.naturalWidth || im.width) / (im.naturalHeight || im.height));
        var left = 100 * (w - fitted) / w, fade = 35 * fitted / w;
        // Start at the fitted poster's actual edge; an eased alpha ramp blends into the page's
        // own background while leaving the rest of the image sharp and fully visible.
        function stop(alpha, at) { return "rgba(0,0,0," + alpha + ") " + (left + fade * at).toFixed(3) + "%"; }
        return "linear-gradient(90deg, " + [stop(0, 0), stop(0.156, 0.25), stop(0.5, 0.5), stop(0.844, 0.75), stop(1, 1)].join(", ") + ")";
    }
    function validTmdbId(value) {
        if (typeof value !== "number" && typeof value !== "string") return 0;
        var text = String(value).trim();
        if (!/^\d+$/.test(text)) return 0;
        var id = Number(text);
        return isFinite(id) && id > 0 && id <= 9007199254740991 ? id : 0;
    }
    /* Metadata and provider details arrive independently. Keep the current page's good picture
       while trying landscapes, including screenshots stored in provider cover fields. A title
       with only a portrait gets a clear, fitted poster, never a tiny canvas stretched to fill the TV. */
    function refreshBg() {
        if (!isOpen || !item) return;
        var my = token, it = item, m = meta || {}, info = providerArt;
        var landscapes = TV.imageUrls([m.backdrops, m.backdrop, info.backdrop_path, info.backdrop, it.backdrop]);
        var covers = TV.imageUrls([info.cover_big, info.cover, info.movie_image, info.stream_icon, it.poster]);
        var posters = TV.imageUrls([m.posters, m.poster, info.cover_big, info.cover, info.movie_image, info.stream_icon, it.poster]);
        var key = JSON.stringify([landscapes, covers, posters]);
        if (key === bgKey) return;
        bgKey = key;
        cancelBg();
        var request = bgRequest;
        function current() { return isOpen && my === token && request === bgRequest && item === it; }
        function show(im, url, kind) {
            TV.later(function () {
                if (!current() || (kind === "poster" && bgKind === "landscape")) return;
                bgKind = kind;
                bgEl.style.backgroundSize = kind === "poster" ? "contain" : "cover";
                bgEl.style.backgroundPosition = kind === "poster" ? "right center" : "center";
                var mask = kind === "poster" ? posterMask(im) : "";
                bgEl.style.webkitMaskImage = mask;
                bgEl.style.maskImage = mask;
                bgEl.style.backgroundImage = TV.cssUrl(url);
            });
        }
        function posterFallback() {
            if (!current() || bgKind === "landscape") return;
            bgLoads.push(TV.loadImage(posters, {
                // w500 is reduced to w342 by TV.sized in Light Mode; normal posters stay sharp at w780.
                size: TV.SMALL ? "w500" : "w780", current: current,
                onload: function (im, url) {
                    var wide = (im.naturalWidth || im.width) / (im.naturalHeight || im.height) >= 1.2;
                    show(im, url, wide ? "landscape" : "poster");
                }
            }));
        }
        function coverFallback() {
            if (!current() || bgKind === "landscape") return;
            // Cover aliases can contain a real wide screenshot (including Stalker screenshot_uri).
            // w780 is supported for both TMDB covers and backdrops; do not request poster paths at w1280.
            bgLoads.push(TV.loadImage(covers, {
                size: "w780", minAspect: 1.2, current: current,
                onload: function (im, url) { show(im, url, "landscape"); },
                onerror: posterFallback
            }));
        }
        bgLoads.push(TV.loadImage(landscapes, {
            size: "w1280", minAspect: 1.2, current: current,
            onload: function (im, url) { show(im, url, "landscape"); },
            onerror: coverFallback
        }));
    }

    function releaseRows() {
        if (epStrip) epStrip.dispose();
        if (castStrip) castStrip.dispose();
        extras.forEach(function (x) { x.strip.dispose(); });
        epStrip = castStrip = null; extras = [];
    }
    function open(it, opts) {
        if (!root) build();
        opts = opts || {};
        // Opened from an actor's page or from "More Like This": Back comes back to the title before
        if (opts.push && item && isOpen) history.push(item);
        else if (opts.push && item && !isOpen && lastClosed) history.push(lastClosed);
        else if (!opts.push && !opts.back) history = [];
        releaseRows();
        item = it; meta = null; certInfo = null; seasons = {}; seasonKeys = []; seasonIndex = 0; epStrip = null; castStrip = null; extras = []; extraLists = {}; zone = "btns"; tmdbTv = 0;
        var my = ++token;
        cancelBg(); bgKey = ""; providerArt = {};
        isOpen = true;
        root.classList.add("is-open");
        resetBg();
        refreshBg();
        draw();
        TV.pushNav(screen);
        var t0 = Date.now();
        // Stremio: a movie's streams join its Versions (a title of the playlist is found in Stremio by its IMDb id, from TMDB)
        stremioFor(it, null, my);
        // TMDB at once: usually already known from the covers, so the page is complete in its first frame
        TV.meta.lookup(it).then(function (m) {
            if (my !== token || !m || meta) return;
            var knownId = validTmdbId(it.tmdb);
            if (knownId && knownId !== +m.tmdbId) return;
            meta = m;
            stremioFor(it, m, my);
            if (it.kind === "series") tmdbTv = m.tmdbId;
            refreshBg();
            drawSoon();
            loadExtras(my);
            if (TV.DEV) TV.log("detail complete in " + (Date.now() - t0) + " ms");
        });
        var provider = it.kind === "movie" ? D.vodInfo(it) : D.seriesInfo(it);
        provider.then(function (info) {
            if (my !== token) return null;
            var tmdbId = 0;
            providerArt = info && (info.info || info) || {};
            // A URL may be a string, an array, or an old invalid cached value such as "h".
            if (!TV.imageUrl(it.backdrop)) it.backdrop = TV.imageUrl([providerArt.backdrop_path, providerArt.backdrop]);
            if (!TV.imageUrl(it.poster)) it.poster = TV.imageUrl([providerArt.cover_big, providerArt.cover, providerArt.movie_image, providerArt.stream_icon]);
            if (it.kind === "movie" && info && info.info) {
                tmdbId = validTmdbId(info.info.tmdb_id) || validTmdbId(info.info.tmdb);
                it._plot = info.info.plot || info.info.description || "";
                it._dur = parseInt(info.info.duration_secs, 10) || 0;
            }
            if (it.kind === "series" && info) {
                seasons = info.seasons || {};
                if (it._imdb) setTimeout(function () { addStremioEps(it, my); }, 0);
                seasonKeys = Object.keys(seasons).filter(function (k) { return seasons[k].length; }).sort(function (a, b) { return a - b; });
                tmdbId = info.info ? validTmdbId(info.info.tmdb) || validTmdbId(info.info.tmdb_id) : 0;
                if (!it.plot && info.info && info.info.plot) it.plot = info.info.plot;
                var start = startEp();
                if (start) seasonKeys.forEach(function (k, i) { if (seasons[k].indexOf(start.ep) >= 0) seasonIndex = i; });
                // another version chosen during an episode (its sound in your language): the same episode, where it was
                if (opts.playEp) {
                    var want = opts.playEp, found = null;
                    seasonKeys.forEach(function (k, i) { (seasons[k] || []).forEach(function (e) { if (!found && +e.season === +want.season && +e.episode === +want.episode) { found = e; seasonIndex = i; } }); });
                    opts.playEp = null;
                    if (found) setTimeout(function () { if (my === token) playEp(found, want.pos); }, 0);
                    else TV.toast(T("This episode is not in that version."));
                }
            }
            if (tmdbId > 0) {
                it.tmdb = tmdbId;
                if (it.kind === "series") tmdbTv = tmdbId;
                if (meta && +meta.tmdbId !== tmdbId) {
                    meta = null; certInfo = null; extraLists = {};
                    resetBg(); bgKey = "";
                }
            }
            refreshBg();
            drawSoon();
            return meta && (!tmdbId || meta.tmdbId === tmdbId) ? meta : TV.meta.lookup(it, tmdbId);
        }).then(function (m) {
            if (my !== token || !m) return;
            var changed = m !== meta;
            meta = m;
            if (it.kind === "series") tmdbTv = m.tmdbId;
            if (changed) refreshBg();
            if (changed) { drawSoon(); extraLists = {}; loadExtras(my); }
            stremioFor(it, m, my);
            if (it.kind === "series") enrichSeason();
        }).catch(function (e) { TV.log("detail: " + e.message); });
        onCloseCb = opts.onClose || null;
    }

    function close() {
        if (history.length) { var prev = history.pop(); token++; open(prev, { back: true }); return; }
        token++;
        cancelBg(); bgKey = "";
        lastClosed = item;
        releaseRows();
        isOpen = false;
        root.classList.remove("is-open");
        TV.popNav(screen);
        if (onCloseCb) onCloseCb();
        if (TV.shell) TV.shell.refreshView();
    }

    /* ---------- the saga and "More Like This", found in your catalog ---------- */
    function loadExtras(my) {
        if (!meta || !meta.tmdbId) return;
        TV.meta.certs(item.kind === "series" ? "tv" : "movie", meta.tmdbId).then(function (c) { if (my === token && c) { certInfo = c; drawSoon(); } });
        var kind = item.kind === "series" ? "tv" : "movie", part = item.kind === "series" ? "series" : "movies", mine = D.versionKey(item);
        function oneEach(found) {
            var seen = {}, out = [];
            found.forEach(function (x) {
                if (D.versionKey(x) === mine || (x._ref && x._ref.id === meta.tmdbId) || D.isHidden(x) || (TV.pref("showAdult") ? false : D.catOf(x).adult)) return;
                var k = x._ref && x._ref.id ? "t" + x._ref.id : D.versionKey(x);
                if (seen[k]) return;
                seen[k] = 1; out.push(x);
            });
            return out;
        }
        if (kind === "movie" && meta.collection) TV.meta.collection(meta.collection.id).then(function (parts) {
            if (my !== token || !parts.length) return null;
            return D.findTitles(part, parts).then(function (found) {
                var l = oneEach(found);
                if (my !== token || !l.length) return;
                extraLists.saga = { title: meta.collection.name || T("The Saga"), items: l };
                drawSoon();
            });
        });
        TV.meta.similar(kind, meta).then(function (list) {
            if (my !== token || !list.length) return null;
            return D.findTitles(part, list).then(function (found) {
                var l = oneEach(found).slice(0, 30);
                if (my !== token || !l.length) return;
                extraLists.similar = { title: T("More Like This"), items: l };
                drawSoon();
            });
        });
        // The director's other movies (a series: its creator's other series)
        var who = (meta.directors || [])[0];
        if (who && who.id) TV.meta.byPerson(who.id, kind).then(function (list) {
            if (my !== token || !list.length) return null;
            return D.findTitles(part, list).then(function (found) {
                var l = oneEach(found).slice(0, 30);
                if (my !== token || !l.length) return;
                extraLists.director = { title: kind === "movie" ? T("Directed by {name}", { name: who.name }) : T("From {name}", { name: who.name }), items: l };
                drawSoon();
            });
        });
    }

    /* ---------- where a series starts again: the episode in progress, or the next one after a watched one ---------- */
    function allEps() { var all = []; seasonKeys.forEach(function (k) { all = all.concat(seasons[k]); }); return all; }
    function startEp() {
        var r = D.resumeOf(item.id), ep = r && r.ep ? findEp(r.ep) : null;
        if (!ep) return null;
        if (r.upNext) return { ep: ep, pos: 0, next: true };                 // set when the episode before was finished
        var er = D.resumeOf(item.id + "|" + ep.id);
        if (D.watched(item, ep)) { var n = nextEp(ep); return n ? { ep: n, pos: 0, next: true } : { ep: ep, pos: 0, next: false }; }
        return { ep: ep, pos: er ? er.pos : (r.pos || 0), next: false };
    }
    function seasonDone(k) { var l = seasons[k] || []; return l.length > 0 && l.every(function (e) { return D.watched(item, e); }); }

    /* ---------- drawing ---------- */
    function draw() {
        var it = item, m = meta || {};
        var keepZone = zone, keepBtn = btnNav ? btnNav.index : 0, keep = {};
        if (epStrip) keep.eps = epStrip.index;
        if (castStrip) keep.cast = castStrip.index;
        extras.forEach(function (x) { keep[x.id] = x.strip.index; });
        var oldEp = epStrip, oldCast = castStrip, oldExtras = extras;
        inner.innerHTML = "";

        // ---- the first screen: everything one under the other, anchored at the bottom ----
        mainEl = el("div", "detail__main" + (it.kind === "movie" ? " detail__main--movie" : ""));
        var title = el("div", "detail__title", esc(m.title || it.title || it.name));
        mainEl.appendChild(title);
        if (m.logo) { var im = el("img", "detail__logo"); im.onload = function () { if (title.parentNode) title.parentNode.replaceChild(im, title); }; im.src = m.logo; }
        var bits = [];
        var age = TV.meta.certBadge(certInfo);
        if (age) bits.push(age);
        if (m.imdb) bits.push(TV.meta.imdbBadge(m.imdb));
        else if (it.rating) bits.push("<span>★ " + TV.meta.fmt(it.rating) + "</span>");
        if (m.year || it.year) bits.push("<span>" + (m.year || it.year) + "</span>");
        if (m.genres && m.genres.length) bits.push("<span>" + esc(m.genres.join(", ")) + "</span>");
        if (it.kind === "movie" && (m.runtime || it._dur)) bits.push("<span>" + esc(TV.runtime(m.runtime || Math.round(it._dur / 60))) + "</span>");
        if (it.kind === "series" && (seasonKeys.length || m.seasons)) { var n = seasonKeys.length || m.seasons; bits.push("<span>" + esc(n > 1 ? T("{n} seasons", { n: n }) : T("1 season")) + "</span>"); }
        var cat = D.catOf(it);
        if (cat.tag) bits.push("<span class='badge'>" + esc(cat.tag) + "</span>");
        if (it.kind === "movie" && D.watched(it)) bits.push("<span class='detail__seen'>" + TV.icon("check", 24) + esc(T("Watched")) + "</span>");
        mainEl.appendChild(el("div", "detail__meta", bits.join("<span class='dot'></span>")));
        if (m.tagline) mainEl.appendChild(el("div", "detail__tagline", esc(m.tagline)));
        mainEl.appendChild(el("div", "detail__desc", esc(m.overview || it._plot || it.plot || (meta === null ? "" : T("No description available.")))));

        var r = D.resumeOf(it.id), start = it.kind === "series" ? startEp() : null;
        if (it.kind === "movie" && r && r.dur && r.pos > 60 && !r.done) {
            mainEl.appendChild(el("div", "detail__progress", "<div class='bar'><i style='width:" + Math.round(100 * r.pos / r.dur) + "%'></i></div><span>" +
                esc(T("{n} min left", { n: Math.max(1, Math.round((r.dur - r.pos) / 60)) })) + "</span>"));
        }
        if (start && !start.next && start.pos > 60) {
            var er = D.resumeOf(it.id + "|" + start.ep.id);
            if (er && er.dur) mainEl.appendChild(el("div", "detail__progress", "<div class='bar'><i style='width:" + Math.round(100 * er.pos / er.dur) + "%'></i></div><span>" +
                esc(T("S{s} E{e}", { s: start.ep.season, e: start.ep.episode }) + " · " + T("{n} min left", { n: Math.max(1, Math.round((er.dur - er.pos) / 60)) })) + "</span>"));
        }
        var btnsEl = el("div", "detail__btns"), btns = [], acts = [];
        function add(cls, html, act) { var b = el("div", "btn" + (cls ? " " + cls : ""), html); btnsEl.appendChild(b); btns.push(b); acts.push(act); }
        if (it.kind === "movie") {
            if (r && r.pos > 60 && !r.done) {
                add("btn--primary", TV.icon("play", 28) + esc(T("Resume")), function () { play(it, r.pos); });
                add("", TV.icon("restart", 28) + esc(T("Start Over")), function () { play(it, 0); });
            } else add("btn--primary", TV.icon("play", 28) + esc(T("Play")), function () { play(it, 0); });
        } else {
            var first = start ? start.ep : firstEp();
            if (first) {
                var resuming = start && !start.next && start.pos > 60;
                var label = resuming ? T("Resume S{s} E{e}", { s: first.season, e: first.episode }) : T("Play S{s} E{e}", { s: first.season, e: first.episode });
                add("btn--primary", TV.icon("play", 28) + esc(label), function () { playEp(first, resuming ? start.pos : 0); });
            }
        }
        var plVers = playlistVersions(it), stVers = it.kind === "movie" ? it._streams || [] : [], stOthers = it.kind === "movie" ? it._others || [] : [];
        if (plVers.length + stVers.length + stOthers.length > 1) {
            add("", TV.icon("quality", 28) + esc(T("Versions ({n})", { n: plVers.length + stVers.length + stOthers.length })), function () { versionsMenu(it, plVers, stVers, stOthers); });
        }
        // its trailer, from TMDB, played inside the app (#39)
        if (m.trailer && TV.video) add("", TV.icon("film", 28) + esc(T("Trailer")), function () {
            TV.video.play({ id: m.trailer, title: m.title || it.title || it.name, channel: T("Trailer"), hint: T("OK pause · ◀ ▶ 10 s · Back to the title") });
        });
        var inl = D.inMyList(it.id);
        add("", TV.icon(inl ? "check" : "plus", 28) + esc(T("My List")), function () {
            var on = D.toggleMyList(it.id);
            TV.toast(on ? T("Added to My List") : T("Removed from My List"));
            draw();
        });
        // On movies the actions are the last row, aligned with the screen's bottom inset.
        // Series keep the existing order and the preview of their episode rows.
        if (it.kind !== "movie") mainEl.appendChild(btnsEl);
        var people = [];
        if (m.director && m.director.length) people.push("<b>" + esc(it.kind === "series" ? T("Created by") : T("Director")) + "</b>  " + esc(m.director.join(", ")));
        if (m.cast && m.cast.length) people.push("<b>" + esc(T("Cast")) + "</b>  " + esc(m.cast.slice(0, 6).map(function (c) { return typeof c === "string" ? c : c.name; }).join(", ")));
        if (people.length) mainEl.appendChild(el("div", "detail__people", people.join("<br>")));
        if (it.kind === "movie") mainEl.appendChild(btnsEl);
        inner.appendChild(mainEl);
        btnNav = new TV.Nav({ onSelect: function (i) { acts[i](); } });
        btnNav.setTiles(btns, Math.min(keepBtn, btns.length - 1));

        // ---- below: seasons and episodes, the saga, More Like This, the cast ----
        sectionEl = el("div", "detail__section");
        seasonEls = []; seasonRow = null; epStrip = null;
        if (it.kind === "series" && seasonKeys.length) {
            seasonRow = el("div", "detail__seasons");
            seasonEls = seasonKeys.map(function (k) {
                var c = el("div", "chip", esc(T("Season {n}", { n: k })) + (seasonDone(k) ? "<span class='chip__seen'>" + TV.icon("check", 22) + "</span>" : ""));
                seasonRow.appendChild(c);
                return c;
            });
            sectionEl.appendChild(seasonRow);
            var eps = seasons[seasonKeys[seasonIndex]] || [];
            if (oldEp && oldEp._season === seasonKeys[seasonIndex]) { epStrip = oldEp; epStrip.replaceSearchItems(eps, true); }
            else {
                if (oldEp) oldEp.dispose();
                epStrip = new TV.Strip({ items: eps, height: 400, left: 0, width: 1728, gap: 32, make: makeEp, onFocus: function () {} });
            }
            epStrip._season = seasonKeys[seasonIndex]; oldEp = null;
            epStrip.root.className = "detail__eps";
            sectionEl.appendChild(epStrip.root);
            if (keep.eps >= 0 && keep.eps !== undefined) epStrip.focus(Math.min(keep.eps, eps.length - 1), true);
            else if (start) { var si = eps.indexOf(start.ep); if (si >= 0) epStrip.focus(si, true); }
        }
        if (oldEp) oldEp.dispose();
        extras = [];
        ["saga", "similar", "director"].forEach(function (id) {
            var x = extraLists[id];
            if (!x || !x.items.length) return;
            var reused = oldExtras.filter(function (e) { return e.id === id && e.title === x.title; })[0];
            var s = reused ? reused.strip : new TV.Strip({ title: x.title, items: x.items, height: 440, left: 0, width: 1728, make: function (t) { return TV.card.poster(t); } });
            if (reused) s.replaceSearchItems(x.items, true);
            s.root.classList.add("detail__row");
            sectionEl.appendChild(s.root);
            extras.push({ id: id, title: x.title, strip: s });
            if (keep[id] !== undefined) s.focus(Math.min(keep[id], x.items.length - 1), true);
        });
        oldExtras.forEach(function (e) { if (!extras.some(function (x) { return x.strip === e.strip; })) e.strip.dispose(); });
        castStrip = null; castEl = null;
        var castList = (m.cast || []).filter(function (c) { return c && typeof c === "object" && c.id; });
        if (castList.length) {
            castEl = el("div", "detail__cast");
            castEl.appendChild(el("div", "detail__h", esc(T("Cast & Crew"))));
            castStrip = oldCast || new TV.Strip({ items: castList, height: 300, left: 0, width: 1728, gap: 26, make: makePerson });
            if (oldCast) { castStrip.replaceSearchItems(castList, true); oldCast = null; }
            castStrip.root.className = "detail__caststrip";
            castEl.appendChild(castStrip.root);
            sectionEl.appendChild(castEl);
            if (keep.cast !== undefined) castStrip.focus(Math.min(keep.cast, castList.length - 1), true);
        }
        if (oldCast) oldCast.dispose();
        inner.appendChild(sectionEl);
        zones = ["btns"];
        if (seasonRow) zones.push("seasons");
        if (epStrip && epStrip.items.length) zones.push("eps");
        extras.forEach(function (x) { zones.push(x.id); });
        if (castStrip) zones.push("cast");
        zone = zones.indexOf(keepZone) >= 0 ? keepZone : "btns";
        paint();
    }
    function makeEp(ep) {
        var c = el("div", "ep"), art = el("div", "ep__art"), key = item.id + "|" + ep.id;
        var owner = item, my = token, season = seasonKeys[seasonIndex], request = 0, loads = [], lastArt = "";
        var num = el("div", "ep__n"), title = el("div", "ep__t"), desc = el("div", "ep__d");
        c.appendChild(art); c.appendChild(num); c.appendChild(title); c.appendChild(desc);
        c._dispose = function () { request++; loads.forEach(function (cancel) { cancel(); }); loads = []; lastArt = ""; };
        c._refresh = function () {
            var r = D.resumeOf(key), seen = D.watched(owner, ep), badge = art.querySelector(".ep__seen"), bar = art.querySelector(".card__bar");
            if (badge) art.removeChild(badge); if (bar) art.removeChild(bar);
            c.classList.toggle("is-seen", !!seen);
            if (seen) art.appendChild(el("div", "ep__seen", TV.icon("check", 20) + esc(T("Watched"))));
            else if (r && r.dur) { var b = el("div", "card__bar"); b.innerHTML = "<i style='width:" + Math.round(100 * Math.min(1, r.pos / r.dur)) + "%'></i>"; art.appendChild(b); }
            num.innerHTML = esc(T("Episode {n}", { n: ep.episode })) + (ep.dur ? " · " + esc(TV.runtime(Math.round(ep.dur / 60))) : "") + (ep.fromStremio ? " · Stremio" : "");
            title.textContent = ep._name || ep.title || T("Episode {n}", { n: ep.episode });
            desc.textContent = ep._plot || ep.plot || "";
            if (c._loaded) c._art();
        };
        c._art = function () {
            var m = meta || {}, info = providerArt;
            var stills = TV.imageUrls([ep._still, ep.image]), landscapes = TV.imageUrls([m.backdrops, m.backdrop, info.backdrop_path, info.backdrop, owner.backdrop]);
            var posters = TV.imageUrls([m.posters, m.poster, info.cover_big, info.cover, info.movie_image, owner.poster]);
            var sig = JSON.stringify([stills, landscapes, posters, TV.SMALL]);
            if (sig === lastArt) return;
            c._dispose(); lastArt = sig;
            var draw = request;
            function current() { return isOpen && my === token && item === owner && draw === request && seasonKeys[seasonIndex] === season; }
            function show(im, url) {
                if (!current()) return;
                var old = art.querySelector(".artwork-episode-img");
                if (old) art.removeChild(old);
                im.className = "artwork-episode-img";
                art.insertBefore(im, art.firstChild);
            }
            function posterFallback() {
                loads.push(TV.loadImage(posters, { size: "w500", decode: false, current: current, onload: show }));
            }
            function landscapeFallback() {
                loads.push(TV.loadImage(landscapes, { size: "w780", minAspect: 1.2, decode: false, current: current, onload: show, onerror: posterFallback }));
            }
            // Keep the higher-resolution still option and the Light Mode size.
            loads.push(TV.loadImage(stills, { size: TV.SMALL ? "w300" : "original", minAspect: 1.2, decode: false, current: current, onload: show, onerror: landscapeFallback }));
        };
        c._refresh();
        return c;
    }
    var drawFrame = 0;
    function drawSoon() {
        if (drawFrame) return;
        drawFrame = requestAnimationFrame(function () { drawFrame = 0; if (isOpen) draw(); });
    }
    function makePerson(c) {
        var d = el("div", "pcard"), ph = el("div", "pcard__photo");
        ph.textContent = String(c.name || "").split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2).toUpperCase();
        d.appendChild(ph);
        d.appendChild(el("div", "pcard__name", esc(c.name)));
        d.appendChild(el("div", "pcard__role", esc(c.role || "")));
        d._art = function () { TV.photoBox(ph, c.photo, c.name, "w185"); };
        d._dispose = function () { TV.cancelPhoto(ph); };
        return d;
    }
    function enrichSeason() {
        var k = seasonKeys[seasonIndex];
        if (!tmdbTv || !k) return;
        var my = token, tvId = tmdbTv;
        TV.meta.season(tvId, k).then(function (s) {
            if (!s || my !== token || tvId !== tmdbTv) return;
            var changed = false;
            (seasons[k] || []).forEach(function (ep) {
                var x = s.eps[ep.episode];
                if (!x) return;
                ep._name = x.name; ep._plot = x.overview; if (TV.imageUrl(x.still)) ep._still = TV.imageUrl(x.still); if (!ep.dur && x.runtime) ep.dur = x.runtime * 60;
                changed = true;
            });
            if (changed && seasonKeys[seasonIndex] === k) drawSoon();
        });
    }
    function extraOf(z) { for (var i = 0; i < extras.length; i++) if (extras[i].id === z) return extras[i]; return null; }
    function stripOf(z) { if (z === "eps") return epStrip; if (z === "cast") return castStrip; var x = extraOf(z); return x ? x.strip : null; }
    function topIn(e) { var y = 0; while (e && e !== inner) { y += e.offsetTop; e = e.offsetParent; } return y; }
    function paint() {
        if (zone === "btns") btnNav.refocus(); else btnNav.blur();
        seasonEls.forEach(function (c, i) { c.classList.toggle("is-current", i === seasonIndex); c.classList.toggle("is-focused", zone === "seasons" && i === seasonIndex); });
        /* Many seasons (#49: 17 on a portal): the row follows the season chosen, the ones past the screen's edge came into
           view no more, and changing season seemed to change nothing */
        var sc = seasonEls[seasonIndex];
        if (seasonRow && sc) {
            var vw = 1728, x = Math.max(0, Math.min(sc.offsetLeft + sc.offsetWidth / 2 - vw / 2, seasonRow.scrollWidth - vw));
            seasonRow.style.transform = x > 0 ? "translateX(" + (-Math.round(x)) + "px)" : "";
        }
        if (epStrip) epStrip.setActive(zone === "eps");
        extras.forEach(function (x) { x.strip.setActive(zone === x.id); });
        if (castStrip) castStrip.setActive(zone === "cast");
        scrollDetail();
    }
    function scrollDetail() {
        var y = 0;
        if (zone === "seasons" || zone === "eps") {
            // Show the season selector and the whole episode row, not the
            // season selector at the top of the screen. Use the actual
            // unscaled card height, including its text, and match the
            // section's 96px side padding on the 1080px design surface.
            // Both zones share the same target, so Down/Up does not jump.
            var row = epStrip && epStrip.items.length ? epStrip.strip : seasonRow;
            if (row) y = topIn(row) + row.offsetHeight - (1080 - 96);
        } else {
            // Other detail rows keep their existing navigation.
            var target = zone === "cast" ? castEl : (extraOf(zone) ? extraOf(zone).strip.root : null);
            if (target) y = topIn(target) - 110;
        }
        var transform = "translateY(" + (-Math.max(0, y)) + "px)";
        if (inner.style.transform !== transform) inner.style.transform = transform;
    }

    function firstEp() { var k = seasonKeys[0]; return k ? seasons[k][0] : null; }
    function findEp(id) { for (var i = 0; i < seasonKeys.length; i++) { var l = seasons[seasonKeys[i]]; for (var j = 0; j < l.length; j++) if (l[j].id === id) return l[j]; } return null; }
    function nextEp(ep) { var all = allEps(), i = all.indexOf(ep); return i >= 0 ? all[i + 1] || null : null; }

    /* ---------- OK held ---------- */
    function titleMenu() {
        var it = item, items = [];
        if (it.kind === "movie") {
            var done = D.watched(it);
            items.push({ label: done ? T("Mark as Unwatched") : T("Mark as Watched"), icon: "eyeCheck", run: function () { D.markWatched(it, null, !done); draw(); } });
        } else if (seasonKeys.length) {
            var all = allEps(), allDone = all.every(function (e) { return D.watched(it, e); });
            items.push({ label: allDone ? T("Mark Series as Unwatched") : T("Mark Series as Watched"), icon: "eyeCheck", run: function () { D.markWatched(it, all, !allDone); draw(); } });
        }
        items.push({ label: T("Hide This Title"), icon: "eyeOff", run: function () { hide(it); } });
        TV.menu(it.title || it.name, items);
    }
    function epMenu(ep) {
        if (!ep) return;
        var done = D.watched(item, ep), k = seasonKeys[seasonIndex], sd = seasonDone(k);
        var items = [
            { label: done ? T("Mark as Unwatched") : T("Mark as Watched"), icon: "eyeCheck", run: function () { D.markWatched(item, [ep], !done); draw(); } },
            { label: sd ? T("Mark Season {n} as Unwatched", { n: k }) : T("Mark Season {n} as Watched", { n: k }), icon: "eyeCheck", run: function () { D.markWatched(item, seasons[k], !sd); draw(); } }
        ];
        // its versions: the playlist's, then the streams of your Stremio addons (the next episodes then take the same)
        var sUrl = TV.stremio && TV.stremio.account() ? epStremioUrl(ep) : "";
        if (sUrl) items.unshift({ label: T("Versions"), icon: "quality", run: function () {
            TV.stremio.versions(sUrl).then(function (r) { epVersions(ep, sUrl, r.playable, r.others || []); }, function (e) { TV.toast(e.message); });
        } });
        TV.menu(T("S{s} E{e}", { s: ep.season, e: ep.episode }) + " · " + (ep._name || ep.title || ""), items);
    }
    function epVersions(ep, sUrl, st, others) {
        others = others || [];
        var it = item, fromPl = !ep.fromStremio && !isStremio(ep), pref = !fromPl || seriesPrefers(it), items = [];
        if (fromPl) {
            items.push({ header: srcName(it) });
            items.push({ label: T("S{s} E{e}", { s: ep.season, e: ep.episode }) + (ep._name || ep.title ? " · " + (ep._name || ep.title) : ""), check: !pref, focus: !pref, run: function () {
                setSeriesPrefers(it, false); TV.stremio.forget(sUrl);
                TV.toast(T("Version changed: {name}", { name: srcName(it) })); draw();
            } });
        }
        if (!st.length && !others.length && !fromPl) { TV.toast(T("Your Stremio addons found nothing that plays on a TV for this title.")); return; }
        if (st.length || others.length) items.push({ header: "Stremio" });
        if (st.length) {
            var cur = TV.stremio.chosen(sUrl);
            st.forEach(function (x, i) {
                var on = pref && (cur ? x.link === cur : i === 0);
                items.push({ label: x.label, check: on, focus: on, run: function () {
                    TV.stremio.choose(sUrl, x);
                    if (fromPl) setSeriesPrefers(it, true);
                    TV.toast(T("Version changed: {name}", { name: x.label }));
                    draw();
                } });
            });
        }
        items = items.concat(othersItems(others));
        TV.menu(T("Versions"), items);
    }
    function hide(it) {
        TV.alert({ title: T("Hide “{name}”?", { name: it.title || it.name }), message: T("It will no longer appear anywhere in APL TV. You can bring it back in Settings, Hidden Titles."), buttons: [
            { label: T("Cancel") },
            { label: T("Hide"), run: function () { D.setHidden(it, true); TV.toast(T("“{name}” is hidden", { name: it.title || it.name })); history = []; close(); } }
        ] });
    }


    /* ---------- Stremio in every title's Versions ---------- */
    function isStremio(v) { return /^stremio:/.test(String((v && v.url) || "")); }
    /* The playlist's versions of a title (not the Stremio catalog's copy of it, whose streams come below) */
    function playlistVersions(it) {
        var vs = it.versions && it.versions.length ? it.versions : [it];
        return vs.filter(function (v) { return !isStremio(v); });
    }
    /* A title's Stremio address: its own (a title of your addons' catalogs), its Stremio copy among its versions, or its
       IMDb id from TMDB. A series: kept for its episodes (the IMDb id of the show). */
    function stremioFor(it, m, my) {
        if (!TV.stremio || !TV.stremio.account() || it !== item) return;
        if (it.kind === "series") {
            var sid = it.seriesId && /^tt\d+$/.test(it.seriesId) && isStremioSrc(it) ? it.seriesId : (m && m.imdbId) || "";
            if (sid && it._imdb !== sid) { it._imdb = sid; if (Object.keys(seasons).length) addStremioEps(it, my); }
            return;
        }
        var vs = it.versions || [], own = isStremio(it) ? it : vs.filter(isStremio)[0];
        var url = own ? own.url : m && m.imdbId ? TV.stremio.urlFor("movie", m.imdbId) : "";
        if (!url || it._sUrl === url) return;
        it._sUrl = url; it._streams = null; it._others = null;
        // as each addon answers: the slowest one does not hold the others back
        function got(r) { if (my !== token) return; it._streams = r.playable; it._others = r.others || []; drawSoon(); }
        TV.stremio.versions(url, got).then(got,
            function (e) { TV.log("stremio versions: " + e.message); it._streams = []; it._others = []; });
    }
    function isStremioSrc(it) { var s = D.sourceOf(it); return !!s && s.type === "stremio"; }
    function srcName(v) { var s = D.sourceOf(v); return (s && s.name) || T("Playlist"); }
    /* A stream the screen cannot play by itself: said so, with what to do */
    /* A stream this TV cannot play: a torrent without Stremio's app on the TV (install it), a link needing headers */
    function othersItems(list) {
        return list.map(function (x) {
            return { label: x.label + " · " + (x.why === "torrent" ? T("Install Stremio") : T("Needs a Streaming Server")), run: function () {
                TV.alert({ title: x.why === "torrent" ? T("A Torrent") : T("A Protected Link"),
                           message: T("To play torrents, install the Stremio app on this TV (APL TV then uses its torrent engine), or set a debrid service in this addon's settings.") });
            } };
        });
    }
    function versionsMenu(it, pl, st, others) {
        others = others || [];
        var items = [], url = it._sUrl, pref = url && TV.stremio.prefers(url);
        var groups = {}, order = [];
        pl.forEach(function (v) { var n = srcName(v); if (!groups[n]) { groups[n] = []; order.push(n); } groups[n].push(v); });
        order.forEach(function (n) {
            if (st.length || order.length > 1) items.push({ header: n });
            groups[n].forEach(function (v) {
                var c = D.catOf(v), q = (String(v.name).match(/\b(4K|UHD|FHD|HD|MULTI|VOSTFR|VF|VO|HDR)\b/gi) || []).join(" ");
                items.push({ label: [c.tag, q, c.name].filter(Boolean).join(" · ") || v.name, check: v === item && !pref, focus: v === item && !pref, run: function () {
                    if (url) TV.stremio.forget(url);
                    if (v === item) { if (pref) { TV.toast(T("Version changed: {name}", { name: n })); draw(); } return; }
                    // the page opens again on this version: its own links, remembered for next time
                    var vs = it.versions; v.versions = vs;
                    D.preferVersion(v);
                    token++;
                    open(v, { back: true, onClose: onCloseCb });
                    TV.toast(T("Version changed: {name}", { name: [c.tag, q].filter(Boolean).join(" · ") || c.name || v.name }));
                } });
            });
        });
        if (st.length || others.length) items.push({ header: "Stremio" });
        if (st.length) {
            st.forEach(function (x, i) {
                var on = pref ? TV.stremio.isPick(url, x) : !pl.length && i === 0;
                items.push({ label: x.label, check: on, focus: on, run: function () {
                    // chosen, not played: Play then plays it (and next time too)
                    TV.stremio.choose(url, x);
                    TV.toast(T("Version changed: {name}", { name: x.label }));
                    draw();
                } });
            });
        }
        items = items.concat(othersItems(others));
        TV.menu(T("Versions"), items);
    }
    /* Play: the playlist's version, unless a Stremio one was chosen for this title, or the playlist has none */
    function playUrl(it) {
        if (it._sUrl && (TV.stremio.prefers(it._sUrl) || !playlistVersions(it).length)) return it._sUrl;
        return D.vodUrl(it);
    }
    /* A series of the playlist: an episode's Stremio address, and whether Stremio was chosen for this series */
    function epStremioUrl(ep) {
        if (isStremio(ep)) return ep.url;
        return item && item._imdb && TV.stremio ? TV.stremio.urlFor("series", item._imdb + ":" + ep.season + ":" + ep.episode) : "";
    }
    function seriesPrefs() { return TV.load("stremioSeries", {}) || {}; }
    function seriesPrefers(it) { return !!seriesPrefs()[it.id]; }
    function setSeriesPrefers(it, on) {
        var p = seriesPrefs(), k = Object.keys(p);
        if (on) { if (k.length > 300) delete p[k[0]]; p[it.id] = 1; } else delete p[it.id];
        TV.save("stremioSeries", p);
    }
    /* The episodes your playlist misses, from Stremio (a whole season too): they play from Stremio */
    function addStremioEps(it, my) {
        TV.stremio.episodes(it._imdb).then(function (list) {
            if (my !== token || it !== item || !list.length) return;
            var have = {}, added = 0;
            Object.keys(seasons).forEach(function (k) { seasons[k].forEach(function (e) { have[(+e.season) + ":" + (+e.episode)] = 1; }); });
            var now = Date.now();
            list.forEach(function (e) {
                if (have[e.season + ":" + e.episode] || (e.released && Date.parse(e.released) > now)) return;
                e.fromStremio = true;
                (seasons[e.season] = seasons[e.season] || []).push(e);
                added++;
            });
            if (!added) return;
            Object.keys(seasons).forEach(function (k) { seasons[k].sort(function (a, b) { return a.episode - b.episode; }); });
            var cur = seasonKeys[seasonIndex];
            seasonKeys = Object.keys(seasons).filter(function (k) { return seasons[k].length; }).sort(function (a, b) { return a - b; });
            seasonIndex = Math.max(0, seasonKeys.indexOf(cur));
            drawSoon();
        });
    }

    /* ---------- playing ---------- */
    function play(it, start) {
        var title = (meta && meta.title) || it.title || it.name;
        TV.osd.vod({ url: playUrl(it), item: it, title: title, sub: it.year ? String(it.year) : "", resumeKey: it.id, start: start || 0,
                     onClose: function () { if (isOpen) draw(); } });
    }
    function playEp(ep, start, via) {
        var it = item, title = (meta && meta.title) || it.title || it.name;
        var sub = T("S{s} E{e}", { s: ep.season, e: ep.episode }) + ((ep._name || ep.title) ? " · " + (ep._name || ep.title) : "");
        var key = it.id + "|" + ep.id, n = nextEp(ep), all = allEps(), p = all[all.indexOf(ep) - 1] || null;
        function label(e) { return T("S{s} E{e}", { s: e.season, e: e.episode }) + ((e._name || e.title) ? " · " + (e._name || e.title) : ""); }
        if (!start) { var r = D.resumeOf(key); if (r && !r.done && r.pos > 60) start = r.pos; }
        // Stremio chosen for this series (or an episode only Stremio has): from Stremio
        var url = via || (ep.fromStremio || isStremio(ep) ? ep.url : seriesPrefers(it) && epStremioUrl(ep)) || D.vodUrl(it, ep);
        TV.osd.vod({ url: url, item: it, ep: ep, title: title, sub: sub, resumeKey: key, start: start || 0,
            next: n ? { ep: n, label: label(n) } : null,
            prev: p ? { ep: p, label: label(p) } : null,
            onEpisode: function (e) { playEp(e, 0); },
            onClose: function () { if (isOpen) draw(); } });
    }

    var screen = {
        key: function (code) {
            var K = TV.KEY, zi = zones.indexOf(zone);
            if (TV.isBack(code)) { if (zone !== "btns") { zone = "btns"; paint(); return; } close(); return; }
            if (code === K.DOWN) { if (zi < zones.length - 1) { zone = zones[zi + 1]; TV.sound.tick(); paint(); } else TV.sound.edge(); return; }
            if (code === K.UP) { if (zi > 0) { zone = zones[zi - 1]; TV.sound.tick(); paint(); } else TV.sound.edge(); return; }
            if (zone === "btns") { btnNav.key(code); return; }
            if (zone === "seasons") {
                if (code === K.LEFT || code === K.RIGHT) {
                    var n = seasonIndex + (code === K.LEFT ? -1 : 1);
                    if (n < 0 || n >= seasonKeys.length) { TV.sound.edge(); return; }
                    seasonIndex = n; TV.sound.tick();
                    var eps = seasons[seasonKeys[seasonIndex]] || [];
                    epStrip.items = eps; epStrip.index = 0; epStrip.scroll = 0; epStrip._season = seasonKeys[seasonIndex]; epStrip.build(); epStrip.focus(0, true);
                    paint(); enrichSeason();
                }
                return;
            }
            var s = stripOf(zone);
            if (s && (code === K.LEFT || code === K.RIGHT)) {
                // Newly built episode cards can have taller descriptions.
                var count = zone === "eps" ? s.cards.length : 0;
                if (!s.move(code === K.LEFT ? -1 : 1)) TV.sound.edge();
                else if (zone === "eps" && s.cards.length !== count) scrollDetail();
            }
        },
        ok: function () {
            if (zone === "btns") { btnNav.ok(); return; }
            if (zone === "seasons") { if (zones.indexOf("eps") >= 0) { zone = "eps"; paint(); } return; }
            if (zone === "cast") { var who = castStrip && castStrip.current(); if (who) TV.person.open(who, item); return; }
            if (zone === "eps") { var ep = epStrip && epStrip.current(); if (ep) playEp(ep, 0); return; }
            var x = extraOf(zone), t = x && x.strip.current();
            if (t) open(t, { push: true });
        },
        canHold: function () { return zone === "btns" || zone === "eps" || !!extraOf(zone); },
        longOk: function () {
            if (zone === "eps") { epMenu(epStrip && epStrip.current()); return; }
            var x = extraOf(zone);
            if (x) { var t = x.strip.current(); if (t) TV.titleMenu(t, function () { extraLists = {}; loadExtras(token); drawSoon(); }); return; }
            titleMenu();
        }
    };

    // your Stremio addons were found to play more titles: the rows under the title are made again
    D.onChange(function (w) { if (w === "virtual" && isOpen && meta) { extraLists = {}; loadExtras(token); } });

    TV.detail = { open: open, close: close, isOpen: function () { return isOpen; },
        play: function (it, start) { if (it.kind === "movie") { item = it; meta = null; TV.meta.lookup(it).then(function (m) { meta = m; }); play(it, start); } else open(it); },
        /* Another version of what is playing (its sound in your language): the movie, or the same episode, at that moment */
        playVersion: function (v, ep, pos) {
            if (v.kind === "movie" || !ep) { item = v; meta = null; TV.meta.lookup(v).then(function (m) { meta = m; }); play(v, pos); if (isOpen) draw(); return; }
            open(v, { back: true, playEp: { season: ep.season, episode: ep.episode, pos: pos } });
        } };
})(window);
