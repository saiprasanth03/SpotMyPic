# Desktop Multi-Folder Monitoring & File Readiness

## Explicit Scoped Folder Selection
LuminaSync Auto Sync monitors **only** folders explicitly added by the user via native directory picker dialogs (`dialog.showOpenDialog`) and validated by `WorkspaceManager.validateSourceFolderCandidate`:
- Blocks filesystem roots (`C:\`, `D:\`, `/`), OS home directories, and system directories (`C:\Windows`, `/System`, `/Library`, `/etc`, etc.).
- Blocks any overlap with the application workspace (`AppData/LuminaSync`) including canonical `realpath` symlinks and Windows junctions.
- Removing a folder (`removeMonitoredFolder`) stops monitoring configuration **only** — source directories and files are never modified or deleted.

## Workflow Support & Existing-File Policy
Each monitored folder tracks independent settings:
- Target Event & optional Sub-Event (only authorized events/sub-events from `GET /api/v1/devices/me/events`)
- Workflow Type: `desktop_folder_watch` (Lightroom Tethered / Auto Import destination / Capture One / Canon EOS Utility / Sony Imaging Edge / Nikon / Premiere), `desktop_usb_tether`, `desktop_sd_import`, `desktop_manual`
- Media Types: Photos and/or Videos filtered strictly by user role permissions (`media.upload.photo`, `media.upload.video`)
- **Existing Files Policy (`new_only` default):** Before enabling `import_existing_and_new`, `scanExistingFolderSummary` counts eligible files, total size, and available studio quota, requiring confirmation for imports `>= 10` files.
- **Event Switching Isolation:** Changing the active event selection applies strictly to newly configured folder rules or new scans; queued jobs keep their originally assigned `studioId`, `eventId`, and `subEventId`.

## Deterministic File Readiness Algorithm (`FileReadinessChecker`)
Because camera utilities, tethered shoots, and Adobe software write files incrementally:
1. Filters out temporary/catalog/sidecar extensions (`.tmp`, `.part`, `.crdownload`, `.lock`, `.lrcat`, `.lrdata`, `.prproj`, `.pek`, `.cfa`, `.xmp`, dotfiles, `~$` prefixes).
2. Records `(lastSize, lastMtimeMs)` across stability polls until unchanged for `readinessStableMs` (`1200ms` default) and file size `> 0`.
3. Performs an explicit non-destructive `O_RDONLY` open and 64-byte header read (`SourceReader.verifyReadableOnlyHeader`) to confirm writers released exclusive locks (especially on Windows).
4. Enforces `readinessMaxWaitMs` (`60000ms` default) so stalled files time out cleanly without blocking other arrivals.
5. `SourceReader.copyToStaging` re-checks `size` and `mtimeMs` after streaming; if the external writer modified the file mid-copy (`SourceChangedDuringCopyError`), the incomplete staging copy is discarded and readiness waits cleanly.
