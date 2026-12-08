# Critical Original File Protection Specification

**Priority:** Highest Browser, Desktop & Cleanup Requirement (Enforced in Phase 5 Manual Uploads & Deletion and Phase 6 `@spotmypic/desktop` `SourceReader` + `WorkspaceManager`)

---

## 1. Non-Negotiable Guarantee

Photographer-owned original photographs and videos must **never** be modified, renamed, moved, compressed in place, watermarked in place, or deleted by any component of this platform.

## 2. Allowed vs. Prohibited Operations on Source Paths

- **Allowed:** `read`, `stat` (metadata/size stability check), `sha256` checksum, `copy` to app-owned staging.
- **Prohibited:** `unlink`, `rm`, `rmdir`, `rename`, `write`, `truncate`, `chmod`, modifying EXIF/XMP/Lightroom catalogs/Premiere projects, syncing cloud deletions back to local disks.

## 3. Workspace Separation

```text
Photographer-Owned (READ-ONLY):     D:/Events/Wedding/Originals/...
Application-Owned Workspace:        %AppData%/EventMediaPlatform/{cache,staging,thumbnails,previews,video-proxies,upload-queue,logs,database}
```

## 4. Safe Cache Cleanup Rules

Before any file inside the application cache is deleted:
1. Resolve canonical real paths (`fs.realpath`).
2. Verify target resides strictly inside the canonical `AppData/.../cache` directory.
3. Reject directory traversal (`..`), symbolic links, NTFS junctions, source directories, and filesystem roots.
4. Confirm the file record exists in the app's local SQLite tracking table and has completed verified upload or expired per cache policy.
5. Verify via automated checksum tests that original source files remain 100% intact across failures, crashes, cloud expiry, studio suspension, and app uninstall/updates.
