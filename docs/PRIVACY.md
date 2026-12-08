# Privacy & Responsible Biometric Governance

## Core Principles

1. **Consent-First Discovery:** Guests must review clear privacy notices and explicitly opt in before biometric selfie matching is permitted.
2. **Non-Biometric Alternatives:** Guests who decline facial recognition can still access authorized event media via private non-biometric galleries or manual media requests (Phase 7–8).
3. **Purpose Limitation & Isolation:** Biometric indexes are strictly partitioned per `studioId` and `eventId`. Cross-studio or cross-event identity profiles are prohibited.
4. **No Model Training:** Guest selfies and event photographs are never used to train external or internal ML models.
5. **Consent Withdrawal & Deletion:** Guests can withdraw consent and request biometric/media removal; withdrawal halts further matching and queues deletion of associated `aiIndexes` and `authorizedMediaMatches` (Phase 8 & 11).
6. **Minors & Event Consent:** If lawful consent conditions cannot be verified for an event, biometric discovery is disabled at the event level while retaining studio/host/manual workflows.
7. **Master Admin Privacy:** Master administrators do not have unrestricted routine access to private guest media; any exceptional support access must be explicitly authorized and audit-logged.
