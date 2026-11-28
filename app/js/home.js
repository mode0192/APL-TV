/* ============================================================
   home.js: Home, Apple TV / Netflix style.
   A large featured title at the top (backdrop, logo, IMDb rating, plot,
   Play / More Info; a new one every 10 s), then rows: Continue Watching,
   Favorite Channels (what's on now), My List, Trending (this week),
   New Movies and Series (out this year or last year), Top Rated.
   The backdrop follows the title you are on.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    var HOME_GENRES = [{ kind: "movies", id: 28 }, { kind: "movies", id: 35 }, { kind: "series", id: 18 }, { kind: "series", id: "x:anime" }, { kind: "movies", id: 53 },
                       { kind: "movies", id: 878 }, { kind: "series", id: "x:kdrama" }, { kind: "movies", id: 16 }, { kind: "series", id: 35 }, { kind: "movies", id: 27 },
                       { kind: "series", id: "x:netflix" }, { kind: "movies", id: "x:anime" }, { kind: "movies", id: "x:classic" }];
    var genreNames = {}, genresAsked = false;
    var root, page, heroEl, rowsEl, heroNav, strips = [], zone = -1, featured = [], heroIndex = 0, heroTimer = null, heroBgRequest = 0, visible = false, dirty = true;

    function bannerEnabled() { return TV.pref("homeFeatured") !== false; }
    function clearFeaturedBackground() {
        if (TV.clearBg) TV.clearBg(); else TV.bg("");
    }

    function build() {
        root = TV.$("v-home");
        root.innerHTML = "";
        page = el("div", "home");
        heroEl = el("div", "hero");
        rowsEl = el("div", "rows");
        page.appendChild(heroEl); page.appendChild(rowsEl);
        root.appendChild(page);
    }

    function empty() {
        clearInterval(heroTimer); heroTimer = null;
        featured = []; heroIndex = 0; zone = -1;
        page.classList.remove("is-rows");
        page.style.transform = "translateY(0)";
        clearTimeout(rowTimer); rowTimer = null; rowQueue = []; emptyRows = null;
        page.innerHTML = "";
        var e = el("div", "empty");
        e.style.top = "300px";
        e.innerHTML = "<div class='empty__title'>" + esc(T("Welcome to APL TV")) + "</div><div class='empty__text'>" +
            esc(T("Add your M3U playlist or your Xtream account: scan a QR code with your phone, or type it with the remote. Or your own media server: Jellyfin, Emby, Plex.")) + "</div>";
        var b1 = el("div", "btn btn--primary", TV.icon("phone", 30) + esc(T("Add from Your Phone")));
        var b2 = el("div", "btn", TV.icon("keyboard", 30) + esc(T("Use the Remote")));
        var b3 = el("div", "btn", TV.icon("film", 30) + esc(T("Your Media Server")));
        e.appendChild(b1); e.appendChild(b2); e.appendChild(b3);
        page.appendChild(e);
        heroNav = new TV.Nav({ onSelect: function (i) { if (i === 0) TV.setup.phone(); else if (i === 1) TV.setup.remote(); else TV.setup.media(); } });
        heroNav.setTiles([b1, b2, b3]);
        if (TV.ANDROID_TOUCH) [b1, b2, b3].forEach(function (button, i) {
            button.addEventListener("click", function () {
                if (!visible || TV.topNav() !== TV.shell.screen || !heroNav || heroNav.tiles[i] !== button) return;
                if (TV.shell.focusOn() !== "view") TV.shell.toView();
                heroNav.focus(i);
                heroNav.ok();
            });
        });
        heroNav.blur();
        strips = [];
        TV.bg("");
    }

    /* ---------- featured ----------
       What everyone watches this week (TMDB's trending titles found in your catalog), two movies for one
       series. Until that list is known (or without a TMDB key): the new releases of your catalog. The
       label says which, so a 2015 movie is never called new. Hidden categories, themes, titles and adult
       content are left out (data.js). */
    var why = {};
    function interleave(m, s, tag) {
        var out = [];
        for (var i = 0; i < Math.max(m.length, s.length); i++) { if (m[i]) out.push(m[i]); if (s[i] && out.length % 3 === 2) out.push(s[i]); }
        out.forEach(function (x) { why[x.id] = tag; });
        return out;
    }
    function pickFeatured() {
        why = {};
        // little memory (core.js TV.SMALL): the new releases only (the trending titles need the whole catalog indexed)
        var out = TV.SMALL ? [] : interleave(D.itemsIn("movies", "trend").slice(0, 12), D.itemsIn("series", "trend").slice(0, 8), "trend");
        if (out.length < 6) out = out.concat(interleave(D.itemsIn("movies", "new").slice(0, 12), D.itemsIn("series", "new").slice(0, 8), "new").filter(function (x) { return out.indexOf(x) < 0; }));
        // titles already known to have an adult rating stay out of the banner (see TV.meta.bannerSafe)
        return out.filter(function (x) { return !TV.meta.bannerKnown || TV.meta.bannerKnown(x) !== false; }).slice(0, 12);
    }
    function backdrops(it, m) { return TV.imageUrls([m && m.backdrops, m && m.backdrop, it && it.backdrop]); }
    /* The backdrop of a banner title, only once its rating is known to be fine; an adult-rated one leaves */
    function heroBg(item, urls) {
        if (!bannerEnabled() || !visible || zone !== -1 || featured[heroIndex] !== item) return;
        var my = ++heroBgRequest;
        function ready(ok) {
            if (my !== heroBgRequest || !bannerEnabled() || !visible || zone !== -1 || featured[heroIndex] !== item) return;
            if (!ok) { dropFeatured(item); return; }
            // An empty set clears the previous title instead of keeping unrelated artwork.
            TV.bg(urls);
        }
        if (!TV.meta.bannerSafe) { ready(true); return; }
        TV.meta.bannerSafe(item).then(ready);
    }
    function dropFeatured(item) {
        var i = featured.indexOf(item);
        if (i < 0) return;
        featured.splice(i, 1);
        if (!featured.length) { dirty = true; if (visible) render(); return; }
        if (heroIndex >= featured.length) heroIndex = 0;
        if (i === heroIndex || heroIndex >= featured.length) drawHero(featured[heroIndex]);
    }
    function kickerOf(item) {
        var s = item.kind === "series";
        if (why[item.id] === "trend") return s ? T("Trending Show") : T("Trending Movie");
        return s ? T("New Series") : T("New Movie");
    }
    function drawHero(item) {
        heroEl.innerHTML = "";
        if (!item || !bannerEnabled()) return;
        var kicker = el("div", "hero__kicker", esc(kickerOf(item)));
        var title = el("div", "hero__title", esc(item.title || item.name));
        var meta = el("div", "hero__meta", item.year ? "<span>" + item.year + "</span>" : "");
        var desc = el("div", "hero__desc", esc(item.plot || ""));
        var btns = el("div", "hero__btns");
        var r = D.resumeOf(item.id);
        var play = el("div", "btn btn--primary", TV.icon("play", 28) + esc(r && r.pos > 60 ? T("Resume") : (item.kind === "series" ? T("Episodes") : T("Play"))));
        var more = el("div", "btn", TV.icon("info", 28) + esc(T("More Info")));
        btns.appendChild(play); btns.appendChild(more);
        [kicker, title, meta, desc, btns].forEach(function (n) { heroEl.appendChild(n); });
        var dots = el("div", "hero__dots");
        featured.forEach(function (f, i) { dots.appendChild(el("i", i === heroIndex ? "is-on" : "")); });
        heroEl.appendChild(dots);
        heroNav = new TV.Nav({ onSelect: function (i) { if (i === 0 && item.kind === "movie") TV.detail.play(item); else TV.detail.open(item); } });
        heroNav.setTiles([play, more], heroNav && zone === -1 ? 0 : 0);
        if (zone !== -1) heroNav.blur();
        heroBg(item, backdrops(item, TV.meta.known && TV.meta.known(item)));
        TV.meta.lookup(item).then(function (m) {
            if (!m || featured[heroIndex] !== item) return;
            if (m.logo) { var im = el("img", "hero__logo"); im.src = m.logo; im.onload = function () { if (title.parentNode) title.parentNode.replaceChild(im, title); }; }
            var bits = [];
            if (m.imdb) bits.push(TV.meta.imdbBadge(m.imdb));
            if (m.year || item.year) bits.push("<span>" + (m.year || item.year) + "</span>");
            if (m.genres.length) bits.push("<span>" + esc(m.genres.slice(0, 2).join(", ")) + "</span>");
            if (m.runtime && item.kind === "movie") bits.push("<span>" + esc(TV.runtime(m.runtime)) + "</span>");
            if (m.seasons) bits.push("<span>" + esc(m.seasons > 1 ? T("{n} seasons", { n: m.seasons }) : T("1 season")) + "</span>");
            meta.innerHTML = bits.join("<span class='dot'></span>");
            TV.meta.certs(item.kind === "series" ? "tv" : "movie", m.tmdbId).then(function (c) {
                var age = TV.meta.certBadge(c);
                if (age && featured[heroIndex] === item) meta.innerHTML = [age].concat(bits).join("<span class='dot'></span>");
            });
            if (m.overview) desc.textContent = m.overview;
            heroBg(item, backdrops(item, m));
        });
    }
    function rotate() {
        clearInterval(heroTimer); heroTimer = null;
        if (!bannerEnabled() || !featured.length) return;
        heroTimer = setInterval(function () {
            if (!visible || zone !== -1 || !featured.length || TV.topNav() !== TV.shell.screen || TV.shell.focusOn() !== "view") return;
            heroIndex = (heroIndex + 1) % featured.length;
            drawHero(featured[heroIndex]);
            heroNav.refocus();
        }, 10000);
    }

    /* ---------- rows ---------- */
    var rowQueue = [], rowTimer = null, emptyRows = null;
    function addRow(title, items, kind, opts) {
        if (!items.length) return;
        if (strips.length >= 3 && !(opts && opts.now)) {             // below the fold: a moment later
            rowQueue.push([title, items, kind, opts]);
            if (!rowTimer) rowTimer = setTimeout(nextRow, 30);
            return;
        }
        makeRow(title, items, kind, opts);
    }
    function nextRow() {
        rowTimer = null;
        var r = rowQueue.shift();
        if (!r) return;
        makeRow(r[0], r[1], r[2], r[3]);
        if (rowQueue.length) rowTimer = setTimeout(nextRow, 30);
    }
    function makeRow(title, items, kind, opts) {
        opts = opts || {};
        if (emptyRows && emptyRows.parentNode) emptyRows.parentNode.removeChild(emptyRows);
        emptyRows = null;
        var s = new TV.Strip({
            title: title, sub: opts.sub, items: items, kind: kind, height: kind === "poster" ? 440 : kind === "channel" ? 290 : 300,
            make: opts.make || function (it) { return kind === "channel" ? TV.card.channel(it) : TV.card.poster(it); },
            onFocus: function (i, it) { focusItem(it, kind); }
        });
        s.kindOf = kind; s.opts = opts;
        // Late TMDB results enter their configured position, not the bottom.
        var selected = strips[zone], at = strips.length;
        while (at > 0 && strips[at - 1].opts.order > opts.order) at--;
        rowsEl.insertBefore(s.root, strips[at] ? strips[at].root : null);
        strips.splice(at, 0, s);
        if (selected) {
            var before = zone; zone = strips.indexOf(selected);
            if (visible && zone !== before) paint();
        }
    }
    function currentRowItem(it) {
        var selected = strips[zone] && strips[zone].current();
        return visible && zone >= 0 && selected && (selected.item || selected) === it;
    }
    var bgSoon = TV.debounce(function (it) {
        if (!it || !currentRowItem(it)) return;
        if (it.kind === "movie" || it.kind === "series") {
            TV.bg(backdrops(it, TV.meta.known && TV.meta.known(it)));
            TV.meta.lookup(it).then(function (m) { if (m && currentRowItem(it)) TV.bg(backdrops(it, m)); });
        }
    }, 800);
    function focusItem(it, kind) { if (kind === "channel") return; bgSoon(it.item || it); }

    /* A row has a stable ID, not a translated title or an array index.
       No layout preference means the original automatic Home. The first edit
       saves an explicit layout, including rows which currently have no items. */
    function categoryId(kind, id) { return "cat:" + kind + ":" + id; }
    function categoryRows(kind) {
        var cat = D.catalog(), part = cat && cat[kind];
        return (part ? part.cats : []).filter(function (c) {
            return !c.off && (TV.pref("showAdult") || !c.adult) && (kind === "live" || !D.catNameHidden || !D.catNameHidden(c.name));
        });
    }
    function continueCard(x) {
        var r = x.resume, sub = r.upNext ? T("Up Next") + " · " + (r.epLabel || "") : (r.epLabel || (r.dur ? T("{n} min left", { n: Math.max(1, Math.round((r.dur - r.pos) / 60)) }) : ""));
        return TV.card.wide(x.item, { sub: sub, progress: r.upNext ? 0 : (r.dur ? r.pos / r.dur : 0) });
    }
    function layout() {
        var defs = Object.create(null), defaults = [], small = TV.SMALL, N = small ? 20 : 30, favs = D.favChannels();
        function define(id, title, kind, items, opts) {
            opts = opts || {};
            var d = { id: id, title: title, kind: kind, items: items, opts: opts, available: !opts.heavy || !small, category: opts.category || "", late: !!opts.late };
            defs[id] = d;
            if (!opts.custom) defaults.push({ id: id, hidden: !!opts.hidden });
            return d;
        }
        function vod(id, title, kind, key, opts) {
            define(id, title, "poster", function () { return D.itemsIn(kind, key).slice(0, opts && opts.heavy ? 30 : N); }, opts);
        }
        define("continue", T("Continue Watching"), "wide", function () { return D.continueWatching(); }, { make: continueCard });
        define("favorites", T("Favorite Channels"), "channel", function () { return favs.slice(0, 40); }, { sub: T("Live now") });
        define("recent-channels", T("Recently Watched Channels"), "channel", function () { return D.recentChannels().slice(0, 20); }, { hidden: favs.length > 0 });
        define("my-list", T("My List"), "poster", function () { return D.itemsIn("movies", "mylist").concat(D.itemsIn("series", "mylist")); });
        define("recent-watched", T("Recently Watched"), "poster", function () { return D.recentlyWatched().slice(0, 30); });
        vod("trending-movies", T("Trending Movies"), "movies", "trend", { heavy: true, sub: T("This week") });
        vod("trending-series", T("Trending Series"), "series", "trend", { heavy: true, sub: T("This week") });
        vod("new-movies", T("New Movies"), "movies", "new");
        vod("new-series", T("New Shows"), "series", "new");
        vod("top-movies", T("Top Rated Movies"), "movies", "top", { heavy: true, late: true });
        vod("top-series", T("Top Rated Series"), "series", "top", { heavy: true, late: true });
        var saved = TV.pref("homeRows"), auto = categoryRows("live").filter(function (c) { return !c.adult && c.count >= 3; }).slice(0, small ? 1 : favs.length ? 2 : 4);
        auto.forEach(function (c) { defaults.push({ id: categoryId("live", c.id), hidden: false }); });
        var selected = Object.create(null);
        (Array.isArray(saved) ? saved : defaults).forEach(function (e) { if (e && typeof e.id === "string") selected[e.id] = true; });
        // Provider categories are resolved only from the currently allowed catalog.
        // IDs are scoped by media type as some servers reuse category IDs.
        ["live", "movies", "series"].forEach(function (kind) {
            categoryRows(kind).forEach(function (c) {
                if (!selected[categoryId(kind, c.id)]) return;
                var live = kind === "live";
                define(categoryId(kind, c.id), c.name, live ? "channel" : "poster", function () {
                    return live ? D.channelsIn(c.id).slice(0, 24) : D.itemsIn(kind, c.id).slice(0, N);
                }, { custom: true, category: kind, sub: live ? T("Live now") : kind === "series" ? T("Series") : "" });
            });
        });
        var names = { 28: T("Action"), 35: T("Comedy"), 18: T("Drama"), 53: T("Thriller"), 878: T("Science Fiction"), 16: T("Animation"), 27: T("Horror"),
            "x:anime": T("Anime"), "x:kdrama": T("K-drama"), "x:netflix": "Netflix", "x:classic": T("Classic Movies") };
        HOME_GENRES.forEach(function (g) {
            var k = g.kind + g.id;
            define("genre:" + g.kind + ":" + g.id, genreNames[k] || names[g.id], "poster", function () {
                return genreNames[k] ? D.itemsIn(g.kind, "g:" + g.id).slice(0, 30) : [];
            }, { heavy: true, late: true, genre: true, category: "", media: g.kind, sub: g.kind === "series" ? T("Series") : "" });
        });
        var entries = Array.isArray(saved) ? saved : defaults, seen = Object.create(null);
        return entries.filter(function (e) {
            if (!e || typeof e.id !== "string" || seen[e.id]) return false;
            seen[e.id] = true; return true;
        }).map(function (e) {
            var d = defs[e.id], category = /^cat:(live|movies|series):/.exec(e.id);
            if (!d) return { id: e.id, title: e.title || e.id, hidden: !!e.hidden, available: false, category: category ? category[1] : "" };
            return { id: d.id, title: d.title, kind: d.kind, items: d.items, opts: d.opts, available: d.available,
                hidden: !!e.hidden, category: d.category, media: d.opts.media, late: d.late };
        });
    }
    function saveRows(rows) {
        TV.setPref("homeRows", rows === null ? null : rows.map(function (r) { return { id: r.id, title: r.title, hidden: !!r.hidden }; }));
        view.invalidate();
    }
    TV.homeRows = {
        list: layout,
        categories: categoryRows,
        toggle: function (id) {
            var rows = layout(), r = rows.filter(function (x) { return x.id === id; })[0];
            if (r) { r.hidden = !r.hidden; saveRows(rows); }
        },
        move: function (id, delta) {
            var rows = layout(), i = rows.map(function (r) { return r.id; }).indexOf(id), j = i + delta;
            if (i < 0 || j < 0 || j >= rows.length) return i;
            var r = rows.splice(i, 1)[0]; rows.splice(j, 0, r); saveRows(rows); return j;
        },
        add: function (kind, id) {
            if (["live", "movies", "series"].indexOf(kind) < 0) return -1;
            var c = categoryRows(kind).filter(function (x) { return x.id === id; })[0];
            if (!c) return -1;
            var rows = layout(), key = categoryId(kind, c.id), i = rows.map(function (r) { return r.id; }).indexOf(key);
            if (i < 0) { i = rows.length; rows.push({ id: key, title: c.name, hidden: false }); }
            else rows[i].hidden = false;
            saveRows(rows); return i;
        },
        remove: function (id) {
            if (!/^cat:(live|movies|series):/.test(id)) return;
            saveRows(layout().filter(function (r) { return r.id !== id; }));
        },
        reset: function () { saveRows(null); }
    };

    function appendRows(lateOnly) {
        var have = Object.create(null);
        strips.forEach(function (s) { have[s.opts.rowId] = true; });
        rowQueue.forEach(function (r) { have[r[3].rowId] = true; });
        var rows = layout();
        rows.forEach(function (r, i) {
            if (r.hidden || !r.available || have[r.id] || (lateOnly && !r.late)) return;
            var opts = { rowId: r.id, order: i, sub: r.opts.sub, make: r.opts.make };
            addRow(r.title, r.items(), r.kind, opts);
        });
        if (!genresAsked && rows.some(function (r) { return r.available && !r.hidden && r.opts && r.opts.genre; })) {
            genresAsked = true;
            Promise.all([TV.meta.genres("movie"), TV.meta.genres("tv")]).then(function (r) {
                r[0].forEach(function (g) { genreNames["movies" + g.id] = g.name; });
                r[1].forEach(function (g) { genreNames["series" + g.id] = g.name; });
                if (visible) addGenreRows(); else dirty = true;
            });
        }
    }
    function buildRows() {
        rowsEl.innerHTML = ""; emptyRows = null;
        strips = []; rowQueue = []; clearTimeout(rowTimer); rowTimer = null;
        appendRows(false);
        if (!strips.length && !rowQueue.length) {
            emptyRows = el("div", "row__title", esc(T("No Home rows to show.")));
            rowsEl.appendChild(emptyRows);
        }
    }
    function addGenreRows() {
        if (!visible || !rowsEl || !D.catalog()) { dirty = true; return; }
        appendRows(true);
        paint();
    }
    function render() {
        dirty = false;
        var cat = D.catalog();
        if (!D.sources().length || !cat) { empty(); return; }
        page.innerHTML = ""; page.appendChild(heroEl); page.appendChild(rowsEl);
        var had = featured.length;
        featured = bannerEnabled() ? pickFeatured() : [];
        if (featured.length && !had) zone = -1;
        heroIndex = Math.min(heroIndex, Math.max(0, featured.length - 1));
        if (featured.length) { heroEl.style.display = ""; rowsEl.style.paddingTop = "0"; drawHero(featured[heroIndex]); }
        else {
            heroEl.style.display = "none"; heroEl.innerHTML = "";
            rowsEl.style.paddingTop = "170px"; heroNav = null;
            if (had) clearFeaturedBackground();
        }
        buildRows();
        zone = featured.length ? Math.min(zone, strips.length - 1) : Math.max(0, Math.min(zone, strips.length - 1));
        rotate();
        paint();
    }

    function scrollTo() {
        var inRows = zone >= 0 && !!strips[zone];
        page.classList.toggle("is-rows", inRows && featured.length > 0);
        /* The top bar hides only while you are in the rows: with the focus on the tabs it stays (#37, #36: a Home with no
           featured title yet, a big catalog still loading, kept the rows' zone and hid the bar over the tabs) */
        // and with no featured title, the first row stays under the bar (the start lands there)
        document.body.classList.toggle("in-rows", inRows && visible && !!TV.shell && TV.shell.focusOn() === "view" && (featured.length > 0 || zone > 0));
        if (!inRows) { page.style.transform = "translateY(0)"; return; }
        var top = strips[zone].root.offsetTop;
        page.style.transform = "translateY(" + Math.min(0, -(top - (featured.length ? 360 : 170))) + "px)";
    }
    function paint(active) {
        if (active === undefined) active = TV.shell && TV.shell.focusOn() === "view" && visible;
        strips.forEach(function (s, i) { s.setActive(active && i === zone); });
        if (heroNav) { if (active && zone === -1) heroNav.refocus(); else heroNav.blur(); }
        scrollTo();
        if (active && zone === -1 && featured[heroIndex]) { var fi = featured[heroIndex]; TV.meta.lookup(fi).then(function (m) { if (m) heroBg(fi, backdrops(fi, m)); }); }
    }

    function activate(it, kind) {
        if (!it) return;
        if (kind === "channel") { TV.live.play(it, strips[zone].items); return; }
        if (it.item) {                                // continue watching
            if (it.item.kind === "movie") TV.detail.play(it.item, it.resume.pos);
            else TV.detail.open(it.item, { resume: true });
            return;
        }
        TV.detail.open(it);
    }

    var view = {
        show: function () {
            if (!root) build();
            visible = true;
            if (dirty || !strips.length) render(); else { strips.forEach(function (s) { s.cards.forEach(function (c) { if (c._update) c._update(); }); }); paint(); }
            if (!bannerEnabled()) clearFeaturedBackground();
            else {
                TV.bg("");
                if (featured[heroIndex]) heroBg(featured[heroIndex], backdrops(featured[heroIndex], TV.meta.known && TV.meta.known(featured[heroIndex])));
            }
            if (heroTimer === null) rotate();
            // what you watched on your Jellyfin or Emby server from another device: the rows are drawn again when it comes
            if (TV.media && TV.media.fresh) TV.media.fresh();
        },
        hide: function () { visible = false; heroBgRequest++; clearInterval(heroTimer); heroTimer = null; TV.meta.clearQueue(); document.body.classList.remove("in-rows"); },
        enter: function () { paint(true); },
        blur: function () { if (featured.length) zone = -1; paint(false); },
        key: function (code) {
            var K = TV.KEY;
            if (!D.sources().length || !D.catalog()) { if (code === K.UP) return false; return heroNav ? (heroNav.key(code), true) : false; }
            if (code === K.UP) {
                if (zone === -1 || (zone === 0 && !featured.length)) return false;
                zone--; TV.sound.tick(); paint(true); return true;
            }
            if (code === K.DOWN) {
                if (zone < strips.length - 1) { zone++; TV.sound.tick(); paint(true); } else TV.sound.edge();
                return true;
            }
            if (code === K.LEFT || code === K.RIGHT) {
                var d = code === K.LEFT ? -1 : 1;
                if (zone === -1 && heroNav) { heroNav.move(d < 0 ? "left" : "right"); return true; }
                if (!strips[zone] || !strips[zone].move(d)) TV.sound.edge();
                return true;
            }
            return false;
        },
        ok: function () {
            if (!D.sources().length || !D.catalog()) { if (heroNav) heroNav.ok(); return; }
            if (zone === -1) { if (heroNav) heroNav.ok(); return; }
            var s = strips[zone];
            if (s) activate(s.current(), s.kindOf);
        },
        canHold: function () { return zone >= 0 && strips[zone] && (strips[zone].kindOf === "channel" || strips[zone].kindOf === "poster" || strips[zone].kindOf === "wide"); },
        longOk: function () {
            var s = strips[zone], it = s && s.current();
            if (!it) return;
            if (s.kindOf === "channel") {
                var fav = D.isFav(it.id);
                TV.menu(it.name, [
                    { label: fav ? T("Remove from Favorites") : T("Add to Favorites"), icon: fav ? "starLine" : "star", run: function () { D.toggleFav(it.id); } },
                    { label: T("Watch in Multiview"), icon: "grid", run: function () { TV.multiview.open([it]); } },
                    TV.channelHideItem(it)
                ]);
            } else {
                TV.titleMenu(it.item || it, function () { view.invalidate(); }, { continueRow: !!it.item });
            }
        },
        invalidate: function () {
            dirty = true;
            if (!visible) return;
            if (TV.topNav() === TV.shell.screen) { clearTimeout(redrawTimer); render(); return; }
            // Something is open over Home (the "Pick up where you left off?" question…): drawn again once it closes
            clearTimeout(redrawTimer);
            redrawTimer = setTimeout(function again() {
                if (!dirty || !visible) return;
                if (TV.topNav() === TV.shell.screen) view.invalidate(); else redrawTimer = setTimeout(again, 700);
            }, 700);
        }
    };
    var redrawTimer = null;

    D.onChange(function (w) {
        if (w === "top" || w === "genre") { if (visible) addGenreRows(); else dirty = true; return; }
        view.invalidate();
    });
    TV.epg.onUpdate(function () { if (visible && !TV.osd.isOpen()) strips.forEach(function (s) { s.cards.forEach(function (c) { if (c._update) c._update(); }); }); });
    TV.views = TV.views || {};
    TV.views.home = view;
})(window);
