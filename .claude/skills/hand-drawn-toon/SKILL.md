---
name: hand-drawn-toon
description: "MOST IMPORTANT DRAWING RULE for every video repo. Make all drawn characters, horses, props and scenes look hand-drawn, not like maths shapes: wobbly pressure lines, overshoot, double passes, line boil, off-register colour fills, paper grain, real contours, toon-history proportions. Use whenever you draw or animate anything."
---

# Hand-drawn toon (the creator's most important style rule, Dec 2026)

The creator's words: *"When you draw, it's really generic, they do not feel human… yours are just mathematical figures, lines, circle, semi circle."* He approved the fix in two demos: a pencil soldier walk cycle, then **two cartoon emperors charging on horseback and clashing swords in the toon-animated-history style** (`examples/emperor-duel.html`). He called this skill "the most important thing for you to understand". Apply it to **everything you draw** in any of his video repos.

## The rule in one line

Never ship a perfect circle, a ruler-straight line, a constant-width stroke or a flat shape with a hard digital edge. Every line goes through the ink engine (`inkline.js` / `inkline.py`) and every body part is built from real contours.

## What makes it feel drawn by a human (all of these, always)

1. **Wobble**: lines drift off their ideal path (3 layered sine waves along the arc length, ~0.7–1.1 px at 680 px wide).
2. **Pencil pressure**: open strokes start thin, swell in the middle, trail off (`sin^0.45` taper) and breathe slightly along their length. Closed outlines keep an even, slightly varying weight.
3. **Overshoot**: open lines run 1–3.5 px past their ends, like a quick hand.
4. **Double pass**: every stroke is traced twice; the second pass is lighter (30%), thinner and slightly offset, like a retraced sketch.
5. **Line boil**: the wobble is re-seeded every 2 video frames, so still drawings gently shimmer as in hand-drawn animation. Seeded, so renders are repeatable.
6. **Animate on twos**: poses change 12 times per second (at 24 fps hold each pose 2 frames; at 30 fps change pose every 2–3 frames). Smooth 30/60 fps tweening looks like software; use it only for camera moves.
7. **Off-register fills**: colour fills are printed ~1.6 px right and 1.1 px down from the ink line, like a cel or risograph print.
8. **Warm ink**: lines are `#261C16` (warm near-black), never pure `#000`.
9. **Paper grain**: finish every frame with `ink.grain()`.

## Drawing characters (contours, not primitives)

- **Build from contour points, not circles/rects.** A head is ~11 points with a jaw, cheek and chin; a horse is a bean-shaped barrel + a separate neck/head shape + an ear; a torso is a tapering coat with a belt. Use `ell()` only for eyes, gems and hands, and even those get the wobble.
- **Rig like a puppet**: separate parts (head, torso, upper arm, forearm, hand, thigh, shin, boot) joined at pivot points. Animate joint angles; never redraw a character per frame. Use `limb([joint, joint, joint], [w, w, w], colour)` for arms, legs, tails and blades.
- **Toon-animated-history proportions** (the approved look): big head (~40% of rider height), small body, big white eyes with a pupil looking at the target, a thick angry/worried brow stroke, a large nose shape, an open yelling mouth (dark red with a pink tongue) on action beats, chunky boots and hooves.
- **Depth**: far limbs use a darker shade of the body colour and are drawn first; near limbs last.
- **Detail strokes**: hatching on shaded sides (`ink.hatch`), cloth fold lines, armour scale marks, puttee wraps, mane spikes. Keep them light (alpha 0.3–0.6) and few.
- **Secondary motion**: capes, plumes, manes and tails wave on their own sine (`6 * sin(w * 1.3–1.6)`).
- **Action language**: speed lines during charges, dust puffs at hooves/feet, `ink.burst()` + a hand-lettered "CLANG!"/"BOOM!" plus a 2–4 frame screen shake on impacts, knock-back after a hit.

## Content rules (unchanged from each repo's own rules)

- **Original characters only.** Invent emperors, soldiers, kings, horses. Never draw a known cartoon/game/film character or a recognisable branded design. If a script names a famous character, use an original stand-in.
- **Real people** follow the repo's own rule (naah: labelled silhouette; toon-news-studio: generic coded figure with a name label; ok: the stick-figure narrator style). Never a caricature likeness of a real person.
- Existing recurring characters (e.g. naah's turbaned narrator, the yeah cast) keep their designs. This skill changes **how lines and fills are drawn**, not who the characters are.
- No comic action on tragedy beats (each repo's restraint rules still apply).

## Files in this skill

| File | What it is |
|---|---|
| `inkline.js` | The engine for browser canvas (`Inkline.canvas(ctx)`) and SVG/React (`Inkline.svg()` → `<path>` specs). Classic `<script>` or import. |
| `inkline.py` | Python port with identical output: `InkCairo(ctx)` for pycairo renderers, `InkGeom` + `to_manim()` for Manim. |
| `examples/emperor-duel.html` | The approved reference scene (two original emperors jousting). Copy its idioms: `duelist()` rig, `T()` local→world mapping with scale/tilt/mirror, gallop cycle, sword swing, clash effects. |
| `render.mjs` | Renders any page that defines `window.renderFrame(f)` to MP4 or stills: `node render.mjs page.html out.mp4 --frames 240 --fps 24`, `--stills 0,40,96`, `--clean` for the geometric comparison. |

## API (same names in JS and Python)

```js
const ink = Inkline.canvas(ctx, { seed: 11, boilEvery: 2, scale: 1 });  // scale ≈ canvasWidth / 680 if you draw in pixels
ink.frame(f);                                   // EVERY frame, before drawing (sets the boil)
ink.shape(points, '#B9733F', 2.4);              // filled + inked closed shape (w = 0 → fill only)
ink.line(points, 2.4, { alpha: .8 });           // open stroke (2 points = straight line, still wobbles)
ink.limb([hip, knee, ankle], [15, 10, 9], '#B9733F');
ink.hatch(points, 8, -1.1, .35);                // shading ticks
ink.dot(x, y, rx, ry, '#2A2018');               // pupil
ink.burst(x, y, 14, 34, '#FFD54A');             // impact star
ink.grain(.7);                                  // last
// helpers: Inkline.ell, pol (angle from straight down), lerp, add, rng
```
Python: `ink = InkCairo(ctx, seed=11, boil_every=2)`, then the same calls (`fill_alpha`, `no_offset` in snake_case).
Typical widths at a 680-px design space: body outlines 2.2–2.4, faces/hands 1.6–2, details 0.8–1.4, brows 3.

Draw in a fixed design space and scale the context (as the example does: 748×420 → 1280×720 with `ctx.setTransform`). Then widths need no `scale` option. If you draw directly in 1080p pixels instead, pass `scale: 1.6` (JS) / `scale=1.6` (Py).

## How each repo plugs it in

- **naah (History Cartoon Studio, React + SVG):** `import '../../.claude/skills/hand-drawn-toon/inkline.js'` (or copy it to `engine/lib/inkline.js`), make `const ink = Inkline.svg({ seed, boilEvery: 2 })`, call `ink.frame(frame)` with the Remotion-style frame number and map the returned specs: `{specs.map((p,i) => <path key={i} d={p.d} fill={p.fill} fillOpacity={p.opacity} fillRule={p.fillRule}/>)}`. Use it for new scene characters, rigs, props and story scenes. The narrator keeps his design.
- **yeah (Mythic Meme Shorts, canvas 1080×1920):** load `inkline.js` before `renderer/lib.js` in `renderer/index.html`; create `Inkline.canvas(ctx, { scale: 1.6 })` (or draw in a 680-wide design space) and route `drawPerson`, props and scenery outlines through `ink.shape/line/limb`. Keep the cast designs.
- **toon-news-studio (pycairo toonkit, 1280×720):** `from inkline import InkCairo` (copy `inkline.py` into `toonkit/` or add the skill folder to `sys.path`), `ink = InkCairo(c, seed=…, scale=1.9)`, call `ink.frame(fi)` per frame and replace `fill_stroke` outlines on bodies, props and sets. Caricature head PNGs stay as drawn.
- **ok (finance, Manim):** charts stay clean (they are data). Use the ink look only for the narrator figure, stick figures and illustrative props: `InkGeom(...).stroke(...)` → `to_manim()`.

## Checklist before rendering

- [ ] No raw `arc`/`circle`/`rect`/`strokeStyle` outlines left on characters or props (search for them).
- [ ] `ink.frame(f)` runs every frame; poses change on twos; boil is visible on held frames.
- [ ] Fills are off-register; ink is warm; grain is on.
- [ ] Heads, horses and bodies are contour shapes with features (jaw, nose, ear, knees, hooves), not primitives.
- [ ] Far limbs darker and drawn first; capes/manes/tails have secondary motion.
- [ ] Characters are original; real people follow the repo's rule.
- [ ] Render stills first (`--stills`) and look at them, then the MP4. Compare once with `--clean` if in doubt: the hand-drawn version should clearly read as drawn.
