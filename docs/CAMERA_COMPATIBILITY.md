# Camera Compatibility & Ingestion Architecture

**Status:** Implemented for Folder-Watched Desktop Ingestion (Phase 6); FTP & Advanced Ingestion Planned in Phase 12

## Supported Ingestion Strategy

- **Folder-Watched Ingestion (`@spotmypic/desktop`):** Verified with any camera or tethering software that writes completed files to a watched folder (USB tethering utilities, wireless camera transfer tools, Lightroom/Capture One export/watched folders, SD card readers).
- **Do Not Assume Proprietary SDKs:** Direct USB camera SDK integrations (Canon, Sony, Nikon) remain out of scope until specific camera models, OS targets, and SDK licenses are verified.
- **Format Handling (Phases 5–6 Operational; Proxy Transcoding Phase 10):**
  - Photos: JPEG, JPG, PNG, WebP, TIFF (`sharp` preview/thumb generation) and RAW files (`.cr2`, `.cr3`, `.nef`, `.arw`, `.dng`, `.raf`) preserved intact as `source_copy` uploads (`RAW_PRESERVED`) without mutating source files.
  - Videos: MP4, MOV, WebM (`ffprobe-static` / `ffmpeg-static` metadata & poster frame extraction + ISO BMFF/WebM fallback); H.264/AAC browser playback verified; full H.265/MXF/MTS/AVI proxy transcoding slated for Phase 10.
- **FTP (Phase 12):** Optional local FTPS/isolated-LAN FTP receiver; never exposed unauthenticated to the public internet.
