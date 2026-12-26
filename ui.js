"use strict";

/**
 * UI, HUD, EKG-Raster und Export-Funktionen für den EKG-Monitor.
 *
 * Klassisches (nicht-modulares) Skript: teilt sich den Top-Level-Scope mit
 * adc0_scope_demo.js und den übrigen Projektdateien.
 */

let chkBpmThreshold;
let leadButtons = [];
let btnPause;
let btnExportCsv;
let btnScreenshot;
let filterToggleButtons = [];

function setupUi() {
  setupControlButtons();
  setupTopControls();
  positionButtons();
}

function positionButtons() {
  if (!mainCanvas) return;
  const cp = mainCanvas.position();
  if (btnPause) btnPause.position(cp.x + width - 425, cp.y + height - 42);
  if (btnExportCsv) btnExportCsv.position(cp.x + width - 300, cp.y + height - 42);
  if (btnScreenshot) btnScreenshot.position(cp.x + width - 155, cp.y + height - 42);

  if (chkBpmThreshold) {
    chkBpmThreshold.position(cp.x + 368, cp.y + 12);
  }

  if (leadButtons.length > 0) {
    const gap = 6;
    const totalWidth =
      leadButtons.reduce((sum, item) => sum + item.width, 0) + gap * (leadButtons.length - 1);
    let lx = cp.x + width - totalWidth - 12;
    const ly = cp.y + 10;
    for (const item of leadButtons) {
      item.btn.position(lx, ly);
      lx += item.width + gap;
    }
  }

  let fx = cp.x + 12;
  const fy = cp.y + height - 42;
  for (const item of filterToggleButtons) {
    item.btn.position(fx, fy);
    fx += item.width + 8;
  }
}

// ---------------------------------------------------------------------
// Zeichen-Helfer für draw(): Threshold-Linie, HUD-Boxen & EKG-Raster
// ---------------------------------------------------------------------

function drawThresholdLine(range) {
  if (
    !bpmEnabled ||
    !range ||
    !adaptiveStage ||
    adaptiveStage.threshold === null ||
    !Number.isFinite(adaptiveStage.threshold)
  ) {
    return;
  }

  const th = adaptiveStage.threshold;
  const yTop = range.yTop;
  const yBottom = range.yBottom;
  const yScale = (yBottom - yTop) / (range.vMax - range.vMin || 1);
  const yTh = yBottom - (th - range.vMin) * yScale;

  if (yTh >= yTop && yTh <= yBottom) {
    const ctx = drawingContext;
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = "#1e64d2";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, yTh);
    ctx.lineTo(width, yTh);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawStatusHud(range) {
  push();
  noStroke();
  textFont("monospace");

  // 1. EKG Status-Box oben links
  fill(255, 255, 255, 230);
  rect(8, 6, 350, 52, 4);

  fill(30);
  textSize(13);
  textStyle(BOLD);

  const bpmText =
    bpmEnabled && adaptiveStage && adaptiveStage.bpm ? adaptiveStage.bpm : "--";
  const polText =
    bpmEnabled && adaptiveStage
      ? adaptiveStage.polarity >= 0
        ? "+"
        : "-"
      : "--";

  text(`BPM: ${bpmText}`, 16, 24);
  text(`Pol: ${polText}`, 115, 24);

  if (paused) {
    fill(200, 30, 30);
    text("● PAUSIERT", 200, 24);
  } else {
    fill(20, 150, 50);
    text("● LIVE", 200, 24);
  }

  textStyle(NORMAL);
  textSize(12);
  fill(60);
  if (range) {
    const minMv = ecgRawToMv(range.vMin);
    const maxMv = ecgRawToMv(range.vMax);
    const difMv = maxMv - minMv;
    text(
      `min:${minMv.toFixed(2)} max:${maxMv.toFixed(2)} dif:${difMv.toFixed(2)} mV`,
      16,
      44
    );
  } else {
    text(`min:--  max:--  dif:-- mV`, 16, 44);
  }

  // 2. Elektrodenkontakt-Box (RE auf A2, LE auf A3) oben Mitte-Rechts
  fill(255, 255, 255, 230);
  rect(605, 6, 290, 52, 4);

  const rawA2 = dcAvgA2 ? dcAvgA2.meanRaw() : null;
  const rawA3 = dcAvgA3 ? dcAvgA3.meanRaw() : null;

  textSize(12);
  textStyle(BOLD);
  if (rawA2 !== null && rawA3 !== null) {
    const uA2 = (rawA2 / ADC_MAX) * V_REF_V;
    const uA3 = (rawA3 / ADC_MAX) * V_REF_V;
    const contact = evaluateElectrodeContact(uA2, uA3, VG_V);

    drawContactRow(615, 24, "RE", contact.right, uA2 * 1000);
    drawContactRow(615, 44, "LE", contact.left, uA3 * 1000);
  } else {
    fill(110);
    text("● RE (A2): -- kΩ", 615, 24);
    text("● LE (A3): -- kΩ", 615, 44);
  }

  pop();
}

function drawContactRow(x, y, sideLabel, info, uMv) {
  let col;
  let resText;

  if (info.status === "GOOD") {
    col = [22, 163, 74]; // Grün
    resText = info.rOhm < 250e3 ? "< 250 kΩ" : `${Math.round(info.rOhm / 1000)} kΩ`;
  } else if (info.status === "MEDIUM") {
    col = [217, 119, 6]; // Gelb/Orange
    resText = `${Math.round(info.rOhm / 1000)} kΩ`;
  } else if (info.status === "POOR") {
    col = [220, 38, 38]; // Rot
    resText = `${Math.round(info.rOhm / 1000)} kΩ`;
  } else if (info.status === "NO_CONTACT") {
    col = [220, 38, 38]; // Rot
    resText = "Kein Kontakt";
  } else {
    col = [100, 116, 139]; // Grau
    resText = "Kein Kabel";
  }

  fill(col[0], col[1], col[2]);
  text(`● ${sideLabel}: ${resText}`, x, y);

  fill(90);
  textStyle(NORMAL);
  text(`(${Math.round(uMv)} mV)`, x + 185, y);
  textStyle(BOLD);
}

function createEcgGrid(w, h, bands = 1) {
  const gfx = createGraphics(w, h);
  gfx.background(254, 245, 243);

  const minorStep = 10;
  const majorStep = 50;

  gfx.stroke(245, 203, 198);
  gfx.strokeWeight(0.6);
  for (let x = 0; x <= w; x += minorStep) {
    if (x % majorStep !== 0) gfx.line(x, 0, x, h);
  }
  for (let y = 0; y <= h; y += minorStep) {
    if (y % majorStep !== 0) gfx.line(0, y, w, y);
  }

  gfx.stroke(228, 140, 134);
  gfx.strokeWeight(1.3);
  for (let x = 0; x <= w; x += majorStep) gfx.line(x, 0, x, h);
  for (let y = 0; y <= h; y += majorStep) gfx.line(0, y, w, y);

  if (bands > 1) {
    gfx.stroke(140, 90, 90);
    gfx.strokeWeight(2);
    const bandHeight = h / bands;
    for (let b = 1; b < bands; b++) {
      const y = b * bandHeight;
      gfx.line(0, y, w, y);
    }
  }

  return gfx;
}

// ---------------------------------------------------------------------
// DOM-Steuerelemente (Checkbox, Lead-Buttons, Pause/Export, Filter-Buttons)
// ---------------------------------------------------------------------

function setupTopControls() {
  chkBpmThreshold = createCheckbox(" BPM-Messung & Threshold", true);
  chkBpmThreshold.style("font-family", "monospace");
  chkBpmThreshold.style("font-size", "12px");
  chkBpmThreshold.style("font-weight", "bold");
  chkBpmThreshold.style("color", "#1e3a8a");
  chkBpmThreshold.style("background", "rgba(255, 255, 255, 0.92)");
  chkBpmThreshold.style("border", "1.5px solid #3b82f6");
  chkBpmThreshold.style("border-radius", "4px");
  chkBpmThreshold.style("padding", "5px 10px");
  chkBpmThreshold.style("box-shadow", "0 2px 5px rgba(0,0,0,0.12)");
  chkBpmThreshold.changed(() => {
    bpmEnabled = chkBpmThreshold.checked();
    if (adaptiveStage) {
      adaptiveStage.enabled = bpmEnabled || adaptiveStage.smoothingEnabled;
    }
    needsRedraw = true;
  });

  // Alternativ wählbare Ableitungs-Buttons (Lead I, II, III) oben rechts
  const leads = ["I", "II", "III"];
  leadButtons = leads.map((leadId) => {
    const isSelected = leadId === selectedLead;
    const btn = createButton(`${isSelected ? "●" : "○"} Lead ${leadId}`);
    styleLeadButton(btn, isSelected);
    const measuredWidth = Math.max(104, Math.ceil(btn.elt.getBoundingClientRect().width) + 6);
    btn.style("width", `${measuredWidth}px`);
    btn.mousePressed(() => {
      if (selectedLead === leadId) return;
      selectedLead = leadId;
      for (const item of leadButtons) {
        const active = item.id === selectedLead;
        item.btn.html(`${active ? "●" : "○"} Lead ${item.id}`);
        styleLeadButton(item.btn, active, item.width);
      }
    });
    return { id: leadId, btn, width: measuredWidth };
  });
}

function styleLeadButton(btn, selected, w = null) {
  btn.style("font-family", "monospace");
  btn.style("font-size", "12px");
  btn.style("font-weight", "bold");
  btn.style("white-space", "nowrap");
  if (w !== null) btn.style("width", `${w}px`);
  btn.style("border-radius", "4px");
  btn.style("padding", "6px 10px");
  btn.style("cursor", "pointer");
  btn.style("box-shadow", "0 2px 5px rgba(0,0,0,0.12)");
  btn.style("transition", "all 0.15s ease");
  if (selected) {
    btn.style("background", "#1d4ed8");
    btn.style("border", "1.5px solid #1e3a8a");
    btn.style("color", "#ffffff");
  } else {
    btn.style("background", "rgba(255, 255, 255, 0.92)");
    btn.style("border", "1.5px solid #94a3b8");
    btn.style("color", "#334155");
  }
}

function setupControlButtons() {
  // 1. Pause / Weiter
  btnPause = createButton("⏸ Pause");
  styleButton(btnPause, "#888");
  btnPause.mousePressed(() => {
    paused = !paused;
    if (paused) {
      btnPause.html("▶ Fortsetzen");
      btnPause.style("background", "#ffddaa");
      btnPause.style("border-color", "#e08020");
      btnPause.style("color", "#994400");
    } else {
      btnPause.html("⏸ Pause");
      btnPause.style("background", "rgba(255, 255, 255, 0.95)");
      btnPause.style("border-color", "#888");
      btnPause.style("color", "#333");
    }
    needsRedraw = true;
  });

  // 2. CSV Export
  btnExportCsv = createButton("💾 CSV Export");
  styleButton(btnExportCsv, "#558b2f");
  btnExportCsv.mouseOver(() => {
    btnExportCsv.style("background", "#558b2f");
    btnExportCsv.style("color", "#fff");
  });
  btnExportCsv.mouseOut(() => {
    btnExportCsv.style("background", "rgba(255, 255, 255, 0.95)");
    btnExportCsv.style("color", "#333");
  });
  btnExportCsv.mousePressed(exportBufferAsCsv);

  // 3. Screenshot
  btnScreenshot = createButton("📷 Screenshot");
  styleButton(btnScreenshot, "#d48079");
  btnScreenshot.mouseOver(() => {
    btnScreenshot.style("background", "#d48079");
    btnScreenshot.style("color", "#fff");
  });
  btnScreenshot.mouseOut(() => {
    btnScreenshot.style("background", "rgba(255, 255, 255, 0.95)");
    btnScreenshot.style("color", "#333");
  });
  btnScreenshot.mousePressed(() => {
    saveCanvas(getExportBaseName(), "png");
  });
}

function setupFilterToggleButtons() {
  const hpFreq = hpStage && hpStage.f0 !== undefined ? hpStage.f0 : HP_FREQ_HZ;
  const lpFreq = lpStage && lpStage.f0 !== undefined ? lpStage.f0 : LP_FREQ_HZ;
  const notchFreq = notchStage && notchStage.f0 !== undefined ? notchStage.f0 : NOTCH_FREQ_HZ;
  const avgWin = avgStage && avgStage.windowSize !== undefined ? avgStage.windowSize : AVG_WINDOW;

  const configs = [
    { label: `HP ${hpFreq}Hz`, stage: hpStage },
    { label: `TP ${lpFreq}Hz`, stage: lpStage },
    { label: `Notch ${notchFreq}Hz`, stage: notchStage },
    { label: `Avg (${avgWin})`, stage: avgStage },
    { label: "Adaptiv", stage: adaptiveStage, isAdaptiveSmoothing: true },
  ];

  filterToggleButtons = configs.map((cfg) => {
    const initialActive = cfg.isAdaptiveSmoothing
      ? cfg.stage.smoothingEnabled
      : cfg.stage.enabled;
    const btn = createButton(`${initialActive ? "✓" : "✗"} ${cfg.label}`);
    styleFilterButton(btn, initialActive);
    const measuredWidth = Math.max(104, Math.ceil(btn.elt.getBoundingClientRect().width) + 8);
    btn.style("width", `${measuredWidth}px`);

    btn.mousePressed(() => {
      if (cfg.isAdaptiveSmoothing) {
        // Schaltet nur die Glättung ein/aus, damit BPM/Threshold/Polarität
        // auch bei deaktiviertem Adaptiv-Filter ohne doppelte Deque-Rechnung weiterlaufen!
        cfg.stage.smoothingEnabled = !cfg.stage.smoothingEnabled;
        cfg.stage.enabled = bpmEnabled || cfg.stage.smoothingEnabled;
        const active = cfg.stage.smoothingEnabled;
        btn.html(`${active ? "✓" : "✗"} ${cfg.label}`);
        styleFilterButton(btn, active, measuredWidth);
      } else {
        cfg.stage.enabled = !cfg.stage.enabled;
        btn.html(`${cfg.stage.enabled ? "✓" : "✗"} ${cfg.label}`);
        styleFilterButton(btn, cfg.stage.enabled, measuredWidth);
      }
      needsRedraw = true;
    });
    return { btn, stage: cfg.stage, width: measuredWidth };
  });
}

function styleFilterButton(btn, enabled, w = null) {
  btn.style("font-family", "monospace");
  btn.style("font-size", "12px");
  btn.style("font-weight", "bold");
  btn.style("white-space", "nowrap");
  if (w !== null) btn.style("width", `${w}px`);
  btn.style("border-radius", "4px");
  btn.style("padding", "6px 10px");
  btn.style("cursor", "pointer");
  btn.style("box-shadow", "0 2px 5px rgba(0,0,0,0.15)");
  btn.style("transition", "all 0.15s ease");
  if (enabled) {
    btn.style("background", "rgba(232, 245, 233, 0.95)");
    btn.style("border", "1.5px solid #2e7d32");
    btn.style("color", "#1b5e20");
  } else {
    btn.style("background", "rgba(255, 235, 238, 0.95)");
    btn.style("border", "1.5px solid #c62828");
    btn.style("color", "#b71c1c");
  }
}

function styleButton(btn, borderColor) {
  btn.style("font-family", "monospace");
  btn.style("font-size", "12px");
  btn.style("font-weight", "bold");
  btn.style("color", "#333");
  btn.style("background", "rgba(255, 255, 255, 0.95)");
  btn.style("border", `1.5px solid ${borderColor}`);
  btn.style("border-radius", "4px");
  btn.style("padding", "6px 12px");
  btn.style("cursor", "pointer");
  btn.style("box-shadow", "0 2px 5px rgba(0,0,0,0.15)");
  btn.style("transition", "all 0.15s ease");
}

// ---------------------------------------------------------------------
// Daten-Export (CSV & Dateinamen mit Ableitung + Filterstatus)
// ---------------------------------------------------------------------

function extractBufferArray(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw.toArray === "function") return raw.toArray();
  if (ArrayBuffer.isView(raw)) return Array.from(raw);
  if (raw.data && (Array.isArray(raw.data) || ArrayBuffer.isView(raw.data))) {
    return Array.from(raw.data);
  }
  if (raw.buffer && (Array.isArray(raw.buffer) || ArrayBuffer.isView(raw.buffer))) {
    return Array.from(raw.buffer);
  }
  if (typeof raw[Symbol.iterator] === "function") return Array.from(raw);
  if (typeof raw.length === "number") return Array.from(raw);
  if (typeof raw.size === "number") {
    const list = [];
    for (let i = 0; i < raw.size; i++) {
      list.push(typeof raw.get === "function" ? raw.get(i) : raw[i]);
    }
    return list;
  }
  return [];
}

function exportBufferAsCsv() {
  if (!adc || !adc[0] || !adc[0].buffer) return;

  const data0 = extractBufferArray(adc[0].buffer);
  if (!data0 || data0.length === 0) return;

  const lines = ["index,time_sec,value_raw,value_mv"];
  const dt = 1.0 / ADC_RATE_HZ;

  for (let i = 0; i < data0.length; i++) {
    const item = data0[i];
    let rawVal;
    let timeSec;
    if (item !== null && typeof item === "object") {
      rawVal = item.v ?? item.value ?? item.val ?? item.y ?? item[0] ?? 0;
      timeSec = item.t !== undefined ? (item.t / 1000.0).toFixed(4) : (i * dt).toFixed(4);
    } else {
      rawVal = item;
      timeSec = (i * dt).toFixed(4);
    }
    const mvVal = ecgRawToMv(rawVal).toFixed(4);
    lines.push(`${i},${timeSec},${rawVal},${mvVal}`);
  }

  saveStrings(lines, getExportBaseName(), "csv");
}

function getActiveFilterTag() {
  const active = [];
  if (hpStage && hpStage.enabled) active.push("HP");
  if (lpStage && lpStage.enabled) active.push("TP");
  if (notchStage && notchStage.enabled) active.push("Notch");
  if (avgStage && avgStage.enabled) active.push("Avg");
  if (adaptiveStage && adaptiveStage.smoothingEnabled) active.push("Adaptiv");
  return active.length > 0 ? active.join("_") : "Raw";
}

function getExportBaseName() {
  return `Lead_${selectedLead}_${getActiveFilterTag()}_${getTimestamp()}`;
}

function getTimestamp() {
  return `${year()}${nf(month(), 2)}${nf(day(), 2)}_${nf(hour(), 2)}${nf(minute(), 2)}${nf(second(), 2)}`;
}
