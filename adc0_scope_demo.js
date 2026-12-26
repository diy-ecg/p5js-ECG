"use strict";

// ---------------------------------------------------------------------
// Konfiguration (alle Parameter zentral an einer Stelle änderbar)
// ---------------------------------------------------------------------
const ADC_RATE_HZ = 200;
const ADC_MAX = 16383; // 14-Bit ADC (0..16383)
const V_REF_V = 3.3; // Betriebsspannung Arduino Uno Q in Volt
const V_REF_MV = V_REF_V * 1000; // 3300 mV
const VG_V = V_REF_V / 2; // Virtual Ground = 1.65 V
const ECG_GAIN = 210; // Verstärkungsfaktor des analogen EKG-Verstärkers (für mV am Körper)
const CONTACT_AVG_SAMPLES = 100; // 100 Samples @ 200 Hz = 500 ms (Vielfaches von 20 ms gegen 50-Hz-Brummen)
const BUFFER_SIZE = 800; // 4 Sekunden Sichtfenster bei 200 Hz

const HP_FREQ_HZ = 1.0; // Grenzfrequenz des Hochpassfilters in Hz (z.B. 0.5–1.0 für EKG, 2.0 gegen Drift)
const LP_FREQ_HZ = 30; // Grenzfrequenz des Tiefpassfilters in Hz
const NOTCH_FREQ_HZ = 50; // Sperrfrequenz des Notch-Filters in Hz (50 Hz Europa, 60 Hz USA)
const NOTCH_Q = 3.0; // Güte des 50-Hz-Notch-Filters (3.0 = wenig Nachschwingen, 10.0 = sehr schmal)
const AVG_WINDOW = 4; // Fensterbreite (Samples) für den gleitenden Mittelwertfilter
const STROKE_WEIGHT = 2; // Strichstärke der EKG-Linie (1, 2 oder 3)

// ---------------------------------------------------------------------
// Gemeinsamer Programmzustand (auch genutzt von ui.js & filters.js)
// ---------------------------------------------------------------------
let adc;
let paused = false; // attachFilter() (filters.js) prüft dieses Flag
let needsRedraw = true; // Dirty-Flag: Zeichnen nur, wenn neue Daten vorliegen
let bpmEnabled = true; // Gecachter Checkbox-Zustand (vermeidet DOM-Abfragen in draw())
let selectedLead = "I"; // Aktuell gewählte Ableitung ("I", "II" oder "III")

let filterChain;
let hpStage;
let lpStage;
let notchStage;
let avgStage;
let adaptiveStage;
let dcAvgA2;
let dcAvgA3;

let mainCanvas;
let gridGfx;

// ---------------------------------------------------------------------
// p5.js Lebenszyklus: setup(), draw(), windowResized()
// ---------------------------------------------------------------------
async function setup() {
  mainCanvas = createCanvas(1250, 550);

  // Drosselt die Zeichenschleife auf 20 FPS (passend zur 20-Hz-Paketrate von adc_delta)
  // und entkoppelt das Zeichnen vom WebSocket-Empfang (verhindert Paket-Stau / Lag).
  frameRate(20);

  connectBackend();

  gridGfx = createEcgGrid(width, height);
  setupUi();

  // 3 Kanäle: A0 (EKG), A2 (Kontakt Rechts RE), A3 (Kontakt Links LE)
  adc = await setupADC({ channels: [0, 2, 3], bufferSize: BUFFER_SIZE });

  hpStage = makeHighpass(HP_FREQ_HZ, ADC_RATE_HZ);
  lpStage = makeLowpass(LP_FREQ_HZ, ADC_RATE_HZ);
  notchStage = makeNotch(NOTCH_FREQ_HZ, ADC_RATE_HZ, NOTCH_Q);
  avgStage = makeMovingAverage(AVG_WINDOW);
  adaptiveStage = makeAdaptive(ADC_RATE_HZ);

  // Beim Programmstart sind Average und die adaptive Glättung deaktiviert
  avgStage.enabled = false;
  adaptiveStage.smoothingEnabled = false;

  // Reihenfolge für A0 (EKG): HP -> TP -> Notch -> Average -> Adaptiv (inkl. BPM-Detektor)
  filterChain = new FilterChain()
    .add(hpStage)
    .add(lpStage)
    .add(notchStage)
    .add(avgStage)
    .add(adaptiveStage);

  setupFilterToggleButtons();
  positionButtons();

  // A0 mit EKG-Filterkette
  attachFilter(adc[0], filterChain);

  // A2 (RE) und A3 (LE): ungefilterte DC-Mittelung über 500 ms für Elektrodenwiderstand
  dcAvgA2 = makeDcAverager(CONTACT_AVG_SAMPLES);
  dcAvgA3 = makeDcAverager(CONTACT_AVG_SAMPLES);
  adc[2].onData((samples) => {
    if (!paused) dcAvgA2.pushBatch(samples);
  });
  adc[3].onData((samples) => {
    if (!paused) dcAvgA3.pushBatch(samples);
  });
}

function draw() {
  if (!needsRedraw) return;
  needsRedraw = false;

  image(gridGfx, 0, 0);

  const range = adc && adc[0] ? plotGraph(adc[0].buffer, 0, 1, "#000000") : null;
  drawThresholdLine(range);
  drawStatusHud(range);
}

function windowResized() {
  positionButtons();
  needsRedraw = true;
}

// ---------------------------------------------------------------------
// Signal- & Elektrodenkontakt-Auswertung (Shield v4)
// ---------------------------------------------------------------------
function ecgRawToMv(rawVal) {
  return ((rawVal / ADC_MAX) * V_REF_MV) / ECG_GAIN;
}

function makeDcAverager(windowSize) {
  const buf = new Float64Array(windowSize);
  let idx = 0;
  let count = 0;
  let sum = 0;
  return {
    pushBatch(samples) {
      for (let i = 0; i < samples.length; i++) {
        const x = samples[i];
        if (count < windowSize) {
          buf[idx] = x;
          sum += x;
          count++;
        } else {
          sum = sum - buf[idx] + x;
          buf[idx] = x;
        }
        idx = (idx + 1) % windowSize;
      }
    },
    meanRaw() {
      return count > 0 ? sum / count : null;
    },
  };
}

/**
 * Berechnet Elektroden-Übergangswiderstand und Status aus gemittelten DC-Spannungen (in Volt).
 * Gemäß ECG_Hardware_Handover_p5js.md (Shield v4: VG = 1,65 V, R_Br = 10 MΩ).
 */
function evaluateElectrodeContact(uA2, uA3, vg = 1.65) {
  const uRef = vg - 0.01 * (uA2 + uA3);

  function evalSide(u) {
    if (u < 0.2) {
      return { rOhm: null, status: "NO_CABLE", label: "Kein Kabel" };
    }
    const denom = 2.0 * u - uRef;
    if (denom <= 0.02) {
      return { rOhm: Infinity, status: "NO_CONTACT", label: "Kein Kontakt" };
    }
    const rOhm = (10e6 * Math.max(0, uRef - u)) / denom;
    if (rOhm < 500e3) {
      return { rOhm, status: "GOOD", label: "Gut" };
    } else if (rOhm < 2e6) {
      return { rOhm, status: "MEDIUM", label: "Mittel" };
    } else {
      return { rOhm, status: "POOR", label: "Schlecht" };
    }
  }

  return {
    uRef,
    right: evalSide(uA2), // A2 = Rechter Arm (RE)
    left: evalSide(uA3), // A3 = Linker Arm (LE)
  };
}
