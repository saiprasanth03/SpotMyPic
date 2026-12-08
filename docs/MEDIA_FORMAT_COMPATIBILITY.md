# Phase 5 — Media Format Compatibility Matrix

Served dynamically at `GET /api/v1/media/formats` (`MEDIA_FORMAT_COMPATIBILITY_MATRIX`).

| Key | Category | Extensions | MIME Types | Phase 5 Support | Notes |
|---|---|---|---|---|---|
| `jpeg` | Photo | `.jpg`, `.jpeg` | `image/jpeg` | Supported | Full Sharp decode, EXIF rotation, 480px thumb & 2048px preview |
| `png` | Photo | `.png` | `image/png` | Supported | Full Sharp decode and JPEG derivatives |
| `webp` | Photo | `.webp` | `image/webp` | Supported | Full Sharp decode and JPEG derivatives |
| `tiff` | Photo | `.tif`, `.tiff` | `image/tiff` | Supported | Decoded via Sharp/libvips when compression codec supported |
| `heic` | Photo | `.heic`, `.heif` | `image/heic`, `image/heif` | Binary Dependent | Requires host libvips HEVC support; fails clearly otherwise |
| `camera_raw` | Photo (RAW) | `.cr2`, `.cr3`, `.nef`, `.arw`, `.dng`, `.raf` | `image/x-*` | Source Copy Preserved (Phase 6) | Original RAW copied & preserved intact without modification; proprietary pixel decoding deferred |
| `mp4` | Video | `.mp4`, `.m4v` | `video/mp4` | Supported | ISO BMFF box parser + bundled `ffmpeg-static` (`GPL-3.0-or-later`) / `ffprobe-static` (`MIT`) frame extraction |
| `mov` | Video | `.mov` | `video/quicktime` | Supported | QuickTime atom validation; inline playback requires H.264/AAC |
| `webm` | Video | `.webm` | `video/webm` | Supported | EBML/WebM signature validation; browser-playable VP8/VP9/AV1 |
| `pro_containers` | Video | `.mxf`, `.mts`, `.avi` | `application/mxf`, `video/mp2t`, `video/x-msvideo` | Binary Dependent | Source copy preserved when verified; Phase 10 proxy transcode required for browser streaming |

## Disallowed / Rejected File Payloads
Executables (`MZ`, `ELF`), ZIP/APK/DOCX archives, PDFs, `<svg>`, `<!doctype>`, `<html>`, `<script>`, and shell scripts (`#!`) are strictly rejected during content inspection regardless of file extension.
