# Fixworthy

Keep what works. Buy what matters. Give products another life.

A free, private web app for three decisions: **repair or replace** a broken device, **buy or skip** something an ad is pushing, and **where an old product should go**. No signup, no backend, no API key. Everything stays in your browser.

## Run it

```bash
python3 -m http.server 8000
```

Open http://localhost:8000. It is plain HTML, CSS and JavaScript with no build step, so any static host works.

## What it does

| Page | Use it to |
| --- | --- |
| Fix or Replace | Compare repair, refurbished and new by cost per year, with the break-even point, safety checks, and a sourced manufacturing-footprint estimate. |
| Keep It Longer | See how each extra year of use lowers a device's yearly footprint. |
| BeforeYouBuy | Check need and cost per use, paste an ad to see its pressure tactics, and wait or decide. Never blocks a purchase. |
| WasteRoute | Pick a next owner (reuse before recycling), generate an honest listing, and follow a data-wipe checklist. |
| My Insights | Track what you actually did. Completed, planned and modeled figures stay separate. |
| Research | Evidence behind each page and what has not been tested. |

## Good to know

- Repair is shown as manufacturing emissions *deferred*, not avoided. Method: [docs/methodology.md](docs/methodology.md).
- The text features (the home-page intake and the ad analyzer) are rule-based, not AI, and say so.
- Footprint figures are manufacturer-reported and uncertain. Use them as orders of magnitude.
- No user study has been run and no real-world impact is claimed.

## Tests

```bash
npm test                # unit tests, no dependencies
npm install && npm run test:e2e   # browser tests (Playwright)
```

## Licence

Code: [MIT](LICENSE). Data (`data/products.v1.json`): derived from the [Boavizta environmental-footprint-data](https://github.com/Boavizta/environmental-footprint-data) database, ODbL 1.0, see [DATA_LICENSE.md](DATA_LICENSE.md). Brand names belong to their owners; there is no affiliation with any of them.

Built by Pranav Goriparthi with AI coding assistance (Claude, Anthropic).
