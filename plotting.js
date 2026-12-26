"use strict";

/**
 * Shared time-series plotting helper: a single line, x mapped to time,
 * y auto-scaled to whatever's currently in the buffer -- no fixed
 * resolution/voltage range assumed, so it works unchanged regardless of
 * the MCU's ADC/DAC resolution. Factored out so demos that plot a
 * channel's buffer don't each reimplement the same map() calls.
 *
 * Classic (non-module) script: shares the top-level scope with the other
 * files in this p5.js project.
 *
 * buffer: a RingBuffer of {t, v} entries (ring_buffer.js), e.g.
 * adc[channel].buffer -- one channel's buffer, in this call's own units.
 * index/total: optional band layout -- splits the canvas into `total`
 * equal horizontal bands and draws into band `index` (0-based, top to
 * bottom), each with its own margin. Defaults to one full-canvas band.
 *
 * Performance note: this draws via the raw canvas context (p5's
 * `drawingContext`) instead of beginShape()/vertex(), and walks the
 * buffer with its zero-allocation forEach() instead of toArray(). At a
 * few hundred points per channel, 60 times a second, p5's per-vertex
 * bookkeeping and the fresh array toArray() would build every frame were
 * the actual bottleneck on slower boards -- not the map() arithmetic
 * itself. Same line, same auto-scaling, several times less per-frame
 * work.
 *
 * Returns the axis range actually plotted -- { tMin, tMax, vMin, vMax }
 * -- or null if there weren't enough points to draw (so a caller that
 * wants, say, a min/max readout doesn't need to walk the buffer a second
 * time just to get numbers it already computed once here).
 */
const PLOT_MARGIN = 10; // px reserved above/below each band

function plotGraph(buffer, index = 0, total = 1, strokeColor = "#000000") {
  if (buffer.count < 2) return null;

  const bandHeight = height / total;
  const yTop = index * bandHeight + PLOT_MARGIN;
  const yBottom = (index + 1) * bandHeight - PLOT_MARGIN;

  // Axis ranges, in one zero-allocation pass over the buffer: t is
  // monotonically increasing as samples are pushed, so the first entry
  // visited is tMin and the last is tMax -- no separate first/last
  // lookup needed.
  let tMin, tMax;
  let vMin = Infinity,
    vMax = -Infinity;
  let first = true;
  buffer.forEach((p) => {
    if (first) {
      tMin = p.t;
      first = false;
    }
    tMax = p.t;
    if (p.v < vMin) vMin = p.v;
    if (p.v > vMax) vMax = p.v;
  });
  if (vMin === vMax) {
    vMin -= 1;
    vMax += 1;
  }

  // Scale factors computed once, applied per point below -- equivalent to
  // map(p.t, tMin, tMax, 0, width) / map(p.v, vMin, vMax, yBottom, yTop),
  // just without paying for a generic, bounds-checked map() call twice
  // per point.
  const xScale = width / (tMax - tMin || 1);
  const yScale = (yBottom - yTop) / (vMax - vMin);

  noFill();
  const ctx = drawingContext;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = typeof STROKE_WEIGHT === "number" ? STROKE_WEIGHT : 1;
  ctx.beginPath();
  let started = false;
  buffer.forEach((p) => {
    const x = (p.t - tMin) * xScale;
    const y = yBottom - (p.v - vMin) * yScale;
    if (started) ctx.lineTo(x, y);
    else {
      ctx.moveTo(x, y);
      started = true;
    }
  });
  ctx.stroke();
  ctx.lineWidth = 1;

  return { tMin, tMax, vMin, vMax, yTop, yBottom };
}
