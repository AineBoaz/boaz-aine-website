# Website analytics: GoatCounter tracking and the Insights dashboard

This site counts visits with your existing GoatCounter account
(`https://aineboaz.goatcounter.com`) and has a private dashboard,
**BOAZ | WEBSITE INSIGHTS**, at:

    https://aineboaz.github.io/boaz-aine-website/insights/

## How it fits together

```
Visitor's browser ──count.js──► aineboaz.goatcounter.com/count      (public, write-only: records a visit or click)

Your phone ──insights/ page──► aineboaz.goatcounter.com/api/v0/stats/*   (needs your API key, read-only)
```

- **Tracking.** `templates/index.html.j2` loads the GoatCounter snippet you provided, once, in `<head>`, `async`. The page's Content-Security-Policy allows only `https://gc.zgo.at` (the script) and `https://aineboaz.goatcounter.com` (where counts are sent). If GoatCounter is down or blocked, the CV page works exactly as before.
- **Dashboard.** `insights/` is plain HTML, CSS and JavaScript, copied into the published site by `scripts/build_site.py`. It contains **no statistics and no keys**. When you open it, you paste a GoatCounter API key that has only the *Read statistics* permission. The key stays in that browser and is sent only to `aineboaz.goatcounter.com` (the page's Content-Security-Policy blocks every other destination). Anyone else who finds the URL sees only the sign-in box.
- **Why no proxy or Cloudflare Access is needed.** GoatCounter's API accepts requests straight from the browser (its API code adds CORS headers), and the API key itself is the access control. No server, database or secret is stored in this repository or in GitHub Pages.

The dashboard page itself is **not** tracked, so your own checks don't inflate the numbers.

## One-time setup (you)

1. **Merge the pull request.** The existing GitHub Action builds and publishes the site, now including `/insights/`.
2. **Create a read-only API key.** Sign in at aineboaz.goatcounter.com → user menu (top right) → **API** → create a key. Tick **only "Read statistics"**. Copy it once; do not commit it, email it or paste it anywhere else.
3. **Open the dashboard on your Android phone** in Chrome: `https://aineboaz.github.io/boaz-aine-website/insights/`. Paste the key, keep *Remember on this device* ticked if it is your personal phone, and tap **Show my statistics**.
4. **Add it to your home screen:** Chrome menu (⋮) → **Add to home screen** (or **Install app**). It opens full screen like an app.
5. **Stop counting your own visits** (optional but recommended): on each of your own devices, open `https://aineboaz.github.io/boaz-aine-website/#toggle-goatcounter` once. GoatCounter's script then ignores that browser. Repeat to turn it back on. You can also add your IP address under GoatCounter *Settings → Tracking → Ignore IPs*.

If you lose your phone or think the key leaked: delete the key in GoatCounter (user menu → API). The dashboard on every device stops working immediately; create a new key.

## Checking that tracking works (manual, after deployment)

These could not be tested before deployment, so please run them once:

1. Open the live CV page in a private/incognito window (not one where you used `#toggle-goatcounter`).
2. In GoatCounter's own dashboard, the path `/boaz-aine-website/` should appear within a minute.
3. Click each tracked link below once, then check that the event appears under its name (GoatCounter lists events among the pages, marked as events; in Insights they appear under **Portfolio interactions**).
4. Developer check (desktop Chrome): DevTools → Network, filter `count`. Each page load and each tracked click sends one request to `aineboaz.goatcounter.com/count`. The Console should show no Content-Security-Policy errors.

GoatCounter counts a page or event **once per visitor per 8 hours**, so clicking the same link twice in a row counts once. That is how duplicates are prevented.

## Tracked events

All use GoatCounter's documented `data-goatcounter-click` attribute. Events are sent with `navigator.sendBeacon`, so they never delay a download or a link. No names, emails or message content are sent: only the event name and a short label.

| Event name | Where | Label shown |
|---|---|---|
| `cv-download` | "Download CV (PDF)" button in the header | CV downloads |
| `email-click` | Email address in the intro, and "Email me" button | Email link clicks |
| `linkedin-click` | LinkedIn link in the intro, and "Connect on LinkedIn" button | LinkedIn clicks |
| `github-click` | GitHub link in the intro | GitHub profile clicks |
| `orcid-click` | ORCID link in the intro | ORCID clicks |
| `project-<project-title>` | "Repository" link on each project | Project link |
| `publication-<doi>` | DOI link on each publication | Publication link |
| `training-<training-title>` | "Details" link on each training entry | Training link |

Project, publication and training names are generated from `content/site.json`, so new entries are tracked automatically. Renaming a project starts a new event name.

## What each dashboard section means

| Section | Source (GoatCounter API) | Notes and limits |
|---|---|---|
| Page visits | `/stats/hits`, summed over pages | **Visits, not raw page loads.** GoatCounter counts one visit per person per page within 8 hours. Someone who opens two pages counts once on each. (`/stats/total` returns 404 on goatcounter.com, so totals are added up from per-page data.) |
| Tracked clicks | `/stats/hits`, events summed | Visitors who triggered an event. |
| Comparison | `/stats/hits` for the previous equal period | Shown for 7/30/90 days only, and only when the previous period has data. Not shown for *Today* (a partial day). |
| Countries | `/stats/locations` | Estimated by GoatCounter from the IP address, which it does not store. Country level, not a precise location. |
| Visits over time | `/stats/hits` daily values, summed over pages | Page visits only. *Today* shows hours instead. |
| Recent activity | `/stats/hits` hourly values for the latest day, summed over pages | Aggregated per hour. GoatCounter keeps no per-visitor history by default, so none is shown. |
| Popular pages | `/stats/hits` (non-events) | Uses the page title GoatCounter recorded, with the path underneath. |
| Portfolio interactions | `/stats/hits` (events) | See table above. |
| Traffic sources | `/stats/toprefs` | *Search*: GoatCounter grouped it as a known search engine. *Known site*: other grouped sources (e.g. LinkedIn). *Website*: a plain referring URL. *Campaign*: `?utm_…`/`?ref=` links. *Direct / not sent*: no referrer, which includes typed URLs, bookmarks, many apps (WhatsApp, email) and privacy settings, so it is not purely "direct". |
| Browsers, operating systems | `/stats/browsers`, `/stats/systems` | As GoatCounter parses them. |
| Device type | `/stats/sizes` | GoatCounter's screen-width classes (phone, tablet, desktop…). There is no separate "device model". |

Times follow the timezone set in your GoatCounter settings; the date filters use your phone's local midnight. Data is cached on your device, so the dashboard can show the last result offline, with a "Saved data from …" label. Errors say "Not loaded" or "unavailable" rather than showing 0.

## Requested items GoatCounter does not provide

- **Exact page-view totals** when sessions are on (the default). You get visits. You could switch GoatCounter to count every page load (*Settings → Data collection → Sessions*), at the cost of duplicate counting.
- **Identity of visitors, organisations, cities or precise location.** Not collected; not shown.
- **Individual visit records / visitor histories.** Off by default in GoatCounter and deliberately not used.
- **Time on page, bounce rate, scroll depth, visitor journeys.** Not tracked by GoatCounter.
- **Custom date ranges.** The API supports any start/end, but a reliable mobile date-picker was left out to keep the page simple; Today/7/30/90 days are provided.
- **Live "who is online now" view.** Not available; the smallest unit is one hour.

## Privacy notice

The site footer now says visits are counted with GoatCounter, with no cookies and no stored IP addresses, linking to GoatCounter's privacy policy. According to GoatCounter's own documentation, it does not set cookies or use local storage on visitors' browsers, does not store IP addresses or full browser strings, and keeps an in-memory session ID for up to 8 hours. GoatCounter's author says a GDPR consent banner is *probably* not needed, while noting this is not legal advice. Data is hosted by Hetzner in Finland and Germany.

## Files

| File | Purpose |
|---|---|
| `templates/index.html.j2` | GoatCounter snippet, Content-Security-Policy update, click-event attributes, privacy line in footer |
| `scripts/build_site.py` | `slug` filter for stable event names; copies `insights/` into the published site |
| `index.html` | Regenerated copy of the page (generated, do not edit) |
| `insights/index.html` | Dashboard page (sign-in + sections), with its own strict Content-Security-Policy and `noindex` |
| `insights/app.js` | Calls the GoatCounter API, renders charts and lists, handles loading/empty/error states, rate limits and caching |
| `insights/insights.css` | Mobile-first styles, light and dark themes |
| `insights/manifest.webmanifest`, `insights/icon.svg` | "Add to home screen" support (no service worker, so nothing conflicts with the CV site) |
| `docs/ANALYTICS.md` | This guide |
