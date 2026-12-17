// Easel — the guide Claude and Codex read once per session (easel_guide). Written for drawing well, not just drawing.
'use strict';

function guide({ doc, brushes }) {
  return `# Easel guide

## The canvas
- Coordinates are canvas pixels: x to the right, y down, (0,0) top-left. ${doc ? `The open drawing "${doc.name}" is ${doc.w}×${doc.h}.` : ''}
- Layers stack bottom to top. New drawings have "Colour" (paint) under "Ink" (ink).
- **Ink layers** keep every stroke as an editable line (edit_strokes can recolour, resize, move or delete it later). Put line art here.
- **Paint layers** are pixels. Put fills, shading, airbrush glows, watercolour and smudging here. Smudge only works on paint layers.
- Picture layers made by place_reference are tracing guides: see-through, locked, never exported.
- A **clipped** layer (clip:true) only shows where the nearest unclipped layer below it has paint. Shading and highlights go on clipped layers so they never spill outside the shape.
- Blend modes: a "Shadows" paint layer on multiply (with a cool purple-grey like #8a7fa8 at 0.5–0.7 opacity) and a "Light" layer on screen or overlay are the quickest way to good-looking shading.

## Brushes (size = diameter at full pressure)
${Object.entries(brushes).map(([k, b]) => `- **${k}** (default size ${b.size}${b.opacity < 1 ? `, opacity ${b.opacity}` : ''}): ${BRUSH_USE[k] || ''}`).join('\n')}

## Pressure makes lines look hand-drawn
- Points can be [x, y] or [x, y, pressure 0–1]. Without pressure, "pressure" picks the shape: taper (thin–thick–thin, default), start (heavy start, flicks out: hair, fur, eyelashes), end (builds up), even (mechanical), swell.
- Vary line weight on purpose: thicker on the outside silhouette and under forms (the shadow side), thinner on inner detail and the lit side. Overlapping strokes that meet at a corner read better than one perfect closed loop.
- You don't need many points: 4–12 per curve is plenty, Easel smooths through them (Catmull-Rom). For exact curves give "path" an SVG path d instead.

## draw_svg: the fastest way to draw something clean
- Write a normal SVG (viewBox recommended). Shapes with stroke → brush strokes on the ink layer; shapes with fill → flat colour on the paint layer below ("both" mode).
- Use width/x/y to place it. Keep stroke-width in the SVG's own units; it scales with the SVG.
- jitter 0.2–0.35 gives a natural hand wobble; 0 is exact. data-pressure on a shape changes its taper.
- Lines with no fill (fill="none") for details like eyebrows, hair strands and folds; filled shapes with a stroke for body parts.
- Draw in passes, not all in one SVG: big shapes first, look, then features, look, then details.
- Ink layers sit above colour layers, so a line of a part that is *behind* another part would show through it. Draw overlapping parts back to front with new_layers (e.g. new_layers "Tail", then "Body", then "Head"): each part gets its own colour layer and ink layer on top, and the colour of a front part covers the lines of the parts behind it.
- Gradients aren't drawn; use flat fills, then shade.

## Cartoon characters
1. Construction (optional, on a pencil layer you delete or hide later): a circle/egg for the head, centre line for facing direction, eye line, a simple gesture line for the body.
2. Shapes say personality: round = friendly, square = strong/stubborn, triangles = energetic or sneaky. Big head and eyes = cute. Keep one shape language per character.
3. Ink: silhouette first with a heavier line, then inner lines lighter.
4. Flats: one colour per area under the ink (draw_svg flats or fill). Leave no gaps; fill closes gaps up to "gap" px.
5. Shading: add_layer {kind:"paint", blend:"multiply", clip:true, position:"above:<part> colour", opacity:0.6} so shadows stay inside that part's colour, then draw_svg mode "flats" (paint_layer: that layer) with one shadow shape per form from a single light direction (usually top-left). Shapes may spill past the edges; clipping trims them. Then a few highlights (pale, clipped, normal or screen) on eyes, hair and cheeks. Soft blush: airbrush strokes on a clipped layer.
6. Look at it, zoomed out and in (look with region), and fix the weakest part before adding more.

## Caricatures
1. list_references → place_reference (a see-through tracing layer) → face_landmarks.
2. face_landmarks returns each feature's position plus proportions compared with an average face (e.g. "mouth 1.18× wider than average"). Exaggerate what is already distinctive (push it 30–80% further), shrink what's ordinary or small, keep the person's likeness in the eyes and the shape of the head/hair.
3. Keep the relationships: if the eyes are close together, draw them closer; if the jaw is wide, widen it; if the forehead is tall, make it taller. Big head, small body is the classic format.
4. Draw the new face over the tracing as construction, then hide the tracing (update_layer visible:false) and ink cleanly.
5. Never claim a caricature is of a specific real person unless the user said who it is.

## Colour
- Pick a small palette (4–7 colours plus darker/lighter versions). Shadows shift cooler and less saturated, highlights warmer.
- Skin: start from a mid tone (e.g. #e8b896, #c68a63, #8d5a3b) and shade with a multiply purple-grey rather than black.
- Line art doesn't have to be black: a very dark warm colour (#2a1f2d) looks richer.

## Checking and fixing
- Every drawing call returns a picture; look at it. look with region zooms into a face or hands.
- Wrong line? edit_strokes (move/scale/recolour/delete) on its id, or undo. Don't paint over mistakes.
- The user sees an "AI changes" chip and can undo everything you did in one click, so it's fine to try something bold.

## Characters across drawings
- save_character stores the look (description, palette, a picture). Call get_character before drawing a saved character again and match it.

## Exporting
- export → PNG/JPG/WebP in ~/Downloads (transparent:true for stickers). timelapse → a WebM of the drawing being made.
`;
}

const BRUSH_USE = {
  pencil: 'grainy, light where pressure is light. Sketching and construction lines.',
  ink: 'crisp, strong taper. Clean line art.',
  brush: 'very pressure-sensitive with a slightly rough edge. Expressive comic inking, hair, bold outlines.',
  marker: 'flat, even and see-through; overlapping separate strokes darken. Colouring and quick tones.',
  airbrush: 'soft, builds up slowly. Glows, blush, soft shading on paint layers.',
  watercolor: 'soft wet edges that darken where pigment pools; overlapping strokes multiply. Washes and backgrounds.',
  smudge: 'drags existing paint. Blending shading on paint layers (paint layers only).',
  eraser: 'removes. On ink layers prefer edit_strokes delete; the eraser stroke is stored like any other.',
};

module.exports = { guide };
