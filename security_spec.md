# Security Specification & Payload-First TDD (`Koma`)

## 1. Data Invariants
1. **Identity & Privilege Isolation**: No user may assign `role: 'admin'` or write to `/admins/{userId}` unless already a verified administrator or the bootstrapped administrator (`aliconteudo3@gmail.com` with `email_verified == true`).
2. **PII Isolation**: User email addresses, virtual coin balances, and subscription tiers live exclusively under `/users/{userId}/private/{docId}` and are readable/writable only by `userId` or a verified admin.
3. **Immutable Ownership & Timestamps**: `uid`, `authorId`, `workId`, `chapterId`, `reporterId`, and `createdAt` cannot be modified after creation. All `createdAt`/`updatedAt` fields must equal `request.time`.
4. **Master Gate Relational Integrity**: Subcollections (`/chapters`, `/comments`, `/likes`, `/ratings`) verify parent document existence/ownership via `get()`/`exists()` and enforce path-variable ID hygiene (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
5. **Atomic Interaction Counts**: Comment likes (`likesCount`) can only increment/decrement by 1 in an atomic batch alongside creating/deleting `/likes/{request.auth.uid}` (`existsAfter` / `!existsAfter`).
6. **Secure List Queries**: Every `allow list` rule evaluates `resource.data` directly (e.g. `moderationStatus == 'approved'`, `hidden == false`, `authorId == request.auth.uid`, `reporterId == request.auth.uid`) so unauthenticated or non-admin clients cannot scrape restricted records.

## 2. "Dirty Dozen" Adversarial Payloads
1. **Self-Admin Escalation**: `POST /users/{uid}` with `{ role: 'admin', ... }` from a non-admin account -> `PERMISSION_DENIED`.
2. **Shadow Field Injection**: `PATCH /works/{workId}` adding `{ isVerifiedOfficial: true }` -> `PERMISSION_DENIED` (`hasOnly` rejects ghost key).
3. **Email Spoof Without Verification**: Request with `token.email == 'aliconteudo3@gmail.com'` and `token.email_verified == false` -> `PERMISSION_DENIED`.
4. **PII Cross-User Read**: `GET /users/{otherUid}/private/info` as another signed-in user -> `PERMISSION_DENIED`.
5. **ID Poisoning**: `PUT /works/invalid..id..with..1500chars` -> `PERMISSION_DENIED` (`isValidId`).
6. **Author Spoofing**: `POST /works/{workId}` with `authorId: 'victimUid'` while signed in as `'attackerUid'` -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: `POST /works/{workId}` with `createdAt` set to past/future client timestamp -> `PERMISSION_DENIED` (`request.time` check).
8. **Orphan Chapter Creation**: `POST /works/nonexistent/chapters/ch1` -> `PERMISSION_DENIED` (`exists` parent check).
9. **Terminal Report Tampering**: Non-admin attempting `PATCH /reports/{reportId}` to set `status: 'resolved'` -> `PERMISSION_DENIED`.
10. **Fake Like Inflation**: `PATCH .../comments/{commentId}` incrementing `likesCount` by `+100` or without creating `likes/{uid}` -> `PERMISSION_DENIED`.
11. **Unbounded Array / Payload Bomb**: `POST /works/{workId}` with `genres` having 20 entries or `synopsis` > 2000 chars -> `PERMISSION_DENIED`.
12. **Blanket List Scraping**: `LIST /reports` or `LIST /users` without admin privileges -> `PERMISSION_DENIED`.
