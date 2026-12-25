# ASCII Photo Studio

Offline, single-file photo-to-ASCII studio inspired by glowing monospace eye close-ups on black terminal windows. Runs completely locally in your browser with no backend, no packages, no CDN resources, and no uploads.

## Open / Run

### Option 1: Open directly (fastest)
Double-click [index.html](./index.html) or run:

```bash
# From the repository directory on macOS:
open index.html
```

### Option 2: Local static server (optional)
If your browser restricts clipboard access on `file://` URLs:

```bash
# From the repository directory:
python3 -m http.server 8765 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8765`.

### Mobile (iPhone / Android)
Copy `index.html` to your phone (AirDrop, Files, or local Wi-Fi server) and open it in Safari or Chrome. All processing stays on-device.

## Features
- **Local import & drop**: PNG, JPEG, and WebP (magic-byte validated, 20 MB file limit, 64 MP decode limit, corrupt/invalid error banner).
- **Synthetic default sample**: Procedurally generated geometric dual-iris optic art (no real faces or photos).
- **Framing & Eye band preset**: `Full`, `Eye band` (wide portrait strip), `Square`, `Portrait`, zoom `1×–4×`, pan sliders, direct drag-to-pan on preview, and arrow-key nudging.
- **Density-mapped monospace renderer**: Auto-calibrated glyph aspect ratio, Rec. 709 luminance, alpha compositing onto black, `40–240` columns, brightness, contrast, invert.
- **Ramps & terminal styling**: `Standard`, `Detailed`, `Minimal`, `Blocks`, `Binary`, `Custom`; palettes `White`, `Green`, `Amber`, and `Original RGB`; phosphor glow (2-pass offscreen blur, cross-browser); scanlines overlay.
- **Animation & accessibility**: `Scanline sweep`, `Type-in reveal`, `Static frame`, play/pause/restart, automatic `prefers-reduced-motion` support, keyboard navigation, and visible focus states.
- **Exports**:
  - **Copy text** (Clipboard API with `execCommand` fallback)
  - **Download `.txt`**
  - **Download `PNG`** (borderless pure-black canvas, up to `2400px`)
  - **Optional Video export (`WebM`/`MP4`)**: Uses `canvas.captureStream(30)` + `MediaRecorder` when supported by your browser; otherwise disabled cleanly with a note to use Film View + screen recording.
- **Film View (clean full-screen)**: Hides all UI chrome for filming a reel; native fullscreen with CSS fixed-viewport fallback for iOS Safari.

## Keyboard Shortcuts
- `Space`: Play / pause animation
- `R`: Restart reveal animation
- `I`: Invert luminance
- `F`: Toggle Film View (clean full-screen)
- `Esc`: Exit Film View / dismiss error
- `Arrow keys` (focused on crop preview): Pan frame (`Shift` for larger steps)

## Privacy & Limits
- Strict Content Security Policy (`connect-src 'none'`, `default-src 'none'`) blocks all outbound network activity.
- Files larger than 20 MB or 64 megapixels are rejected to keep mobile tabs responsive.
- **Video export note**: Browser `MediaRecorder` support varies across Safari/mobile builds. Output bitrate/frame rate depends on your browser encoder; for vertical 9:16 Reels at highest quality, use **Film View** with macOS/iOS screen recording.

## Regression checks

With a current Node.js installation (no npm dependencies required), run:

```bash
node --test tests/core.test.mjs
```

These checks parse the real inline application JavaScript and test image-header validation, crop geometry, luminance mapping, ASCII sampling, export filename safety and offline policy. Browser-dependent features (canvas rendering and MediaRecorder export) should also be checked interactively with the synthetic sample.
