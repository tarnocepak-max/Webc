# Security Summary

During the production audit of MoraJaws, the following security and data-integrity hardening improvements were verified and applied across the backend API and data-access layer:

1. **Query Filter Sanitization (`server/supabaseAdapter.ts`)**:
   - Hardened dynamic `.or(...)` filter expressions used in `getWorkOrdersFromSupabasePaginated`, `getTicketMessagesFromSupabase`, and `getTicketMessagesPaginatedFromSupabase` by introducing `sanitizePostgrestIlikeTerm` and `sanitizePostgrestQuotedValue`.
   - User-supplied search strings, contractor names, user IDs, and ticket/WO identifiers are stripped of filter syntax delimiters/wildcards and safely quoted for exact `.eq.` clauses so crafted inputs cannot alter query predicates.

2. **Strict Server-Side Input & Calendar Date Validation (`server.ts`, `server/supabaseAdapter.ts`, `src/components/textToTable/TextToTableImporter.tsx`, `src/context/AppContext.tsx`)**:
   - Prevented silent invalid-date erasure in `/api/tickets/bulk-import` and Google Sheets pull sync by validating calendar dates and rejecting malformed payloads with HTTP `400` and row-level diagnostics.
   - Added explicit primitive type checks for `woNumber`, `idCustomer`/`customerId`, and `customerName` so nested objects/booleans cannot be coerced into string values like `"[object Object]"`.

3. **Role-Based Access Control & Fail-Closed Production Behavior (`server.ts`, `src/services/supabaseDb.ts`)**:
   - Verified authentication (`401`) and role authorization (`403`) on bulk-import, admin audit, deletion, and template routes, including `installerUserId` scoping alignment inside `checkTicketAccess`.
   - Verified production mode (`NODE_ENV=production`) fails explicitly with HTTP `503` when the authoritative Supabase connection is unavailable rather than falling back to local JSON or mock data.

4. **Strict Account Lookup & Cross-Session Isolation (`server/supabaseAdapter.ts`, `server/customAuthService.ts`, `server.ts`, `src/utils/sessionIsolation.ts`, `src/context/AppContext.tsx`)**:
   - Eliminated fuzzy `alt_email` list fallback (`|| byAltList[0]`) and local substring fallback in account resolution so credentials always match the exact staff record in PostgreSQL `users`.
   - Bound refresh token rotation (`rotateRefreshToken`) and logout revocation (`revokeSingleSession`) to validate and revoke parent `auth_sessions` records, while skipping stale in-memory session fallbacks on `SESSION_NOT_FOUND` in strict production/serverless mode.
   - Protected `/api/auth/logout` against clearing cookies that already belong to a newer active session (`shouldClearAuthCookies`), and introduced client `SessionEpochTracker` + `validateBootstrapIdentityPayload` + cross-tab broadcast synchronization to reject delayed responses from prior sessions and clear user-scoped React/IndexedDB/SWR caches.
   - Scoped offline sync queue items to `item.user.id` (`filterOwnedOfflineQueueItems`) so queued mutations from an earlier user are never dispatched under a subsequent user's credentials.

5. **Fail-Closed UI & Backend Role Page Isolation (`src/utils/routeAccessGuard.tsx`, `src/App.tsx`, `src/components/notification/useNotificationCenter.ts`)**:
   - Enforced `evaluateRouteAccess` across initial mount, `navigateTo`, `handlePopState`, notification navigation, and `AppMainRouteSwitch` (including `dashboard`, `contact_centre`/`live_chat`, `my_profile`, and `default` fail-closed fallback), blocking cross-role URL navigation with `RestrictedAccessView` while preserving dynamic RBAC permissions and backend HTTP `403` enforcement.

## PoC Verification

All security and production-regression checks passed against isolated in-memory test sessions and the compiled Vercel bundle (`api/_server.mjs`) without mutating production Supabase data:

- **Unauthenticated & Unauthorized Access Rejection**:
  - `POST /api/supabase/work-orders/bulk-import` without session token returned `401`.
  - `POST /api/supabase/work-orders/bulk-import` with an active `installer` session returned `403`.
  - `GET /api/audit-logs`, `POST /api/whatsapp/preview`, `DELETE /api/tickets/:id`, `POST /api/tickets/bulk-delete`, and `POST /api/tickets/purge-by-date` without credentials all returned `401` (`scripts/verify_phase9o_rbac_alignment.ts`: 26 passed, 0 failed).
- **Malformed Input & Invalid Date Rejection**:
  - Submitting invalid calendar dates (`2026-02-31`), empty/null rows, or non-primitive `woNumber` / `customerId` objects to `/api/tickets/bulk-import` and `/api/supabase/work-orders/bulk-import` returned HTTP `400` with explicit validation counts and preserved existing database records.
- **Cross-User RBAC Delta Sync Isolation**:
  - `GET /api/sync/delta` under `VERCEL=1` returned all imported tickets to `super_admin`, while scoping `installer` delta payloads strictly to work orders assigned to that installer's account ID and matching contractor.
- **Fail-Closed Production Database Check & Vercel Runtime Verification**:
  - Unsetting Supabase credentials under `NODE_ENV=production` returned HTTP `503` on bulk-import.
  - Invoking `api/index.js` -> `api/_server.mjs` with `VERCEL=1 NODE_ENV=production` handled `/api/index?__vercel_path=health` with HTTP `200` and zero missing-module errors.
- **Staff Login Accuracy, Session Isolation & Role Guard Regression (`tests/authStaffIsolation02.test.ts`)**:
  - Verified exact account lookup (rejecting partial `alt_email` substring identifiers), Installer->Logout->Leader identity switching with zero cross-user WO/cache leak, parent-session-checked refresh revocation returning HTTP `401` `REFRESH_TOKEN_REVOKED`, late logout preserving active user cookies (`mora_access_token`) and session, rejection of stale-epoch and mismatched-user bootstrap payloads, IndexedDB offline queue owner filtering (`filterOwnedOfflineQueueItems`), HTTP `403` enforcement on Superadmin endpoints for `dispatch`/`leader`, and fail-closed `evaluateRouteAccess` checks across all four active roles.

