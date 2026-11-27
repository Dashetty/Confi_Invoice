# Project Rules — Confidence-Routed Invoice Pipeline

## Handoff summary after every phase or completed work chunk

Whenever a phase is completed, or any meaningful implementation work is finished, end the response with a handoff summary using these three sections:

1. **Product/architecture decisions taken**  
   Decisions that affect the system's behavior, API, data model, routing, or phase scope.

2. **Engineering decisions taken**  
   Implementation-level choices: libraries, compatibility shims, test strategy, timeouts/retries, naming, storage paths, performance tradeoffs, etc.

3. **Left out / deferred / unverified**  
   Anything intentionally omitted, postponed to a later phase, not validated in the current environment, or potentially important for the user to review.

This applies even if a section has nothing notable; write `None` rather than omitting the section. Do not bury these notes in the implementation narrative—make them a clearly visible final section.
