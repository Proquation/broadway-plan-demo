# PDF.js vendoring provenance

- Version: 5.7.284
- Upstream: Mozilla PDF.js
- Release: https://github.com/mozilla/pdf.js/releases/tag/v5.7.284
- Distribution archive: https://github.com/mozilla/pdf.js/releases/download/v5.7.284/pdfjs-5.7.284-dist.zip
- Archive SHA-256: `6d1b81252d76358df5831567d7d551f40ebae0cd8e0a554694bc4df0d3db8715`
- Retrieved: 2026-07-16

The upstream prebuilt `build/` and `web/` directories are vendored for a
self-hosted viewer. Only the `en-US` localization is retained, and optional build/viewer
source maps are omitted, because Decoding Urban Form ships English-only files. The
upstream Apache 2.0 `LICENSE` is included.

`web/viewer.mjs` handles `search` and `page` URL-hash parameters and accepts a
PDF whose resolved origin matches the viewer origin. Decoding Urban Form serves the locked
schedule from the same origin at `/sources/r1-1.pdf`, so no upstream origin
allowlist modification is required.
