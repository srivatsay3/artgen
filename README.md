# Art generator

Makes the opening art for posts on the website. It's a separate project: it
writes one file, `art.json`, and the website shows whatever `art.json` a post
has. Either side can change freely as long as that file keeps the same format.

```
art-generator/  ──  art.json  ──▶  website/posts/<post>/art.json
```

---

## Making art: the Studio

```bash
python3 studio.py
```

Your browser opens the Studio. On the left you choose and adjust. On the right
you see the art exactly as your site will show it: same characters, colors,
drift, and clearings around your name and the title.

1. **Pick the post** under *Save into*. The preview uses its real title.
2. **Pick a source:**
   - **Pattern:** ripples, contours or marble. Each has its own sliders.
   - **Image:** any picture. Darker parts become denser art. Zoom and move it to frame it.
   - **Data:** a `.npy` or `.csv` 2D array from your research. Bigger values become denser art.
3. **Finish it.** These controls are the same for every source, so every post looks like part of one family:
   - *Variation:* a different arrangement of the same settings. Click **New variation** until one feels right.
   - *Coverage* and *Cloud detail:* how much of the page the art fills, and in how many patches.
   - *Contrast* and *Thin out:* how bold or airy it is.
   - *Colour* and *Cool / warm balance:* where the blues and oranges fall.
4. **Check it:** try the *Phone* screen, and drag *Scroll* to see how it fades as a reader scrolls.
5. **Click Save to post.** `art.json` goes straight into that post's folder, and your site's preview (`npm run dev`) shows it immediately.

The settings are saved inside `art.json`. To keep adjusting a post's art later, pick
the post and click **Open this post's current art**. Pattern art comes back with
all its sliders. For art made from an image or data, open that file again.

### Where's my website?

The Studio looks for the website next to this folder (`../website`), then at
`~/Desktop/website`. If it's somewhere else:

```bash
python3 studio.py --site ~/path/to/website
```

If it can't find the website, **Download** still works. Put the file in the
post's folder yourself.

---

## Making art from code

To generate art straight from a script, for example research code that already
has the array:

```python
from artfile import save
save("art.json", density)                  # 2D array, bigger = denser; cool left, warm right
save("art.json", density, tone=warmth)     # your own color: 0 = cool, 1 = warm
```

Or convert a file from the command line:

```bash
python3 artfile.py attention.npy art.json
python3 artfile.py photo.jpg art.json --tone image
```

Code-made art skips the Studio's finishing controls. Open the result in the
Studio (Data → choose the `art.json`) to see it in the preview.

Setup for the code route: `pip install -r requirements.txt` (numpy, pillow).
The Studio itself needs only Python.

---

## What's in here

| Path | What it is |
| --- | --- |
| `studio.py` | starts the Studio, and saves into your website's posts |
| `studio/` | the Studio page: `js/sources.js` (patterns, images, data, finishing), `js/preview.js` (the site's display, copied), `js/main.js` (the controls) |
| `artfile.py` | writes `art.json` from Python, and converts arrays and images |
| `examples/waves.py` | the ripples, as a Python script |

**Adding a pattern style:** add an entry to `STYLES` in `studio/js/sources.js`, with
its sliders under `params` and a `make()` that returns `density(x, y)` (0 to 1). It
shows up in the Studio's *Style* list automatically, and goes through the same
finishing as the others.

**If the website's display changes** (`src/art/frame.ts` or `port.ts` there), update
`studio/js/preview.js` to match, so the preview stays exact.

---

## The format (version 1)

```json
{
  "format":  "ascii-art",
  "version": 1,
  "width":   160,
  "height":  90,
  "density": "<base64: width × height bytes, row by row, 0 = empty … 255 = densest>",
  "tone":    "<base64: same shape, 0 = cool … 255 = warm (optional)>",
  "recipe":  { "...": "the Studio's settings (optional; the website ignores it)" }
}
```

If the format ever changes, bump `version` here and in the website's `src/art/port.ts`.
