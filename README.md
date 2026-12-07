# Boaz Aine: CV website

A one-page CV site published with GitHub Pages, plus a downloadable PDF that rebuilds itself whenever the content changes.

## How it works

```
content/site.json  ──►  scripts/build_site.py  ──►  index.html  ──►  cv.pdf (Chrome "print to PDF")
     (your words)        + templates/index.html.j2     (the page)        (same page, print styles)
```

- `content/site.json`: every word on the site. **This is the file you edit.**
- `templates/index.html.j2`: the page layout (a Jinja2 template). All content is HTML-escaped and links are limited to http, https and mailto.
- `assets/css/styles.css`: screen styles, plus the `@media print` rules that shape the PDF.
- `scripts/build_site.py`: turns the JSON into `index.html`. It stops with a clear message if the JSON is invalid or a required field is missing.
- `.github/workflows/build-and-deploy.yml`: on every push to `main` it builds the page, prints `cv.pdf` and publishes both. If the build fails, the live site stays as it was.
- `.pages.yml`: optional [Pages CMS](https://pagescms.org) form for editing `site.json` in the browser.

The page has no JavaScript and loads nothing from other sites. A Content-Security-Policy tag in the page enforces that.

## One-time setup

In the repository go to **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**. After that, every change to `main` is rebuilt and published automatically, including `cv.pdf`.

## Updating your CV

1. Edit `content/site.json` on GitHub, or through Pages CMS.
2. Commit to `main`.
3. Watch the **Actions** tab. When the run is green (about a minute), the site and the PDF are updated.

## Previewing locally

```sh
pip install jinja2
python scripts/build_site.py --out _site      # build the page into _site/
python -m http.server 8000 --directory _site  # open http://localhost:8000
```

To make the PDF locally, open the page in Chrome and use **Print → Save as PDF**, or run the same `google-chrome --headless` command the workflow uses.

`index.html` and `cv.pdf` in the repository root are generated copies kept so the site still works if Pages is set to publish from the branch. Do not edit them by hand.
