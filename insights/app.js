/*
 * BOAZ | WEBSITE INSIGHTS
 *
 * A static dashboard that reads statistics from the GoatCounter JSON API
 * (https://www.goatcounter.com/api). Security model:
 *   - This file and the page contain no keys and no statistics.
 *   - The owner pastes a GoatCounter API key with only "Read statistics"
 *     permission. It is kept in this browser (localStorage or sessionStorage)
 *     and sent only to the GoatCounter API host, enforced by the page's
 *     Content-Security-Policy (connect-src).
 *   - Without a valid key the page shows nothing but the sign-in form.
 * All API text is inserted with textContent, never as HTML.
 */
(function () {
  "use strict";

  var API = "https://aineboaz.goatcounter.com/api/v0";
  var KEY_NAME = "gc-insights-key";
  var CACHE_NAME = "gc-insights-cache";
  var GAP_MS = 300; // GoatCounter allows 4 requests/second; stay under it.

  // Friendly labels for the click events defined in templates/index.html.j2.
  var EVENT_LABELS = {
    "cv-download": "CV downloads",
    "email-click": "Email link clicks",
    "linkedin-click": "LinkedIn clicks",
    "github-click": "GitHub profile clicks",
    "orcid-click": "ORCID clicks"
  };
  var EVENT_PREFIXES = [
    ["project-", "Project link"],
    ["publication-", "Publication link"],
    ["training-", "Training link"]
  ];
  // Referrer names GoatCounter groups that are genuinely search engines.
  var SEARCH_ENGINES = /^(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|brave search|startpage|qwant|naver)\b/i;

  var $ = function (id) { return document.getElementById(id); };
  var state = { range: "7", busy: false };

  // ---------- small helpers ----------

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function fmt(n) { return Number(n || 0).toLocaleString(); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function setState(node, s) { node.setAttribute("data-state", s); }

  function getKey() { return localStorage.getItem(KEY_NAME) || sessionStorage.getItem(KEY_NAME) || ""; }
  function saveKey(k, remember) {
    clearKey();
    (remember ? localStorage : sessionStorage).setItem(KEY_NAME, k);
  }
  function clearKey() {
    localStorage.removeItem(KEY_NAME); sessionStorage.removeItem(KEY_NAME);
    localStorage.removeItem(CACHE_NAME);
  }

  // Dates are sent rounded to the hour, as the API asks.
  function hourISO(d) { var c = new Date(d); c.setMinutes(0, 0, 0); return c.toISOString().replace(".000Z", "Z"); }
  function rangeDates(range) {
    var now = new Date();
    var end = new Date(now); end.setMinutes(0, 0, 0); end.setHours(end.getHours() + 1); // end of current hour
    var start = new Date(now); start.setHours(0, 0, 0, 0);                              // local midnight today
    var days = range === "today" ? 1 : Number(range);
    start.setDate(start.getDate() - (days - 1));
    var prevEnd = new Date(start);
    var prevStart = new Date(start); prevStart.setDate(prevStart.getDate() - days);
    return { start: start, end: end, prevStart: prevStart, prevEnd: prevEnd, days: days };
  }

  // ---------- API ----------

  function ApiError(kind, message) { this.kind = kind; this.message = message; }

  async function api(path, params) {
    var url = new URL(API + path);
    Object.keys(params || {}).forEach(function (k) { url.searchParams.set(k, params[k]); });
    for (var attempt = 0; attempt < 3; attempt++) {
      var res;
      try {
        res = await fetch(url.toString(), {
          headers: { "Authorization": "Bearer " + getKey(), "Content-Type": "application/json" },
          cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer"
        });
      } catch (e) {
        // fetch only throws for network-level failures: offline, a blocker extension,
        // or the browser refusing the cross-site (CORS) response. Work out which.
        throw new ApiError("network", await diagnose(e));
      }
      if (res.status === 429) { // rate limited: wait the number of seconds GoatCounter tells us
        var wait = Number(res.headers.get("X-Rate-Limit-Reset")) || 1;
        await sleep(Math.min(wait, 10) * 1000);
        continue;
      }
      if (res.status === 401) throw new ApiError("auth", "GoatCounter rejected this API key. Check it, or create a new one.");
      if (res.status === 403) throw new ApiError("auth", "This API key is missing the \"Read statistics\" permission.");
      if (!res.ok) {
        var detail = "";
        try { var j = await res.json(); detail = j.error || JSON.stringify(j.errors || ""); } catch (e) { /* not JSON */ }
        throw new ApiError("http", "GoatCounter returned an error (" + res.status + ")" + (detail ? ": " + detail : "."));
      }
      return res.json();
    }
    throw new ApiError("rate", "GoatCounter is rate limiting requests. Wait a minute and refresh.");
  }

  // Explain a failed request in plain words. A "no-cors" request needs no permission from
  // GoatCounter, so if even that fails, something on this device blocked the address.
  async function diagnose(err) {
    var raw = " (Browser said: " + (err && err.message ? err.message : String(err)) + ")";
    if (navigator.onLine === false) return "This device is offline. Connect to the internet and tap Refresh." + raw;
    try {
      await fetch(API + "/me", { mode: "no-cors", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    } catch (e2) {
      return "Your browser could not contact aineboaz.goatcounter.com at all. This is usually an ad or tracker blocker " +
        "(uBlock Origin, AdGuard, Privacy Badger, Brave Shields, or Edge 'Strict' tracking prevention). " +
        "Allow aineboaz.goatcounter.com on this page, or open the dashboard in Chrome on your phone, then tap Refresh." + raw;
    }
    return "GoatCounter is reachable, but the browser refused its answer (a cross-site security check). " +
      "Press F12, open the Console tab, tap Refresh, and send a screenshot of the red lines." + raw;
  }

  // Fetch every dataset one after another (gentle on the rate limit). A failure in one
  // dataset is recorded for that section only; auth and network failures stop the run.
  async function loadAll(range) {
    var d = rangeDates(range);
    var cur = { start: hourISO(d.start), end: hourISO(d.end) };
    var jobs = [
      ["hits", "/stats/hits", Object.assign({ limit: 100 }, cur)],
      ["locations", "/stats/locations", Object.assign({ limit: 100 }, cur)],
      ["toprefs", "/stats/toprefs", Object.assign({ limit: 30 }, cur)],
      ["browsers", "/stats/browsers", Object.assign({ limit: 15 }, cur)],
      ["systems", "/stats/systems", Object.assign({ limit: 15 }, cur)],
      ["sizes", "/stats/sizes", Object.assign({ limit: 10 }, cur)]
    ];
    // The previous equal period is only needed for the 7/30/90-day comparison.
    // /stats/total returns 404 on goatcounter.com, so totals, trends and hourly activity
    // are added up from the per-page /stats/hits data instead (see totalsFromHits).
    if (range !== "today") jobs.splice(1, 0, ["prevHits", "/stats/hits", { limit: 100, start: hourISO(d.prevStart), end: hourISO(d.prevEnd) }]);
    var out = { range: range, fetchedAt: Date.now(), data: {}, errors: {} };
    for (var i = 0; i < jobs.length; i++) {
      try {
        out.data[jobs[i][0]] = await api(jobs[i][1], jobs[i][2]);
      } catch (e) {
        if (e.kind === "auth" || e.kind === "network") throw e;
        out.errors[jobs[i][0]] = e.message || "Unavailable.";
      }
      if (i < jobs.length - 1) await sleep(GAP_MS);
    }
    if (out.data.hits) out.data.total = totalsFromHits(out.data.hits);
    else out.errors.total = out.errors.hits;
    if (out.data.prevHits) out.data.prev = totalsFromHits(out.data.prevHits);
    delete out.data.prevHits;
    return out;
  }

  // Build {total, total_events, stats:[{day, daily, hourly}]} from per-page hits.
  // Page visits are summed over pages (someone who opens two pages counts on each);
  // tracked clicks are kept apart so the trend shows page visits only.
  function totalsFromHits(resp) {
    var byDay = {}, total = 0, events = 0;
    (resp.hits || []).forEach(function (h) {
      if (h.event) { events += h.count || 0; return; }
      total += h.count || 0;
      (h.stats || []).forEach(function (s) {
        var d = byDay[s.day] || (byDay[s.day] = { day: s.day, daily: 0, hourly: new Array(24).fill(0) });
        d.daily += s.daily || 0;
        (s.hourly || []).forEach(function (v, i) { if (i < 24) d.hourly[i] += v || 0; });
      });
    });
    var stats = Object.keys(byDay).sort().map(function (k) { return byDay[k]; });
    return { total: total + events, total_events: events, stats: stats, partial: !!resp.more };
  }

  // Cache: last good result per range, on this device only, so the page still shows something offline.
  function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_NAME)) || {}; } catch (e) { return {}; } }
  function writeCache(result) {
    if (!localStorage.getItem(KEY_NAME)) return; // "don't remember" sessions keep no data either
    var c = readCache(); c[result.range] = result;
    try { localStorage.setItem(CACHE_NAME, JSON.stringify(c)); } catch (e) { /* storage full: skip caching */ }
  }

  // ---------- rendering ----------

  function unavailable(node, msg) { node.replaceChildren(el("p", "unavailable", msg)); setState(node, "error"); }
  function empty(node, msg) { node.replaceChildren(el("p", "empty", msg)); setState(node, "empty"); }

  function rankList(node, rows, opts) {
    opts = opts || {};
    if (!rows.length) return empty(node, opts.emptyText || "Nothing recorded in this period.");
    var max = Math.max.apply(null, rows.map(function (r) { return r.count; })) || 1;
    var ul = el("ol", "rank");
    rows.forEach(function (r) {
      var li = el("li");
      var name = el("span", "name", r.name);
      if (r.tag) name.appendChild(el("span", "tag", r.tag));
      if (r.sub) name.appendChild(el("span", "sub", r.sub));
      var track = el("span", "track"); var fill = el("span", "fill");
      fill.style.width = Math.max(1, (r.count / max) * 100) + "%";
      fill.style.display = "block";
      track.appendChild(fill); track.setAttribute("aria-hidden", "true");
      li.append(name, el("span", "num", fmt(r.count)), track);
      ul.appendChild(li);
    });
    node.replaceChildren(ul);
    if (opts.more) node.appendChild(el("p", "note", "Showing the top " + rows.length + "; more exist."));
    setState(node, "ready");
  }

  function statRows(resp) {
    return (resp && resp.stats || []).map(function (s) {
      return { name: s.name && s.name.trim() ? s.name : "(unknown)", count: s.count || 0, scheme: s.ref_scheme };
    });
  }

  function tile(label, value, delta) {
    var t = el("div", "tile");
    t.append(el("p", "label", label), el("p", "value", value));
    if (delta) t.appendChild(el("p", "delta", delta));
    return t;
  }

  function renderOverview(r) {
    var node = $("tiles"), tot = r.data.total, prev = r.data.prev;
    if (!tot) return unavailable(node, r.errors.total || "Totals unavailable.");
    var visits = tot.total || 0, events = tot.total_events || 0;
    var pageVisits = Math.max(0, visits - events);
    var delta = null;
    // Compare only full equal-length periods, and only if the previous period has data.
    if (r.range !== "today" && prev && prev.total > 0) {
      var p = Math.max(0, prev.total - (prev.total_events || 0));
      var pct = Math.round(((pageVisits - p) / p) * 100);
      delta = (pct >= 0 ? "▲ " : "▼ ") + Math.abs(pct) + "% vs previous " + r.range + " days (" + fmt(p) + ")";
    } else if (r.range !== "today") {
      delta = "No data for the previous period to compare.";
    }
    var locs = r.data.locations, countries = "—";
    if (locs) {
      var n = statRows(locs).filter(function (x) { return x.name !== "(unknown)"; }).length;
      countries = locs.more ? n + "+" : String(n);
    }
    var pages = (r.data.hits && r.data.hits.hits || []).filter(function (h) { return !h.event; }).length;
    node.replaceChildren(
      tile("Page visits", fmt(pageVisits), delta),
      tile("Tracked clicks", fmt(events)),
      tile("Countries", countries),
      tile("Pages visited", r.data.hits ? String(pages) + (r.data.hits.more ? "+" : "") : "—")
    );
    setState(node, "ready");
  }

  // Single-series column chart in SVG with tap/hover tooltip and a table view.
  function columnChart(node, points, caption) {
    if (!points.length) return empty(node, "No visits recorded in this period.");
    var total = points.reduce(function (a, p) { return a + p.value; }, 0);
    // Size the drawing to the real panel width so axis text stays readable on phones.
    var W = Math.max(280, Math.round(node.clientWidth || 640)), H = W < 500 ? 180 : 220, padL = 34, padB = 22, padT = 8;
    var max = Math.max.apply(null, points.map(function (p) { return p.value; }));
    var step = niceStep(max), top = Math.max(step, Math.ceil(max / step) * step);
    var plotW = W - padL, plotH = H - padB - padT, slot = plotW / points.length;
    var barW = Math.min(24, Math.max(2, slot - 2));
    var NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", caption + ". Total " + fmt(total) + ". Open the table below for every value.");
    function add(tag, attrs, cls, text) {
      var n = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
      if (cls) n.setAttribute("class", cls);
      if (text !== undefined) n.textContent = text;
      svg.appendChild(n); return n;
    }
    for (var v = 0; v <= top; v += step) { // hairline gridlines + clean tick labels
      var y = padT + plotH - (v / top) * plotH;
      add("line", { x1: padL, x2: W, y1: y, y2: y }, "gridline");
      add("text", { x: padL - 6, y: y + 4, "text-anchor": "end" }, "axis-text", fmt(v));
    }
    var labelEvery = Math.ceil(points.length / Math.max(4, Math.floor(W / 70)));
    var wrap = el("div", "chart-wrap"), tip = el("div", "tip"); tip.hidden = true;
    var cols = [];
    points.forEach(function (p, i) {
      var h = top ? (p.value / top) * plotH : 0;
      var x = padL + i * slot + (slot - barW) / 2, y0 = padT + plotH;
      // Column with a rounded data end, square at the baseline.
      var r = Math.min(4, barW / 2, h);
      var d = h > 0
        ? "M" + x + "," + y0 + "V" + (y0 - h + r) + "Q" + x + "," + (y0 - h) + " " + (x + r) + "," + (y0 - h) +
          "H" + (x + barW - r) + "Q" + (x + barW) + "," + (y0 - h) + " " + (x + barW) + "," + (y0 - h + r) + "V" + y0 + "Z"
        : "";
      cols.push(d ? add("path", { d: d }, "col") : null);
      if (i % labelEvery === 0) add("text", { x: x + barW / 2, y: H - 6, "text-anchor": "middle" }, "axis-text", p.short);
      // Invisible hit target the full slot wide and tall, easier to tap than the bar itself.
      var hit = add("rect", { x: padL + i * slot, y: padT, width: slot, height: plotH }, "hit");
      function show() {
        cols.forEach(function (c) { if (c) c.classList.remove("active"); });
        if (cols[i]) cols[i].classList.add("active");
        tip.textContent = p.label + ": " + fmt(p.value) + " visits";
        tip.style.left = ((x + barW / 2) / W * 100) + "%";
        tip.hidden = false;
      }
      hit.addEventListener("pointerenter", show);
      hit.addEventListener("click", show);
    });
    svg.addEventListener("pointerleave", function () { tip.hidden = true; cols.forEach(function (c) { if (c) c.classList.remove("active"); }); });
    wrap.append(tip, svg);

    var det = el("details"), sum = el("summary", null, "Show as table"), table = el("table");
    var head = el("tr"); head.append(el("th", null, "Period"), el("th", null, "Visits")); table.appendChild(head);
    points.forEach(function (p) { var tr = el("tr"); tr.append(el("td", null, p.label), el("td", null, fmt(p.value))); table.appendChild(tr); });
    det.append(sum, table);
    node.replaceChildren(wrap, det);
    setState(node, "ready");
  }
  function niceStep(max) {
    if (max <= 4) return 1;
    var raw = max / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / mag;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
  }

  function renderTrend(r) {
    var node = $("trend"), tot = r.data.total;
    if (!tot) return unavailable(node, r.errors.total || "Trend unavailable.");
    var stats = tot.stats || [];
    if (r.range === "today") {
      // One day: show it hour by hour instead of a single column.
      return columnChart(node, hourly(stats[stats.length - 1]), "Visits per hour today");
    }
    var pts = stats.map(function (s) {
      var dt = new Date(s.day + "T00:00:00");
      return {
        value: s.daily || 0,
        label: dt.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }),
        short: dt.toLocaleDateString(undefined, { day: "numeric", month: "short" })
      };
    });
    columnChart(node, pts, "Visits per day");
    node.appendChild(el("p", "note", "Page visits per day, added up across all pages. Tracked clicks are not included."));
  }

  function hourly(dayStat) {
    if (!dayStat || !dayStat.hourly) return [];
    return dayStat.hourly.map(function (v, h) {
      var hh = String(h).padStart(2, "0");
      return { value: v || 0, label: hh + ":00–" + hh + ":59", short: hh + "h" };
    });
  }

  function renderRecent(r) {
    var node = $("recent"), tot = r.data.total;
    if (!tot) return unavailable(node, r.errors.total || "Recent activity unavailable.");
    var stats = tot.stats || [], last = stats[stats.length - 1];
    if (!last) return empty(node, "No visits recorded in this period.");
    columnChart(node, hourly(last), "Visits per hour on " + last.day);
    node.appendChild(el("p", "note", "Hourly visits for " + last.day + ", in the timezone set in your GoatCounter settings. Aggregated counts only; GoatCounter keeps no per-visitor history by default."));
  }

  function renderPages(r) {
    var node = $("pages"), hits = r.data.hits;
    if (!hits) return unavailable(node, r.errors.hits || "Pages unavailable.");
    var rows = (hits.hits || []).filter(function (h) { return !h.event; }).map(function (h) {
      return { name: h.title && h.title.trim() ? h.title : h.path, sub: h.path, count: h.count || 0 };
    });
    rankList(node, rows, { more: hits.more });
  }

  function eventLabel(path) {
    if (EVENT_LABELS[path]) return EVENT_LABELS[path];
    for (var i = 0; i < EVENT_PREFIXES.length; i++) {
      if (path.indexOf(EVENT_PREFIXES[i][0]) === 0) return EVENT_PREFIXES[i][1];
    }
    return "Other event";
  }
  function renderEvents(r) {
    var node = $("events"), hits = r.data.hits;
    if (!hits) return unavailable(node, r.errors.hits || "Interactions unavailable.");
    var rows = (hits.hits || []).filter(function (h) { return h.event; }).map(function (h) {
      return { name: eventLabel(h.path), sub: h.title && h.title !== h.path ? h.title + " · " + h.path : h.path, count: h.count || 0 };
    });
    rankList(node, rows, { emptyText: "No tracked clicks in this period (CV download, email, LinkedIn, GitHub, project and publication links are tracked)." });
  }

  function sourceKind(row) {
    if (row.name === "(unknown)") return "Direct / not sent";
    if (row.scheme === "c") return "Campaign";
    if (row.scheme === "g" && SEARCH_ENGINES.test(row.name)) return "Search";
    if (row.scheme === "g") return "Known site";
    if (row.scheme === "h") return "Website";
    return "Other";
  }
  function renderSources(r) {
    var node = $("sources"), resp = r.data.toprefs;
    if (!resp) return unavailable(node, r.errors.toprefs || "Sources unavailable.");
    var rows = statRows(resp).map(function (x) {
      return { name: x.name === "(unknown)" ? "No referrer (direct, bookmark, app or hidden)" : x.name, tag: sourceKind(x), count: x.count, kind: sourceKind(x) };
    });
    rankList(node, rows, { more: resp.more, emptyText: "No visits recorded in this period." });
    if (rows.length) {
      var totals = {};
      rows.forEach(function (x) { totals[x.kind] = (totals[x.kind] || 0) + x.count; });
      var chips = el("div", "summary-chips");
      Object.keys(totals).sort(function (a, b) { return totals[b] - totals[a]; }).forEach(function (k) {
        chips.appendChild(el("span", null, k + ": " + fmt(totals[k])));
      });
      node.prepend(chips);
      node.appendChild(el("p", "note", "\"Direct / not sent\" includes visits where the browser or app did not pass on where the visitor came from, so it is not only typed-in visits."));
    }
  }

  function renderSimple(id, key, label) {
    var node = $(id), resp = r_cache.data[key];
    if (!resp) return unavailable(node, r_cache.errors[key] || label + " unavailable.");
    rankList(node, statRows(resp), { more: resp.more });
  }
  var r_cache = null;

  function render(result, stale) {
    r_cache = result;
    renderOverview(result); renderTrend(result); renderRecent(result);
    renderPages(result); renderEvents(result); renderSources(result);
    renderSimple("locations", "locations", "Countries");
    renderSimple("browsers", "browsers", "Browsers");
    renderSimple("systems", "systems", "Operating systems");
    renderSimple("sizes", "sizes", "Device types");
    var when = new Date(result.fetchedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
    $("updated").textContent = (stale ? "Saved data from " : "Updated ") + when;
  }

  function setLoading() {
    ["tiles", "trend", "recent", "pages", "events", "sources", "locations", "browsers", "systems", "sizes"].forEach(function (id) {
      var n = $(id); n.replaceChildren(); setState(n, "loading");
    });
  }

  function banner(msg) { var b = $("banner"); b.textContent = msg || ""; b.hidden = !msg; }

  async function refresh() {
    if (state.busy) return;
    state.busy = true; banner("");
    var cached = readCache()[state.range];
    if (cached) render(cached, true); else setLoading();
    $("updated").textContent = "Loading…";
    try {
      var result = await loadAll(state.range);
      writeCache(result);
      render(result, false);
    } catch (e) {
      if (e.kind === "auth") { showSignin(e.message); }
      else if (cached) { render(cached, true); banner(e.message + " Showing the last saved data."); }
      else {
        banner(e.message);
        ["tiles", "trend", "recent", "pages", "events", "sources", "locations", "browsers", "systems", "sizes"].forEach(function (id) {
          unavailable($(id), "Not loaded. See the message at the top.");
        });
        $("updated").textContent = "Not loaded";
      }
    } finally { state.busy = false; }
  }

  // ---------- screens ----------

  function showSignin(msg) {
    clearKey();
    $("dashboard").hidden = true; $("signout").hidden = true; $("signin").hidden = false;
    var err = $("signin-error"); err.textContent = msg || ""; err.hidden = !msg;
  }
  function showDashboard() {
    $("signin").hidden = true; $("dashboard").hidden = false; $("signout").hidden = false;
    refresh();
  }

  document.addEventListener("DOMContentLoaded", function () {
    $("signin-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var k = $("token").value.trim();
      if (!k) return;
      saveKey(k, $("remember").checked);
      $("token").value = "";
      showDashboard();
    });
    $("signout").addEventListener("click", function () { showSignin("Signed out. The key and saved data were removed from this device."); });
    $("refresh").addEventListener("click", refresh);
    document.querySelectorAll("[data-range]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (state.busy) return;
        state.range = b.getAttribute("data-range");
        document.querySelectorAll("[data-range]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        refresh();
      });
    });
    if (getKey()) showDashboard(); else showSignin();
  });
})();
