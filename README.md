# p5js-ECG – Echtzeit-EKG-Monitor für den Arduino Uno Q

Browser-basierter Echtzeit-EKG-Monitor in **p5.js** als Frontend für das **[UnoQ_Scope_for_p5js](https://github.com/diy-ecg/UnoQ_Scope_for_p5js)**-Backend auf dem **Arduino Uno Q** (in Kombination mit dem **DIY-ECG Shield v4**).

> [!CAUTION]
> **Wichtiger Hinweis:** Dieses Projekt dient ausschließlich Lehr-, Forschungs- und Experimentierzwecken. Es ist **kein zertifiziertes Medizinprodukt** und darf nicht für klinische oder diagnostische Zwecke eingesetzt werden.

---

## Funktionsumfang

- **Echtzeit-EKG-Darstellung (200 Hz, 14-Bit ADC):** Flüssiges, ressourcenschonendes Plotting über die native HTML5-Canvas-2D-API (`drawingContext`) mit vorgerendertem EKG-Millimeterpapier (`createGraphics`) und 20-FPS-Dirty-Flag-Rendering (optimiert für die QRB2210-MPU des Arduino Uno Q).
- **Modulare digitale Filterkette (live per Button schaltbar):**
  - Hochpassfilter (Biquad, Standard `1.0 Hz`) gegen Baseline-Drift
  - Tiefpassfilter (Biquad, Standard `30 Hz`) gegen Muskel-/HF-Rauschen
  - 50-Hz-Notch-Filter (Biquad, Güte `Q = 3.0`) gegen Netzbrummen
  - Gleitender Mittelwertfilter (`Avg (4)`, Fensterbreite konfigurierbar)
  - Adaptiver R-Zacken-Glättungsfilter (schont die steile QRS-Spitze)
- **Herzratenerkennung (BPM), Polarität & Threshold:**
  - Automatische R-Zacken-Detektion (2-Sekunden-Fenster mit monotonen Deques, 250 ms Refraktärzeit) in **jedem** Filtermodus
  - Ein-/ausschaltbare Checkbox mit gestrichelter Threshold-Linie direkt im EKG
- **Körperspannung in mV (`min`, `max`, `dif`):**
  - Automatische Umrechnung der 14-Bit-ADC-Werte ($V_{\text{REF}} = 3{,}3\,\text{V}$) unter Berücksichtigung des analogen Verstärkungsfaktors (`ECG_GAIN = 210`).
- **Elektrodenkontakt-Diagnose (`RE` & `LE`) mit Ampel & Widerstand in `kΩ`:**
  - Laufende 500-ms-DC-Mittelung auf `A2` (Rechts) und `A3` (Links) gemäß [ECG_Hardware_Handover_p5js.md](ECG_Hardware_Handover_p5js.md)
  - 4-Stufen-Ampel (`Kein Kabel`, `Kein Kontakt`, `Schlecht`, `Mittel`, `Gut` / `< 250 kΩ`) inkl. DC-Spannung in `mV`
- **Export & Ableitungsauswahl:**
  - Ableitungs-Buttons oben rechts (`Lead I`, `Lead II`, `Lead III`)
  - **Screenshot (`.png`)** und **CSV-Export (`.csv` mit `index,time_sec,value_raw,value_mv`)**
  - Automatische Dateinamen inkl. Ableitung, aktiven Filtern und Zeitstempel, z. B. `Lead_I_HP_TP_Notch_20261226_125000.png`

---

## Hardware-Belegung (Shield v4)

| Arduino Uno Q Pin | Signal | Verwendung im Sketch |
| :---: | :--- | :--- |
| **`A0`** | EKG (`Out`) | Gefilterter EKG-Graph, BPM-Erkennung, `min`/`max`/`dif` in mV |
| **`A2`** | Kontakt Rechts (`RE`) | Ungefilterte 500-ms-DC-Mittelung $\rightarrow$ Widerstand (`kΩ`) & Ampel |
| **`A3`** | Kontakt Links (`LE`) | Ungefilterte 500-ms-DC-Mittelung $\rightarrow$ Widerstand (`kΩ`) & Ampel |

Alle Schaltungsdetails, Formeln und Grenzwerte sind in [ECG_Hardware_Handover_p5js.md](ECG_Hardware_Handover_p5js.md) dokumentiert.

---

## Schnellstart

1. **Backend starten:** Auf dem Arduino Uno Q die App **[UnoQ_Scope_for_p5js](https://github.com/diy-ecg/UnoQ_Scope_for_p5js)** starten, sodass der lokale Socket.IO-Server unter `http://127.0.0.1:7000` erreichbar ist.
2. **Frontend öffnen:** `index.html` im Browser (z. B. Firefox auf dem Uno Q oder über den p5.js Web Editor) öffnen.
3. **Parameter anpassen:** Alle wichtigen Einstellungen liegen zentral am Anfang von [`adc0_scope_demo.js`](adc0_scope_demo.js):

```javascript
const ADC_RATE_HZ = 200;
const ECG_GAIN = 210;      // Verstärkungsfaktor des analogen EKG-Verstärkers
const HP_FREQ_HZ = 1.0;    // Hochpass-Grenzfrequenz in Hz
const LP_FREQ_HZ = 30;     // Tiefpass-Grenzfrequenz in Hz
const NOTCH_FREQ_HZ = 50;  // 50 Hz (Europa) / 60 Hz (USA)
const NOTCH_Q = 3.0;       // Güte des Notch-Filters
const AVG_WINDOW = 4;      // Fensterbreite für Moving Average
const STROKE_WEIGHT = 2;   // Strichstärke der EKG-Linie (1, 2 oder 3)
```

---

## Projektstruktur

| Datei | Aufgabe |
| :--- | :--- |
| `index.html` | Einstiegspunkt, lädt `p5.js`, `socket.io` und alle Projekt-Skripte |
| `adc0_scope_demo.js` | Haupt-Sketch: Konfiguration, `setup()`, `draw()`, DC-Mittelung & Elektrodenkontakt-Auswertung |
| `ui.js` | GUI-Buttons, HUD-Boxen, EKG-Millimeterpapier (`createEcgGrid`), Threshold-Linie & CSV/PNG-Export |
| `filters.js` | `FilterChain`, Biquad-Filter (HP/TP/Notch), Moving Average & adaptiver R-Peak/BPM-Detektor |
| `plotting.js` | Performantes Auto-Scale-Plotting über den nativen HTML5-Canvas-Kontext (`drawingContext`) |
| `ring_buffer.js` | Speicherfester $\mathcal{O}(1)$-Ringpuffer mit Zero-Allocation-`forEach()` |
| `adc_channel.js` | `AdcChannel` (Pub/Sub pro Kanal) & asynchrone `setupADC()`-Konfiguration |
| `transport.js` | Socket.IO-WebSocket-Verbindung, 16-Bit Self-Tagged-Sample-Decoder & Zeitachsen-Rekonstruktion |
| `ECG_Hardware_Handover_p5js.md` | Hardware-Dokumentation für Shield v4 & 3-Kanal-Einthoven-Shield |

---

## Vorlesungsfolien (Reveal.js)

Im Repository liegen vier direkt im Browser präsentierbare HTML-Foliensätze (Steuerung mit Pfeiltasten, Vollbild mit `F`, Übersicht mit `ESC`):

- [`vorlesung_folien.html`](vorlesung_folien.html) – Einführung: Arduino Uno Q, `UnoQ_Scope_for_p5js` & p5.js-EKG-Monitor
- [`vorlesung_folien_fortgeschrittene.html`](vorlesung_folien_fortgeschrittene.html) – Technischer Deep-Dive: AMP-Architektur, Bit-Framing, Biquad-DSP & monotone Deques
- [`vorlesung_folien_performance.html`](vorlesung_folien_performance.html) – Software-Performance: 20-Hz-Batching vs. 60 FPS, Dirty-Flag & Canvas 2D vs. WebGL/WebGPU
- [`vorlesung_folien_plotting.html`](vorlesung_folien_plotting.html) – Daten-Handling, `RingBuffer`-Funktionsweise & 2-Pass-Graph-Plotting
