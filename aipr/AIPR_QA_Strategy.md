# AIPR (AI Product Recognition: Image Intake): QA Strategy and Discussion Pack

**Prepared:** 14 Dec 2026 · **QA owner:** Senior QA (draft for discussion)
**Sources:** PRD *AI Product Recognition: Image Intake* v2.9 (draft, 4 Nov 2026) · Jira epic [LW-1543](https://ezcorp.atlassian.net/browse/LW-1543) and its linked tickets · POS tickets PP-16508, PP-16573 and MS-15560, which the epic's tickets reference
**Status:** Working draft. Everything marked ❓ needs an answer from Product, Dev or BA before testing starts.

---

## 1. My read of the PRD (one page)

**What AIPR does:** On a store mobile device (TC22 handheld or a store tablet), a Team Member (TM) uses a **web app** (not a native app) to take guided photos of a GM or FA item. The **Recognition Service** (backend name **EZlens**, also called Product Identifier) runs vision + OCR + LLM (Gemini Flash for the pilot) and **must match the item through MDM PAD** within a configurable confidence threshold. The TM reviews, edits and confirms the result in the app. The confirmed item goes into a **store-level AI Item Queue**, which any POS3 terminal can claim. POS opens a **redesigned Item Detail** screen with the values pre-filled; then grade, Appraise and complete the transaction.

**Rules that drive most of the testing:**

| # | Rule | Ref |
|---|---|---|
| 1 | No PAD match within the threshold → **no AI-only result**. The TM is sent to POS, and as an exception can send the photos as a *manual-entry* queue item ("Category not chosen yet"). | R6, R47, D25, D29 |
| 2 | Nothing reaches POS until the TM confirms it in the app. | R26 |
| 3 | Image sets: set 1 = front, back, data plate (all 3 required); set 2 = 4 photos; set 3 = 3 photos. Photos can be skipped in sets 2 and 3 only. Set sizes are configurable. | R2–R5, D10, D18 |
| 4 | Follow-up photos are targeted ("model number close-up"). For devices with a screen, the app may only ask for the **About / Settings** screen, for PII reasons. | R13, R49, D31 |
| 5 | Timeouts: "Still working" at 12 s, hand-off at **40 s**, one retry on a service error, a separate offline message. Session idle timeout is 15 min. | R17, R43, D26 |
| 6 | Recognized categories are configurable. FA is **US only**; LATAM (MX, GT, HN, SV) never gets FA results. Jewelry is out of scope. | R46, D24, D27 |
| 7 | Queue: store-scoped, claim lock, any terminal. An abandoned transaction sends the item back to the queue. A completed transaction removes it. Purge follows the store's setting (no default). **TMs cannot delete items from the queue.** | R27–R29, R45, R48 |
| 8 | Category can be changed in the app and at POS. Shared attributes carry over, new ones need a value, and every change is a reporting event. | R31, D28 |
| 9 | Images are always kept (stored once, in the Item Image table). TMs can soft-delete any number of images in POS, with one credential entry and no "Select All". Deleted images never go downstream. | R35, R36, R42, D14, D30 |
| 10 | Provenance (PAD / AI / TM, app / POS) is recorded per field in the backend and never shown in the app. | R20, R33 |
| 11 | No price is ever shown in the app. AI grade runs in the background only at launch (global toggle). | R8, R34, D4 |
| 12 | Reporting: 54 data captures (DC-01 to DC-59) through one event stream to EDW, from **day one** of the pilot. | §11, R39–R41 |

**PRD health check:**
- Still **v2.9 draft**. All 13 approvals are **Pending**. The target date (30 Sep 2026) has passed. ❓ Which version are we testing against, and is it frozen?
- **OQ18 is still open** (accidental PII in device-screen photos, the reminder wording, training use). This blocks R49 and E17 sign-off and some compliance scenarios.
- MX and GPMX Compliance and Legal approvers are "To be determined", which is a risk for a LATAM pilot.

---

## 2. Jira context: what is actually being built

### 2.1 Ticket map

Epic **LW-1543 "AI product Recognition"** (LoanWalk project, status New, no assignee, parent CR **CRM-416**). The POS side lives under a separate epic, **PP-16400 (R8.0)**.

| Ticket | Layer | What it covers | Status | Owner |
|---|---|---|---|---|
| [LW-1544](https://ezcorp.atlassian.net/browse/LW-1544) | EZlens API | `POST /identify-product`: recognize an image set and return the category, attributes, confidence and follow-up requests | Dev Backlog | Mahak Saini |
| [LW-1551](https://ezcorp.atlassian.net/browse/LW-1551) | Web App | Guided capture, review, confirm (high level) | Dev Backlog | Mahak Saini |
| [LW-1535](https://ezcorp.atlassian.net/browse/LW-1535) | EZlens API | `GET /stores/{id}/item-reviews`: queue list, status filter, `sinceMinutes`, paging | Dev Backlog | Mahak Saini |
| [LW-1560](https://ezcorp.atlassian.net/browse/LW-1560) | EZlens API | `GET /stores/{id}/item-reviews/{id}`: item detail with attributes and images | Dev Backlog | Mahak Saini |
| [LW-1561](https://ezcorp.atlassian.net/browse/LW-1561) | EZlens API | `POST …/events`: CLAIM, GRADE, CANCEL, ABORT, APPRAISE, COMPLETE and REMOVE state machine | Dev Backlog | Mahak Saini |
| [LW-1573](https://ezcorp.atlassian.net/browse/LW-1573) | EZlens API | Full-item attribute save from POS/WebApp, with tags (Missing, Edited, Added, Carried over, Deleted) | **Draft** | – |
| [LW-1582](https://ezcorp.atlassian.net/browse/LW-1582) | EZlens API | `PATCH`: partial edits from the WebApp | **Closed** ❓ | – |
| [DBA-187](https://ezcorp.atlassian.net/browse/DBA-187) | DB | `ezlens` database on the SEP pool (schema `lens`); QA, UAT and PRD to be built | New | Anthony Nilsson |
| [DV-69](https://ezcorp.atlassian.net/browse/DV-69) | CI/CD | `ezlens-backend-apps-az` repo (NestJS + Prisma, SQL Server) | Done | Yaswanth Palivela |
| [DV-93](https://ezcorp.atlassian.net/browse/DV-93) | Infra | Container apps for dev and QA (UAT and PRD in a follow-up) | In Progress | Yaswanth Palivela |
| PP-16508 | POS3 | AI Queue card on Make a Transaction, plus the queue panel | **Ready for QA** | Alan Vidaurre (dev) |
| PP-16573 | POS3 | Open a no-category (manual-entry) queue item → Browse categories → Product Details | Dev Backlog | – |
| MS-15560 | Media | `productidentifier` image upload to blob storage (`product-identifier` container) | Closed (QA passed) | Mahak Saini |

Other POS tickets that are referenced but not yet reviewed: **PP-16747** (POS backend proxy to EZlens; **dev only, not in QA yet**), PP-16513 (refresh, empty and unavailable states, TM filter), PP-16588 (infinite scroll), PP-16571 (clicking a card / item already claimed), PP-16722 (Product Details), PP-16542/PP-16543 (editing on the screen).

### 2.2 Delivery shape and environment readiness

- **Backend:** EZlens on Azure Container Apps (`ca-digitalapps-uw3-<env>-ezlens-be`) and SQL `ezlens` on `sq-sep-uw3-*`. **The dev DB exists. No QA DB yet** (DBA needs a week's notice). UAT and PRD are a follow-up ticket.
- **Images:** blob storage via the Media service (MS-15560), not SQL.
- **POS gate:** a **store rule**, `EnableAIProductRecognition`, not a feature flag. The queue window comes from store rule `AIItemsValidityTime` (hours, default 24). EZsystem exposure of both rules is *in progress*.
- **Testing today:** PP-16508 was verified by dev only on local POS3 against QA-D store **01137**. End-to-end QA is blocked until **PP-16747 and the EZlens QA environment** exist.

### 2.3 PRD coverage gaps (no ticket found under the epic)

| PRD area | Ref | Ticket? |
|---|---|---|
| App login from the POS clocked-in list, plus PIN | R37, R38 | ❌ None |
| 15-min idle timeout | R43 | ❌ |
| MDM PAD integration (match, threshold, standardized values) | R19, R47 | ❌ Not visible as its own story; LW-1544 only has `categorySearchMode: "pad"` |
| Category configuration (GM-only, FA US-only) | R46, D27 | ❌ |
| Config values (threshold, set sizes, purge, AI-grade toggle) | R3, R34, R45, R47 | ❌ |
| Manual-entry hand-off from the app (send photos to queue) | R6, D29 | Partly: LW-1551 mentions it; no API defined for it |
| Background image upload as photos are taken | R9 | ❌ LW-1544 sends base64 in one call instead |
| Queue purge job | R45 | ❌ |
| Image delete in POS (soft delete, credential, no Select All) | R42 | ❌ (PP-16573 says "delete not applicable") |
| Redesigned Item Detail for **all** GM and FA items | R30 | Referenced (PP-16722), not linked |
| Provenance and audit trail | R20, R33 | Partly (history rows in LW-1561, LW-1573) |
| Reporting event stream, DC-01 to DC-59, EDW | §11, R39–R41 | ❌ |
| Unresolved-value gap report for MDM | R41 | ❌ |
| AI condition grade in the background | R34 | ❌ (LW-1544 returns "Condition" as an attribute) |
| Image reuse downstream (police reporting, EZ-Walk, eCommerce) | R36 | ❌ |
| Spanish OCR and keyword translation | R16 | ❌ (no `locale` in the LW-1544 request) |
| Luxury Handbag app cutover | D13 | ❌ |

---

## 3. Conflicts between the PRD and the tickets (fix before test design)

These are the highest-value items to raise. Each one will produce a "bug vs. requirement" argument during testing if it isn't settled first.

| # | Topic | PRD says | Ticket says | Impact |
|---|---|---|---|---|
| C1 | **No-match behaviour** | R47: no PAD match → **no AI-only result**, nothing pre-filled, hand-off to POS. | LW-1544: "When the exact item is not in the catalog but the service is confident… **still return the identified details and the correct category**." AC3: "no-match… still returns a category". | 🔴 Core contradiction. It decides whether E12 (2024 MacBook Pro) pre-fills or hands off. |
| C2 | When a no-match can happen | A no-match can happen after any set, and a non-enabled category returns immediately (R46). | AC3: "A no-match result is **only** returned on the 3rd image set." | 🔴 Forces 3 sets even for a firearm in GM-only mode or an obvious no-match. |
| C3 | Response contract | §13: `padMatch {matched, confidence}`, `categoryEnabled`, `unresolved[]`, `followUpRequests[{attribute, prompt}]`, `aiConditionGrade`, `responseId`, confidence 0–1. | LW-1544: `result` enum (RECOGNIZED / NEEDS_MORE_IMAGES), `requestedImages[]`, confidence 0–100, **Condition returned as an attribute**, no `padMatch`, no `categoryEnabled`, no `responseId`. | 🟠 Need one agreed contract. Test assertions depend on it. ❓ Is §13 superseded? |
| C4 | Follow-up prompt for screens | R49, D31: only the **About / Settings** screen, never "screen on". | LW-1544 sample: `requestedImages: ["model-number", "powered-on-screen"]`. | 🟠 Compliance (PII). The ticket uses the wording v2.7 removed. |
| C5 | Client chooses the model | §8, D7: the model can be swapped without changing the app contract. | LW-1544 request carries `model: "gemini-3-flash-preview"`, `thinkingLevel`, `categorySearchMode`. PRD names Gemini **Flash 3 Lite**. | 🟡 Should the client send these? Which model is the pilot model? |
| C6 | Cancel / Release event | – | PP-16573 AC7: Cancel sends a **RELEASE** event → "Release" status. LW-1561 has no RELEASE: "an unknown type (**including RELEASE**)… returns 400". | 🔴 The POS story will fail against the API as written. |
| C7 | Manual delete from the queue | R45.4: TMs **cannot** delete items from the AI Queue. | LW-1561: `REMOVE` event with `employeeEzId` and `removalReason` (e.g. CUSTOMER_DECLINED). | 🟠 Who calls REMOVE, and from which UI? |
| C8 | Purge / window | R45: per-store setting, **no default**. Changelog v1.5 said "initially 2 days". | PP-16508: window default **24 h** (`AIItemsValidityTime`). LW-1535: `sinceMinutes` default **60**. DBA-187: "hot for about 30 minutes". | 🟠 Is the 24 h window a display filter or a purge? Do items older than the window still exist and still count? |
| C9 | Category change semantics | R31: shared attributes carry over, new ones need a value. | **LW-1573**: attributes only in category A are kept as **Deleted** (read-only). **LW-1582**: attributes only in A are **removed**. Two endpoints with different rules, one Draft and one Closed. | 🟠 Which is the source of truth for app and POS? |
| C10 | Status list | – | LW-1535 allowed: DRAFT, CLAIMED, APPRAISED, COMPLETED, REMOVED, all. Its AC4 also lists **GRADED** and mentions INVALID/ERROR. | 🟡 Enum mismatch, so it can't be tested deterministically. |
| C11 | Field names (LW-1535) | – | Requirement 3 lists `thumbnailUrl`, `make`, `model`. The sample uses `image` and the `attributes[]` array. POS reads Manufacturer by attributeId `10` and Model by `684012`. | 🟡 Contract drift. Also: are hard-coded attribute IDs stable across environments and countries? |
| C12 | Per-attribute confidence | R12: each value has a confidence. | LW-1560 requirement 1 needs per-attribute confidence, but the sample has none. `"AiValue":"null"` is a **string**. | 🟡 |
| C13 | Category scope | PRD: GM + FA (FA US only). | PP-16508 comment: "**GM only**", and the backend is assumed to send only GM. FA and Jewelry behaviour is pending BA. | 🟠 Is FA in the pilot? Who filters, EZlens or POS? |
| C14 | Image upload | R9: photos upload in the background as they are taken, then one call per set. | LW-1544: base64 images inline in the identify call. MS-15560: separate media upload. | 🟡 It affects timeout and LATAM performance testing, and what "images retained on failure" means. |
| C15 | Notes length | R25: notes print on the pawn ticket. | LW-1573 and LW-1582: notes max **150** chars, aiDescription max **500**. | 🟡 Does 150 match the existing POS / pawn-ticket limit? |
| C16 | Identity on API calls | R37: store and TM recorded on every capture. | LW-1544 sample: `"employeeId": null`. LW-1561 CLAIM has no employeeEzId. | 🟠 DC-02 (TM on every action) cannot be met. |
| C17 | Item Detail photos | R42: TM can delete images on Item Detail. | PP-16573: "delete and zoom option is not applicable". | 🟡 Is this only for manual-entry items, or deferred? |

---

## 4. Test strategy

### 4.1 Objectives
1. Prove the end-to-end flow works: app capture → EZlens + PAD → confirm → queue → POS claim → Item Detail → Appraise → transaction outcome.
2. Prove the **safety rules** hold: no unconfirmed data in POS, no AI-only results, no FA in LATAM, no PII prompts, no cross-store data, no price in the app.
3. Measure **recognition quality** against a labelled dataset, so the confidence threshold can be tuned with evidence (R47, D22).
4. Prove **reporting and provenance** data is complete from day one (R39, DC-54).
5. Make sure existing intake isn't broken (manual POS intake, Jewelry, firearm blocks, POS2 parity).

### 4.2 In scope and out of scope
- **In scope:** AIPR web app (TC22 and tablet browsers), the EZlens APIs (LW-1535, 1544, 1560, 1561, 1573, 1582), the PAD integration as AIPR uses it, the POS3 AI Queue and Item Detail, image storage and lifecycle, configuration, events and reporting captures, EN and ES-MX/GT.
- **Out of scope:** Quick Intake (text), PAD internals, Jewelry intake (regression only), pricing algorithm accuracy (only that the right values reach Decisions), the Chrome extension, the Instant Quote tool.

### 4.3 Test levels and who owns them

| Level | What | Owner | Tooling (proposed) |
|---|---|---|---|
| Unit / component | State machine, tag validation, splitting the list into recent/older | Dev | Vitest/Jest (POS already has 103 unit tests and Storybook play tests for PP-16508) |
| **API / contract** | Every EZlens endpoint: positive, negative, state transitions, store scoping | **QA** | Postman collection + Newman in CI; Pact between POS and the PP-16747 proxy |
| **AI evaluation** | Accuracy, consistency, confidence calibration, latency, cost per call | **QA + Data/AI** | Golden image set run in batch against `/identify-product`, scored automatically |
| UI functional | App capture, review and hand-offs; POS queue and Item Detail | QA | Manual on real devices, plus Playwright for POS3 and the web app (mobile emulation for layout only) |
| Integration / E2E | App → EZlens → PAD → queue → POS → Decisions → transaction | QA | Manual pilot-style runs, then automated API chains |
| Non-functional | Latency (12 s / 40 s), LATAM network, concurrency on claim, load per store, security | QA + Perf/Sec | k6 or JMeter for the APIs, network throttling on devices, OWASP checks |
| Data / reporting | DC captures in the event stream and EDW | QA + BI | SQL checks against the `lens` schema and EDW |
| UAT / pilot | Store TMs on real items | Ops + QA | Pilot checklist and defect triage |

### 4.4 Approach for the AI part (this is different from normal QA)
- AI output is **non-deterministic**, so assertions are on **rules**, not exact text. Examples: the category is in the taxonomy, attributes are only valid for the leaf, no value is snapped to a picklist, unknown values are unresolved instead of guessed.
- Build a **golden dataset**: roughly 200–300 real items (pilot categories first: laptops, smartphones, power tools, watches, handbags). Each item has known-correct leaf, manufacturer, model, serial and key attributes, plus the photo sets.
- **Metrics per run:** leaf-category accuracy; manufacturer and model exact-match rate; **confident-wrong rate** (high confidence but wrong, the most important number per §10: "a confident wrong value is worse than an empty field"); unresolved rate; follow-up rate; hand-off rate; consistency (same item scanned 5 times → same leaf, E7, D22); p50/p95 latency; tokens and cost (DC-18).
- Re-run the golden set on **every model, prompt or threshold change** (D7 expects this to happen often), and compare against a baseline.
- Threshold tuning: plot accuracy against threshold so Product can choose the PAD threshold with data.

### 4.5 Environments, devices and data dependencies

| Need | Status | Ask |
|---|---|---|
| EZlens QA (container app + DB) | ❌ QA DB not created (DV-93) | DBA request, one week's notice |
| PP-16747 POS proxy in QA | ❌ dev only | Deploy date |
| EZsystem store rules in QA | 🟡 in progress | Which QA stores are enabled? |
| MDM PAD in QA, with a known catalog snapshot | ❓ unknown | PAD QA endpoint, and a way to make PAD return no-match or low confidence on demand |
| AI model access in QA (Gemini) | ❓ | Quota, cost budget, and a mock/stub mode for deterministic UI tests |
| Devices | ❓ | At least 2 TC22 units plus 1 LATAM Wireless tablet, with the browser versions used in stores |
| POS3 terminals | – | At least 2 terminals on the same QA store, for claim-lock tests |
| Network shaping | – | Proxy or device profile that simulates LATAM latency (30 s+), packet loss and offline |

### 4.6 Entry and exit criteria
- **Entry:** PRD version frozen; C1–C17 answered; API contract signed off; QA environments up with PAD; golden dataset v1 ready; test stores and TMs configured.
- **Exit (pilot go):** 0 open Critical/High defects; every PRD R-number and E-case traced to passed tests; AI metrics meet agreed targets (❓ targets not defined in the PRD; see OQ-QA-01); confident-wrong rate under the agreed cap; DC-54 session-log completeness at 100% on the test runs; Compliance sign-off on R49 and OQ18.

### 4.7 Top risks

| Risk | Why | Mitigation |
|---|---|---|
| PAD readiness (hard launch dependency, D20) | No PAD ticket is visible in this epic | Get the PAD QA plan and a stub; test AIPR against the PAD contract early |
| Requirement drift between PRD, tickets and prototypes | 17 conflicts found (§3) | Single source of truth; refine together with BA |
| No AI accuracy targets | The PRD has no acceptance % | Agree targets before pilot (OQ-QA-01) |
| LATAM latency | 30 s+ observed vs. the 40 s limit | Dedicated LATAM perf runs, on a real network where possible |
| PII in photos | Screens, faces (DC-15, BIPA/CUBI) | Compliance test cases; OQ18 resolution |
| Reporting missed on day one | R39 says it can't wait | Event checks in every E2E test from sprint 1 |
| Test environment late | QA DB and proxy not ready | Start with API tests on dev; schedule QA environment dates now |

---

## 5. Test scenarios (first cut, traceable)

Priority: **P1** = must pass for pilot · **P2** = important · **P3** = nice to have. "Ref" points to the PRD (R/E/D/DC) or a ticket.

### A. Sign-in and session (app)
| ID | Scenario | Ref | P |
|---|---|---|---|
| A-01 | The TM picks their name from the POS clocked-in list, enters a valid PIN, and the store and TM appear on screen | R37, R38 | P1 |
| A-02 | Invalid PIN; TM not clocked in; clocked-in API unavailable | R38 | P1 |
| A-03 | 15 min idle → session ends → re-login. An in-progress capture: ❓ is it kept or lost? | R43, D19 | P1 |
| A-04 | The 40 s recognition timeout and the 15 min idle timeout don't interfere with each other | R43, D26 | P2 |
| A-05 | Store not enabled for AIPR → ❓ what the app shows | R44 | P1 |
| A-06 | DC-10 session start and DC-05 language captured | DC-05, DC-10 | P2 |

### B. Guided capture
| ID | Scenario | Ref | P |
|---|---|---|---|
| B-01 | Full-screen camera; guidance text readable on light and dark items | R1 | P2 |
| B-02 | Set 1 can't be submitted with fewer than 3 photos (front, back, data plate); there is no skip | R2, R4, D18 | P1 |
| B-03 | Set 2 asks for up to 4 targeted photos; individual photos can be skipped; the set can be submitted with the rest | R3, R5, R13 | P1 |
| B-04 | Set 3 (3 photos), and after set 3 there is **no 4th loop**: the R6 hand-off appears | R3, R13 | P1 |
| B-05 | Confident after set 1 → no follow-up is requested | R13 | P1 |
| B-06 | Retake a single photo before submitting | S1 | P2 |
| B-07 | Zoom, focus and flash work on TC22 and the tablet; a close-up of the model number is readable | R7 | P2 |
| B-08 | Electronics follow-up asks **only** for About / Settings, and the reminder text is shown | R49, D31 | P1 |
| B-09 | A device that can't power on → skip the screen photo → the field stays for the TM or POS | R49.5, R24 | P1 |
| B-10 | Camera permission denied or revoked in the browser | R44 | P1 |
| B-11 | Set sizes changed in config → the app follows them without a release | R3 | P2 |
| B-12 | A barcode or QR in a photo is decoded and used as input (DeWalt QR) | E5 | P2 |
| B-13 | No price shown anywhere in the app (capture, review, confirm) | R8 | P1 |
| B-14 | DC-12, DC-13, DC-14 and DC-59 captured per set and per image | §11 | P2 |

### C. Recognition service (LW-1544) and PAD
| ID | Scenario | Ref | P |
|---|---|---|---|
| C-01 | Happy path: DeWalt DCF885 → leaf, manufacturer, model, attributes and description in PAD-standard values, with confidence | R10–R12, R15, R19 | P1 |
| C-02 | The category is always a leaf in the EZCORP taxonomy, never invented | R10 | P1 |
| C-03 | Attributes are limited to the leaf; extras allowed; excluded attributes are dropped (chuck size on an impact driver) | R11, E10 | P1 |
| C-04 | Values below the pre-fill threshold come back unresolved and highlighted | R12 | P1 |
| C-05 | Same item scanned 5 times → same leaf every time (GoPro Hero 9) | E7, D22 | P1 |
| C-06 | A component code on the label is not used as the model (HP RTL8852BE, Acer N21Q9, MAC address) | E1 | P1 |
| C-07 | An identifier in the wrong field is detected by its pattern (Apple A-number, serial vs. model) | E2 | P2 |
| C-08 | Make and model disagree → PAD wins, and the conflict is logged | E3 | P2 |
| C-09 | Model name and number fused (Motorola XT2435-1 / G55) → two separate values | E4, R14 | P2 |
| C-10 | Only a bare identifier is readable (A3403) → targeted follow-up, no guess | E6 | P1 |
| C-11 | Voltage comes from the model, not the label (DeWalt 20V MAX vs 18V) | E9 | P2 |
| C-12 | Value not on the picklist (512 GB vs 500 GB) → blank, no snapping, logged | E11 | P1 |
| C-13 | Product not in the catalog (2024 MacBook Pro) → see **C1**: hand-off vs. pre-fill | E12, R47 | P1 |
| C-14 | Accessory not visible (no charger) → "not seen in photos", never "absent" | E13 | P2 |
| C-15 | PAD no-match → `matched=false`, nothing pre-filled, best candidate logged (DC-19, DC-23) | R47 | P1 |
| C-16 | PAD match at, just above, and just below the threshold (boundary) | R47 | P1 |
| C-17 | Threshold changed in config → behaviour changes without a deploy | R47 | P2 |
| C-18 | Category not enabled (GM-only + pistol) → category returned for logging only, nothing else | R46, E16 | P1 |
| C-19 | **LATAM store + firearm** → no results, nothing queued; POS still blocks firearms | R46, D27 | P1 |
| C-20 | Spanish label or Spanish locale → Spanish OCR and keywords (MX, GT dialect) | R16 | P1 |
| C-21 | Device screen photo with a notification or the home screen → only device details are read and returned | R49.4, E17 | P1 |
| C-22 | Provenance stored per value (pad / ai), never shown in the app | R20 | P1 |
| C-23 | AI grade computed and stored but not shown when the toggle is off; shown as a proposal when on | R34, D4 | P2 |
| C-24 | API negatives: missing images, wrong roles, non-image file, huge image, bad base64, missing storeId, imageSetNumber > 3, unknown sessionId | LW-1544 | P1 |
| C-25 | Session continuity: set 2 uses the context of set 1 (`priorImageSets` / sessionId) | R13, §13 | P1 |
| C-26 | DC-17, DC-18, DC-19, DC-21 to DC-25 captured for each call | §11 | P2 |

### D. Hand-off and failure paths (app)
| ID | Scenario | Ref | P |
|---|---|---|---|
| D-01 | "Still working" message appears at 12 s | R17.1 | P1 |
| D-02 | Timeout at 40 s → message plus Try again / Send photos to POS / Skip | R17.2 | P1 |
| D-03 | Service error → **one** retry, then the hand-off | R17.3 | P1 |
| D-04 | No connection → offline message, Try again | R17.4 | P1 |
| D-05 | Can't identify after the allowed sets → "Send photos to POS" creates a **manual-entry** queue item with nothing pre-filled | R6, D29 | P1 |
| D-06 | Can't identify → "Skip, I'll enter it without photos" → nothing queued, images still kept | R6, R35 | P1 |
| D-07 | Category not enabled → the only option is "Done, I'll enter it in POS"; generic message that doesn't name the category | R46, D29 | P1 |
| D-08 | Images kept in every failure case | R17, R35 | P1 |
| D-09 | DC-11 records the correct outcome for each path | DC-11 | P1 |
| D-10 | The network drops in the middle of an upload and then recovers | R9, R17 | P2 |

### E. Review and confirm (app)
| ID | Scenario | Ref | P |
|---|---|---|---|
| E-01 | The review screen shows leaf, manufacturer, model, color, serial and attributes in POS MDM **spelling and order** | R21 | P1 |
| E-02 | Every value can be edited; each edit is recorded with provenance (DC-26) | R23, R33 | P1 |
| E-03 | Unresolved required fields are highlighted and can be completed; serial can be left blank | R24 | P1 |
| E-04 | The AI description is shown, can be edited, and travels to Decisions; original and final are logged (DC-31) | R15, R22 | P1 |
| E-05 | Notes & Owner Applied Marks: hint text, carries to POS, prints on the pawn ticket; 150-char limit ❓ | R25, R32 | P1 |
| E-06 | Category change in the app, including a Double-check row and a PAD-matched category | R31, D28 | P1 |
| E-07 | Flag dismissed in one tap; nothing blocks confirm except the existing gates; dismissal logged (DC-28) | E14 | P2 |
| E-08 | Confirm → exactly one queue item; double-tapping confirm doesn't create duplicates | R26, R27 | P1 |
| E-09 | Leaving the app before confirming → nothing reaches POS | R26 | P1 |
| E-10 | Edit after confirm (LW-1582 PATCH) → ❓ is this allowed in the app UI? | LW-1582 | P2 |
| E-11 | Accessory confirmations captured (DC-30) | E13 | P3 |

### F. AI Queue in POS (LW-1535, PP-16508)
| ID | Scenario | Ref | P |
|---|---|---|---|
| F-01 | The store rule controls whether the card shows; when off, missing or failing, there is no card and no error | PP-16508 AC1/2 | P1 |
| F-02 | Card placement (first tile); store type M 127009 | PP-16508 | P2 |
| F-03 | Only the logged-in store's items are listed (A/B store isolation) | R27, AC4 | P1 |
| F-04 | Recent (≤30 min) vs. Older split; boundary at 29, 30 and 31 min; newest first | AC5 | P1 |
| F-05 | Items older than the window (24 h default, or a store override) are not shown | AC9 | P1 |
| F-06 | Card content variants: no photo / broken URL, unknown category, unidentified, confidence ≥90 green / <90 amber / none, missing count 0, 1, N | AC6, AC10 | P1 |
| F-07 | Header count and OLDER (N) are correct across pagination (>100 items) | PP-16588 | P2 |
| F-08 | Collapse and expand; backdrop click doesn't close; X closes; Esc closes | AC3–7 | P3 |
| F-09 | Opened from Transaction Summary ("AI Queue" next to Add Item), with no count on the button | R48 | P1 |
| F-10 | Relative time ("Just now", "n min ago", "n hr ago") across time zones, and a terminal clock that is off | AC6 | P2 |
| F-11 | API checks: status filter for every enum value, invalid status → 400, sinceMinutes 0 / negative / text → 400, size >100 capped, page out of range, unknown store → 404 | LW-1535 | P1 |
| F-12 | Spanish terminal language, including the "1 faltante" singular form | PP-16508 | P2 |

### G. Claim and lifecycle (LW-1561, PP-16571, PP-16573)
| ID | Scenario | Ref | P |
|---|---|---|---|
| G-01 | Claim moves DRAFT → CLAIMED and the item disappears from the other terminals' queues | R28, R29 | P1 |
| G-02 | **Race:** two terminals claim the same item at the same moment → exactly one succeeds; the other sees "no longer available" | R28, PP-16571 | P1 |
| G-03 | Every valid transition in the table, and every invalid one → 409 (e.g. APPRAISE from CLAIMED, CANCEL from DRAFT) | LW-1561 | P1 |
| G-04 | Abandoned transaction (ABORT) → back in the queue with its images | R45.2 | P1 |
| G-05 | COMPLETE → leaves the queue for good; images stay on the item and transaction records | R45.1, R35 | P1 |
| G-06 | REMOVE: who can trigger it? Must not be possible from POS UI if R45.4 holds | **C7** | P1 |
| G-07 | Purge job follows the store setting; purged items logged (DC-37) | R45.3 | P1 |
| G-08 | Manual-entry item → Browse categories with banner → Product Details; Cancel → back in the queue (**C6** RELEASE) | PP-16573 | P1 |
| G-09 | Terminal crash or browser close while an item is CLAIMED → ❓ how the claim is released (stale lock) | R28 | P1 |
| G-10 | History row on every event (fromStatus, toStatus, employee, source, timestamp) | LW-1561 | P1 |
| G-11 | Events sent with storeEzId of another store → 404 | LW-1561 | P1 |
| G-12 | Several items claimed into one transaction from Transaction Summary | R48 | P2 |

### H. Item Detail and edits in POS (LW-1560, LW-1573)
| ID | Scenario | Ref | P |
|---|---|---|---|
| H-01 | Opens with the leaf selected and the values pre-filled; condition at the top; tighter layout | R29, R30 | P1 |
| H-02 | Focus goes to the first incomplete field | R32 | P2 |
| H-03 | AI Details (not printed) vs. Notes & Owner Applied Marks (printed, badged) | R32 | P1 |
| H-04 | Edited and added values visually distinct from AI values; tag legend correct | R30.3, PP-16573 | P1 |
| H-05 | Grade required before Appraise; AI grade proposal only when the toggle is on | R34 | P1 |
| H-06 | Serial enforced before pricing (existing gate) | R24, E14 | P1 |
| H-07 | Category change at POS: shared values carry over, new required fields ask for a value, never restarts intake | R31, E8 | P1 |
| H-08 | Edit audit: AI value, TM value, the **transaction submitter**, location = POS (DC-39, DC-40) | R33 | P1 |
| H-09 | Photo viewer "1 / n", thumbnails, "captured on mobile" | PP-16573 | P2 |
| H-10 | Delete photos: multi-select, one credential, no Select All, delete all allowed; deleted photos never shown again; all deleted → POS asks for capture as today | R42, R36 | P1 |
| H-11 | Redesigned screen for **non-AIPR** GM and FA items (no photo section); Jewelry screen unchanged | R30, D17 | P1 |
| H-12 | LW-1573 tag-validation matrix (Missing + value, null tag + changed value, Deleted sent by the client, Carried over without Edited, unknown tag) → 400 | LW-1573 | P1 |
| H-13 | Identical PUT/PATCH → no-op, no history rows | LW-1573/1582 | P2 |
| H-14 | Length limits: aiDescription 500 / notes 150 (boundary 149, 150, 151); unicode and accented Spanish characters | LW-1573 | P2 |
| H-15 | Edits rejected on COMPLETED or REMOVED items → 409 | LW-1573 | P1 |
| H-16 | Final values sent to Decisions match the confirmed and edited values (DC-45), and the AI description reaches Decisions | R15, DC-45 | P1 |
| H-17 | Item detail for another store's id → 404 (IDOR) | LW-1560 | P1 |

### I. Images and compliance
| ID | Scenario | Ref | P |
|---|---|---|---|
| I-01 | Images stored once (Item Image table) and visible from both the item and the transaction | R35, D30 | P1 |
| I-02 | Images kept for override, failure, hand-off, skip and non-transacted items | R35 | P1 |
| I-03 | Deleted images never sent to police reporting, EZ-Walk, eCommerce or disputes | R36, R42 | P1 |
| I-04 | GPMX: no state police image reporting | R36 | P2 |
| I-05 | EZVISIT recognizes existing images and asks only for fingerprint, signature and photo | R36 | P2 |
| I-06 | Blob URLs: SAS expiry, no public access, no anonymous listing | LW-1560 | P1 |
| I-07 | Device-screen photos flagged (DC-59); handling per OQ18 | R49, OQ18 | P1 |
| I-08 | Face in a product photo (DC-15), pending Legal | DC-15 | P3 |

### J. Configuration
| ID | Scenario | Ref | P |
|---|---|---|---|
| J-01 | Enabled categories per country (GM only; GM + FA in the US; FA off in MX and GPMX) | R46, D27 | P1 |
| J-02 | PAD threshold, set sizes, AI-grade toggle, purge setting and timeout all change without a release; DC-09 records the config in effect | DC-09 | P1 |
| J-03 | Store switched on and off (rollout per store) | R44 | P1 |

### K. Reporting and data (§11)
| ID | Scenario | Ref | P |
|---|---|---|---|
| K-01 | Every event has store, TM, UTC and local time, and linkage keys (DC-01 to DC-04) | §11 | P1 |
| K-02 | One item traced end to end: session → image set → response → queue → POS item → transaction → pricing request | DC-04 | P1 |
| K-03 | DC-54 session-log completeness flag correct for complete, abandoned and failed sessions | DC-54 | P1 |
| K-04 | Usage-without-appraisal visible (DC-10, DC-11, DC-46) | R40 | P2 |
| K-05 | Gap report (EN and ES) contains unmatched make and model, picklist gaps and component codes; zero rows = broken | R41, E12 | P2 |
| K-06 | Intake time spans (capture → confirm → claim → Appraise) against the 2:31 baseline | DC-44 | P2 |
| K-07 | Events land in EDW (once the landing point is confirmed) | §8 | P2 |

### L. Non-functional
| ID | Scenario | Ref | P |
|---|---|---|---|
| L-01 | US p50 ≈ 13 s, p95 < 40 s per recognition call | R17, D26 | P1 |
| L-02 | LATAM latency profile (30 s+) → behaviour at 12 s and 40 s | D26 | P1 |
| L-03 | Concurrent TMs in one store (several TC22) + several terminals polling the queue | §5 note | P2 |
| L-04 | Load: peak scans per day across pilot stores ❓ volume | DBA-187 Q3 | P2 |
| L-05 | Security: auth on every EZlens endpoint, store scoping (IDOR), input validation, rate limiting, secrets not in client or tickets | – | P1 |
| L-06 | Browser compatibility on the TC22 and tablet browser versions; orientation; low battery and backgrounding the app | R44 | P2 |
| L-07 | Accessibility basics (contrast over the camera, touch targets) | R1 | P3 |
| L-08 | Datadog dashboards and alerts working (DC-55 to DC-57) | §11 | P2 |

### M. Regression and cutover
| ID | Scenario | Ref | P |
|---|---|---|---|
| M-01 | Manual POS intake (Appraise an Item) unchanged with the store rule on or off | – | P1 |
| M-02 | Jewelry intake unchanged | D17 | P1 |
| M-03 | POS firearm blocks unchanged in LATAM | R46 | P1 |
| M-04 | Luxury Handbag pilot stores cut over immediately; old app retired | D13 | P2 |
| M-05 | Loan, purchase and ODL transaction types complete with AIPR items (DC-46) | DC-46 | P1 |

---

## 6. Test data plan

### 6.1 Physical items / image sets (golden set seed, mapped to PRD cases)
| Item | Purpose |
|---|---|
| DeWalt DCF885 impact driver (with and without battery) | Happy path, E9 (voltage), E10 (chuck size) |
| DeWalt tool with a QR tag | E5 |
| Milwaukee 18V tool | E9 |
| HP laptop with the Realtek RTL8852BE label; Acer N21Q9; Dell P112F | E1 |
| MacBook (A-number on the base, e.g. A1706) | E2, E15 |
| 2024 MacBook Pro (newer than the catalog) | E12, C1 |
| Motorola XT2435-1 (G55) | E4 |
| GoPro Hero 9 | E7 (consistency, 5 scans) |
| Hammer drill driver | E8 (category correction at POS) |
| Item with only "A3403" legible | E6 |
| 512 GB SSD / older MacBook Air | E11 |
| Laptop without a charger | E13 |
| Smartphone: About screen clean, with a notification, home screen, can't power on | R49, E17 |
| Luxury handbag (Michael Kors, LV) | Model not printed, E15, D13 |
| Smart watch, smartphone, power tool, laptop (high-volume categories) | Accuracy baseline |
| Pistol / long gun (US store; GM-only config; LATAM store) | R46, E16, D27 |
| Jewelry item | Out-of-scope behaviour |
| Item with Spanish-only labelling | R16 |

### 6.2 Image quality variants
Blurry, dark, glare, partial frame, rotated, very large file, low resolution, wrong role (back photo used as front), duplicate photo, non-image file, a photo with a face, a photo with a customer document.

### 6.3 Stores, users and config
- Stores: US AIPR-on (GM + FA), US AIPR-on (GM only), US AIPR-off, MX, GT, HN, SV, store type M (127009), QA-D store 01137 (already enabled), and one store with a custom `AIItemsValidityTime`.
- Users: at least 3 TMs clocked in (to test identity per action), 1 not clocked in, and the same TM on two devices.
- Terminals: 2+ per store (claim race). EN and ES terminal languages.

### 6.4 Queue seed data (API or DB seeding script needed ❓)
Items sent at 0, 29, 30, 31 min, 23 h 59 m, 24 h 1 m and 48 h ago; every status; unknown category; unidentified (no make or model); missing count 0, 1 and 5; confidence 89, 90 and none; no image; broken image URL; more than 100 items for paging.

### 6.5 PAD stubs
A controllable PAD response: match above the threshold, exactly at it, below it, no candidate, PAD timeout, PAD error. ❓ Does PAD QA support this, or do we need a mock?

---

## 7. QA open questions (prioritized)

| # | Question | To | Blocks |
|---|---|---|---|
| OQ-QA-01 | **What are the pilot acceptance targets for AI quality?** (leaf accuracy %, confident-wrong cap, hand-off rate, latency SLA) | Product (David Hill) | Exit criteria |
| OQ-QA-02 | Resolve **C1/C2**: on a PAD no-match, does LW-1544 return identified details or nothing? Is a no-match allowed before set 3? | Product + Mahak | C-13, C-15, D-05 |
| OQ-QA-03 | Which is the **contract of record**, PRD §13 or LW-1544? (confidence scale, `padMatch`, `categoryEnabled`, `responseId`, Condition) | Surinder / Mahak | All API tests |
| OQ-QA-04 | **C6:** RELEASE vs. ABORT/CANCEL. Which event does POS send on Cancel for a manual-entry item? | Alan / Mahak | G-08 |
| OQ-QA-05 | **C7:** who uses the REMOVE event, given that R45 says TMs can't delete from the queue? | Product | G-06 |
| OQ-QA-06 | **C8:** is the 24 h `AIItemsValidityTime` only a display window? How does the purge work, who runs it and what is its default? What happens to items that are past the window but not purged? | Product + Dev | F-05, G-07 |
| OQ-QA-07 | **C9:** category change: keep A-only attributes as Deleted (LW-1573) or remove them (LW-1582)? Why is LW-1582 Closed while LW-1573 is Draft? | Mahak | H-07, E-06 |
| OQ-QA-08 | Is **Firearms** in the pilot? Who filters categories, EZlens or POS? What does POS do if an FA or Jewelry item arrives? | Product + BA | C-18/19, J-01 |
| OQ-QA-09 | Where are the stories for **login (clocked-in API), PAD integration, config, purge, image delete, reporting events, gap report, Item Detail redesign**? Are they in another epic? | Mahak / Marcella | Coverage |
| OQ-QA-10 | **QA environment dates:** EZlens QA DB and app (DV-93), PP-16747 in QA, store rules in EZsystem QA, PAD QA, Gemini quota | DevOps / DBA | Start of testing |
| OQ-QA-11 | How is a **stale claim** released (terminal crash or closed tab)? Is there a claim timeout? | Dev | G-09 |
| OQ-QA-12 | Is an **in-progress capture** kept after the 15 min idle timeout or a browser refresh? | Product | A-03 |
| OQ-QA-13 | Which **model** goes to pilot: Gemini Flash 3 Lite (PRD) or gemini-3-flash-preview (ticket)? Should the client send `model` and `thinkingLevel` at all? | Product / Dev | C-01, perf baseline |
| OQ-QA-14 | Background upload (R9) vs. inline base64 (LW-1544): which one? What are the max image size and compression on the device? | Dev | Perf, D-10 |
| OQ-QA-15 | **TM identity:** LW-1544 sends `employeeId: null` and CLAIM has no employee. How will DC-02 and R33 be met? | Dev | K-01, H-08 |
| OQ-QA-16 | Is the attributeId mapping (`10` = Manufacturer, `684012` = Model) stable across environments and countries? | MDM | F-06 |
| OQ-QA-17 | Notes limit of 150 chars vs. the existing POS / pawn-ticket field limit | BA | E-05 |
| OQ-QA-18 | Is there a **mock / deterministic mode** for recognition so UI automation doesn't depend on live AI? | Dev | Automation |
| OQ-QA-19 | Can QA seed queue items and set `sentToPosDttm` directly (time-boundary tests)? | Dev / DBA | F-04, F-05 |
| OQ-QA-20 | OQ18 (PII in screen photos): what is the decision and the timeline? What should QA verify for the reminder text, flagging (DC-59) and exclusion from training? | Jason Watson / Denise Landin | B-08, I-07 |
| OQ-QA-21 | Which **devices and browser versions** are in the pilot (TC22 OS and browser, LATAM tablet model)? How many devices can QA get? | IT / Ops | L-06 |
| OQ-QA-22 | Where does the reporting data land (EDW), and when? Who in BI validates DC-01 to DC-59? | IT / BI | K-07 |
| OQ-QA-23 | Which PRD version is frozen for testing? Will the approvals be completed before the QA sign-off? | Marcella | Entry criteria |
| OQ-QA-24 | Pilot stores, dates and volume (scans per day) for perf sizing | Ops / Program | L-04 |
| OQ-QA-25 | Will the prototypes (ez-appraise v8, pos-desktop v4) be updated to D28 (category change in the app)? Which wins for UI checks, the prototype or the PRD? (The PRD says the PRD wins.) | Design (David Davila) | E-06 |

---

## 8. Proposed next steps (QA)
1. **This week:** walk through §3 (conflicts) and §7 (questions) with Product, Mahak (EZlens), Alan (POS3) and the BA, and record the decisions in the tickets.
2. Get **environment dates** (OQ-QA-10) and request the QA DB and test stores now (the DBA needs a week's notice).
3. Start the **Postman collection** for LW-1535, 1544, 1560 and 1561 against dev.
4. Start building the **golden dataset**: collect 50 items in pilot categories first, labelled by an experienced pawnbroker.
5. Pick up **PP-16508** (Ready for QA) once PP-16747 is in QA. Until then, smoke-test it on QA-D store 01137 with dev.
6. Create a **traceability sheet** (R1–R49, E1–E17, DC-01–DC-59 → test IDs), plus QA sub-tasks under each story.

---

### Security note (for the team)
**MS-15560** (description and QA comment) contains **Media service API keys in plain text**, for dev and qa2. Ask the owners to rotate both keys and remove them from Jira.
