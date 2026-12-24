# Draft: free patch price calculator rebuild

**Status:** draft. Not published. Not on main.
**Draft file:** `article-drafts/patch-pricing-calculator/index.html`
**Live file it replaces:** `patch-pricing-calculator/index.html` (unchanged in this branch)

## How to publish

1. Copy the draft `index.html` over `patch-pricing-calculator/index.html`.
2. Don't merge the `article-drafts/` folder to main. Everything in this repo is served publicly, so the draft would go live at a second URL.

The repo didn't have an `article-drafts` folder yet. I set up `article-drafts/<page-slug>/index.html` plus `NOTES.md`. If Muse uses a different layout, move the files to match it.

## Why

- Patch pages are 52% of the site's impressions and get almost no clicks.
- The paid Patch Price Builder ranks at positions 2.5 to 9 for "patch price calculator" searches (rush, dog patches, hats, jackets, name tags). This free page ranks at position 37.
- The other top results are patch suppliers quoting customers. None of them prices a patch from the shop's own costs.

## What changed

**Head**
- Title: "Free Patch Price Calculator for Embroidery Shops | Triple Thread Labs". It's 69 characters, so Google may cut the brand part.
- Meta description (154 characters): "Price embroidered patches from your own costs: jacket and back patches, hats, dog patches, name tags and rush jobs. Free, no signup, runs in your browser."
- Open Graph and Twitter titles and descriptions now match.
- The WebApplication schema name and description now say "patch price calculator".

**Intro**
- I added one opening phrase to the sub line: "A free patch price calculator for the shop making the patch."
- The H1 ("What should I charge for this patch?") is unchanged, to match the other calculators.

**New sections**
These sit below the calculator and the paid builder band, above the email signup:
- Pricing patches by job: an intro paragraph and a jump list
- Jacket and back patches
- Hat patches
- Dog patches
- Name tags
- Rush orders
- Make them or buy them in (method only, no numbers)
- Straight answers (visible FAQ)
- Related guides

Each job section explains what changes in the price for that job. It then shows one labeled sample job, with a button that loads the sample inputs into the calculator.

**FAQ**
- The page had FAQPage schema but no FAQ visible on the page. Google expects FAQ markup to match visible content, so the FAQ is now on the page and the schema matches it word for word.
- I rewrote "How much should I charge for a patch?". The old answer gave "near $9 each" as a rough anchor, which reads like a recommended price.
- I added two questions: backings, and sewing the patch onto a garment.

**Email band**
- Text opacity went from .82 to .9, and the Margin Check link is now white and underlined.
- This fixes an axe color contrast failure (4.47:1 against the 4.5:1 minimum). That failure is on the live page today.

**Script**
- A small sample loader sets the five calculator inputs and fires the same input and change events typing would.
- It then scrolls to the calculator and puts focus on the width field. Scrolling is instant when the visitor has reduced motion turned on.
- It doesn't touch the math.

## Left exactly as it was

The calculator markup, the pricing script and the paid builder band are byte-identical to live. I checked each with a diff. The intro stats (5.0, 39 reviews, 465 tools sold) are also unchanged, and I didn't re-verify them.

## Sample jobs

These are sample inputs only, run through the calculator's own code with its fixed demo settings: $50/hr labor, 15% overhead, 40% target margin, heat-seal backing. The page labels each one "Sample job. Not a recommended price."

| Section | W x H | Coverage | Per run | Qty | Stitches | Min/patch | True cost | Per patch | Order total |
|---|---|---|---|---|---|---|---|---|---|
| Jacket / back | 10 x 8 | 50% | 1 | 6 | 80,000 | 116.3 | $116.90 | $194.84 | $1,052.13 |
| (same, 100% coverage) | 10 x 8 | 100% | 1 | 6 | 160,000 | | | $379.68 | |
| Hats | 3 x 2 | 100% | 8 | 48 | 12,000 | 2.4 | $3.18 | $5.30 | $203.43 |
| Dog | 4 x 1.5 | 50% | 2 | 2 | 6,000 | 5.3 | $5.85 | $9.75 | $19.49 |
| (same, 10 run 8 per sheet) | 4 x 1.5 | 50% | 8 | 10 | | | | $3.41 | |
| Name tags | 4 x 2 | 50% | 6 | 12 | 8,000 | 2.2 | $3.05 | $5.09 | $51.91 |
| Rush, normal run | 3 x 3 | 100% | 6 | 25 | 18,000 | 4.6 | $5.55 | $9.26 | $185.12 |
| Rush, 2 per run | 3 x 3 | 100% | 2 | 25 | 18,000 | 13.9 | $14.41 | $24.01 | $480.23 |

If anyone changes the calculator's demo constants, these numbers go stale. Rerun them and update the text.

## Fences checked

- No rates, rate cards or worked scenarios from the paid Embroidery Pricing System or the What to Charge guide. Every number comes from this page's own calculator.
- No price grid of our rates.
- No Etsy links added. The existing Organization schema has a `sameAs` to the Etsy shop, and I left it alone.
- No em dashes or en dashes. No exclamation points in the copy. Never "undercharging".
- No version numbers.

## QA

- **axe** (WCAG 2.0/2.1 A and AA plus best practice): 0 violations on the draft at 1280 and 375 wide. The live page has 2 today, both from the email band contrast fixed above.
- **Sideways scroll:** none at 375, 390, 768 or 1280.
  - At 320 wide the calculator section is 20px too wide. This happens on live too, it sits inside the calculator I was told not to touch, and I didn't change it.
- **Sample buttons:** all five load their inputs. The results match the numbers in the copy, and focus lands on the width field.
- **Structured data:** JSON-LD parses, and the FAQPage has 7 questions matching the visible FAQ.

## After publishing

- Watch Search Console for this URL and the Patch Price Builder URL for 4 to 6 weeks: impressions, position and clicks on the "patch price calculator" searches.
- Possible follow-up, not done here: a plain link from the Patch Price Builder page to this free page, so Google sees which one answers "calculator" searches.
