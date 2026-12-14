# LoomLedger Textile ERP — Security Specification (Phase 0)

## 1. Data Invariants

1. **Workspace Ownership & Master Gate**: Every subcollection document under `/workspaces/{workspaceId}` belongs to an existing workspace. Access is permitted ONLY to verified authenticated users (`request.auth.token.email_verified == true`) who are either the workspace `ownerId`, an active staff member in `/workspaces/{workspaceId}/staff/{uid}`, or a verified system admin.
2. **Identity Integrity**: No user may spoof `ownerId`, `createdBy`, or assign themselves `admin` privileges in `/users/{userId}` or `/admins/{uid}`.
3. **Immutable Audit & Ownership Fields**: `id`, `workspaceId`, `ownerId`, and `createdAt` are immutable after document creation.
4. **Temporal Integrity**: `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
5. **Terminal Voucher Locking**: Once a voucher reaches `cancelled` status, non-admin operators cannot modify or un-cancel it.
6. **PII Isolation**: User profile documents (`/users/{userId}`) containing `email` and workspace pointers can only be read or listed by the owner (`request.auth.uid == userId`) or a verified admin.
7. **Strict Key & Size Boundaries**: Every write validates exact required/allowed keys (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update) and enforces `.size()` bounds on all strings, IDs (`^[a-zA-Z0-9_\-]+$`), and nested detail maps.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with `PERMISSION_DENIED`)

1. **Unauthenticated Read/Write**: Read `/workspaces/ws-1/vouchers` with `request.auth == null`.
2. **Unverified Email Spoof**: Write `/workspaces/ws-1` with `email: "82000manoj@gmail.com"` and `email_verified: false`.
3. **Privilege Escalation on User Profile**: Update `/users/u1` with `{ "role": "admin" }`.
4. **Admin Collection Write**: Create `/admins/attacker` from client SDK.
5. **OwnerId Spoofing on Create**: Create `/workspaces/ws-1/masters/m1` with `ownerId: "victim-uid"` while signed in as `"attacker-uid"`.
6. **Shadow Field Injection**: Create `/workspaces/ws-1/vouchers/v1` with an extra undocumented field `isApprovedBypass: true`.
7. **ID Poisoning**: Create `/workspaces/ws-1/takas/invalid$id..slash` or a 500-character document ID.
8. **Timestamp Forgery**: Create `/workspaces/ws-1/beams/b1` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
9. **Cross-Tenant List Scraping**: Query `list` on `/workspaces/ws-other/vouchers` as a user who is not the owner or staff of `ws-other`.
10. **PII Leakage**: `get` `/users/victim-uid` as another authenticated user.
11. **Terminal State Tampering**: Non-admin user attempts to update a `cancelled` voucher back to `posted`.
12. **Immutable Field Mutation**: Update `createdAt` or `workspaceId` on an existing `BeamRecord` or `TakaRecord`.
