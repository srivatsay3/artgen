# Art generator

Makes the opening art for posts on the website. It's a separate project from
the site: it writes one file, `art.json`, and the site displays whatever
`art.json` it's given. Either side can change freely as long as the file
format stays the same.

```
this project  ──  art.json  ──▶  website (src/content/writing/<post>/art.json)
```

## Setup

```bash
pip install -r requirements.txt     # numpy, pillow
```

## Making art

From your own code, hand `save()` a 2D array, where bigger values mean denser art:

```python
from artfile import save
save("art.json", density)                  # cool on the left, warm on the right
save("art.json", density, tone=warmth)     # your own tone: 0 = cool, 1 = warm
```

From an existing file:

```bash
python artfile.py attention.npy art.json            # .npy / .npz / .csv arrays
python artfile.py photo.jpg art.json --tone image   # images (darker = denser)
```

From the included example:

```bash
python examples/waves.py art.json --seed 7          # the ripples the site was designed with
```

Then copy `art.json` into the post's folder on the website:

```
website/src/content/writing/<post>/art.json
```

## Tips

- Aim for a wide shape, about 16:9. The site crops the art to fit the window and never squashes it.
- The art should reach every edge of the page. `save()` warns you if a side is nearly empty.
- `gamma` above 1 thins the art, and below 1 fills it out (`--gamma` on the command line).
- Don't worry about colors, characters, motion or layout. The site handles all of that, the same way for every post, so it stays consistent.

## The format (version 1)

```json
{
  "format":  "ascii-art",
  "version": 1,
  "width":   160,
  "height":  90,
  "density": "<base64: width × height bytes, row by row, 0 = empty … 255 = densest>",
  "tone":    "<base64: same shape, 0 = cool … 255 = warm (optional)>"
}
```

`artfile.py` is the only code that needs to know this. If the format ever
changes, bump `version` in both `artfile.py` and the site's `src/hero/port.ts`.
