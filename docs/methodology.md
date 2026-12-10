# Environmental methodology

What the app computes, what it refuses to compute, and why. Code: `js/logic.js` (`envCompare`, `summarizeEvents`), `js/footprint.js`, `js/engine.js`. Tests: `test/methodology.test.js`, `test/footprint.test.js`.

## Principles

1. **Deferred is not avoided.** Repairing delays manufacturing a replacement. It does not remove it. Every result says so.
2. **Compare equal service periods.** Both paths are charged for the same number of years of service.
3. **Never invent a number.** Missing inputs produce no figure, a flag, or a stated range, never a default.
4. **Show source, unit, assumptions, confidence.** Every figure carries them, in the UI and in the stored event.
5. **No score, no carbon from money.** Spend and resale proceeds are money. No conversion to CO₂e.

## Inputs

| Input | Source |
| --- | --- |
| New device making footprint (kg CO₂e; making, shipping, end of life, excluding use) | Bundled Boavizta-derived manufacturer sheets: the matching model, else the median of that device type's reports from 2019 on. Or the user's own value, which overrides. |
| Replacement part footprint | 7% of the making footprint for battery, screen or part faults; 0 for faults with no part. From Fairphone 3 LCA summary (5–7% per module; upper end). Confidence medium for phones and tablets, low elsewhere. Or the user's value. If left blank on the manual path it is counted as zero and flagged as an upper bound for the repair advantage. |
| Extra years from repair (E) | User estimate. |
| Expected life of a replacement (L) | User estimate. |
| Operating-energy difference | **Optional, user-supplied only** (kg CO₂e per year the new device saves; negative if it uses more). Never estimated. |

## Calculation

Over the same E years:

- Repair path: `repairPeriodKg` = part footprint.
- New path: `newSharePeriodKg` = (making footprint ÷ L) × E.
- **Deferred manufacturing emissions** = `newSharePeriodKg` − `repairPeriodKg`. Negative means the numbers favour the new device.
- If an operating delta `od` is supplied: adjusted deferred = deferred − `od` × E.

Example: new 80 kg, part 4 kg, E = 2, L = 4 → new share 40 kg, repair 4 kg, deferred 36 kg over 2 years.

Invalid input (non-positive or missing footprint, E or L) returns no comparison. A safety flag also returns none.

## Uncertainty

- Device-type fallback: the app shows the middle half (p25 to p75) of the manufacturer reports for that type, and a deferred range computed from those bounds.
- Named model: one manufacturer sheet, no range. The UI states that manufacturer sheets carry large margins of error and are not comparable across brands.
- Confidence labels: high (model sheet), medium (type median or phone part share), low (part share applied to non-phone devices).
- Boavizta's own README warns about the methods behind manufacturer figures.

## Use phase

The dataset reports a use-phase share per model. It is shown as context for named models ("use-phase energy about X% of the lifetime footprint") and is **not** used in the comparison. A user who knows an efficiency difference can enter it.

## Mass

Device weight (manufacturer sheet, else a typical value for the category, labelled) is shown as **mass kept in use**. A repaired device is discarded later; this is retained product mass, not waste prevented, and not recovered material.

## Ledger accounting (My Insights)

Three separate columns, never summed:

1. **Completed**: events the user confirmed (repairs, cancelled purchases, transfers, recycling collection) with proceeds shown as money only.
2. **Planned or in progress**: initiated events, postponed purchases (still open, not cancelled), listings (a listing is not a transfer).
3. **Modeled potential**: the stored `model` of repair events. Confirmed and pending are shown apart. One value per product (the maximum over its repair events), so a repair plus a cancelled replacement on one product counts as one displacement event and one modeled figure. Kept-in-use products are counted once. Extra years use the same per-product rule.

Each repair event stores: `deferredKg`, `periodYears`, unit, source (dataset or manual), basis, confidence, range where available, and the list of assumptions. Declined events are ignored.

"Collected for recycling" counts a hand-off to a collection route. Material recovery is not measured and no recovered-mass figure is shown.

## What the app does not do

- No lifecycle assessment of its own; it reuses published manufacturer figures.
- No operating-energy estimates, no repair-shop emissions, no transport of the user's own trips.
- No rebound correction on its own figures; rebound evidence is discussed on the in-app Research page, and resale is never converted to an environmental claim.
- No figures for clothing.
- No verification of self-reported outcomes.

## Known limitations

Footprints are manufacturer-reported and uncertain; the part share is from one modular phone; years of life are guesses; model coverage ends with 2023 reports; five monitors lack a weight in the bundled file.
