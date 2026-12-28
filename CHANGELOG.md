# Changelog

## 1.0.1 - 2026-12-29

### Fixed
- Guard async image decoding against out-of-order import races and stale errors.
- Stop the global `Space` shortcut from overriding focused buttons and restore focus on native fullscreen exit.
- Recover cleanly from `MediaRecorder` errors, empty video captures, and PNG export failures.
- Pause the animation loop when the browser tab is hidden and resume it when visible.

### Tests
- Add regression tests in [tests/core.test.mjs](./tests/core.test.mjs) for import races, keyboard focus, tab visibility, and export recovery.

## 1.0.0 - 2026-12-26

### Added
- Initial offline single-file ASCII Photo Studio release with local image decoding, framing presets, phosphor glow, and text/PNG/WebM exports.
