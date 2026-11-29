# Visuals – Design (short)

**Why:** quick visual overview where a picture says more than a number, in the look of the muscle figure.

**Goals**
- Training: the muscle figure in real 3D, turned freely with finger or mouse, tap a muscle to see its sets.
- Ernährung: a water glass that fills to the day's goal; a protein shaker that fills to the protein target.
- Finanzen: a banknote that fills from left to right with the progress to a savings goal the user sets.
- Recovery: a battery for the morning check (sum of 15), coloured like the traffic light.

**Non-goals:** carbohydrates and fat – the dishes carry only protein values; vessels for them come once the data has them (e.g. from Notion). No realistic anatomy model.

**Anti-goals:** decoration without information; a figure that blocks scrolling on the phone; anything that breaks offline use.

**Approaches for 3D**
1. three.js from a CDN – mature, but an outside dependency and not offline unless cached.
2. *Own small WebGL renderer, chosen:* the body built from ellipsoids (like a mannequin), muscle groups as own ellipsoids on the surface, shaded with a rim glow in the accent colour. No dependency, works offline, same approach as the hand-drawn brain.
3. CSS-3D layers – cheap, but only a flat card turning, no real depth.

**Decided**
- Pure, tested parts: the figure's parts (mirrored, every muscle group present), the ellipsoid mesh, picking by ray–ellipsoid intersection, the colour per load.
- Drag turns (yaw free, pitch ±30°), with inertia; vertical swipes still scroll the page (`touch-action: pan-y` and turning only on mostly-horizontal drags... pitch only with mouse or two fingers is not needed – pitch follows vertical drag only once the drag is locked horizontal). Buttons Vorne / Hinten. Tap → name and sets below. Reduced motion: no inertia, no idle sway.
- No WebGL → the existing SVG figure stays as fallback; the overview tile keeps the mini SVG figure.
- Savings goal: `cx.fingoal = { amt (cents), basis: 'nw' | 'invest' }`, travels with the sync; set in Finanzen → Übersicht.
- All visuals have a text equivalent (aria-label / numbers next to them).

**Left to the builder:** exact proportions, colours within the neon tokens.
