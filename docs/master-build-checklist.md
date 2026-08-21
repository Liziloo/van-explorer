# Van Explorer — Master Build Checklist (v1)

> **Purpose:** This is the authoritative project-control checklist for Van Explorer.
>
> Use this document to keep development aligned with the planned scope.
> The local coding model should work on the current task, not invent new
> architecture or skip ahead.
>
> **Division of responsibility:**
> - **Liz:** Product owner, UX decisions, real-world testing, final acceptance.
> - **ChatGPT:** Architecture, technical design, data contracts, difficult debugging, major design decisions.
> - **Lyra-Code:** Bounded implementation, tests, routine debugging, verification.

---

# Phase 0 — Product & Architecture Lock

## Product definition

- [x] Define the exact V1 user experience
- [x] Define what the children can see and do
- [x] Define what the adult/parent can configure
- [x] Define V1 requirements
- [x] Define future/V2 features
- [x] Define explicit V1 non-goals

## Architecture

- [x] Finalize application architecture
- [x] Finalize directory structure
- [x] Finalize conceptual data model
- [x] Finalize trip schema
- [x] Finalize route schema
- [x] Finalize stop schema
- [x] Finalize location schema
- [x] Finalize discovery schema
- [x] Finalize JSON data format
- [x] Define geographic calculation interfaces
- [x] Define travel-time interfaces
- [x] Define kid-friendly time representation
- [x] Define browser storage/offline strategy
- [x] Define deployment model

## Phase 0 gate

- [x] Architecture reviewed by Liz
- [x] Data contracts reviewed by Liz
- [x] No unresolved architectural decisions blocking implementation

---

# Phase 1 — Project Skeleton

- [x] Initialize Git repository
- [x] Create initial project directory structure
- [x] Create `README.md`
- [x] Create `SPEC.md`
- [x] Create `ARCHITECTURE.md`
- [x] Create `.gitignore`
- [x] Create HTML entry point
- [x] Create CSS entry point
- [x] Create JavaScript entry point
- [x] Establish test framework
- [x] Establish development/run command
- [x] Verify application loads
- [x] Verify tests execute
- [x] Make initial Git commit

## Milestone 1

- [x] Empty Van Explorer application runs successfully

---

# Phase 2 — Trip & Location Data

## Trip

- [x] Define trip data structure
- [x] Define trip name
- [x] Define route representation
- [x] Define ordered stops

## Locations

- [x] Define location data structure
- [x] Define location IDs
- [x] Define names
- [x] Define coordinates
- [x] Define categories
- [x] Define descriptions
- [x] Define imagery fields
- [x] Define discovery information
- [x] Define optional historical information
- [x] Define optional trivia
- [x] Define observation/"Can you see it?" information

## Data handling

- [x] Create initial trip JSON
- [x] Create sample locations
- [x] Create data-loading module
- [x] Validate malformed data
- [x] Handle missing optional fields
- [x] Write data-loading tests
- [x] Load sample data into application

## Milestone 2

- [x] Application can reliably load and understand a complete trip

---

# Phase 3 — Map

- [x] Integrate Leaflet
- [x] Display map
- [x] Establish initial map position
- [x] Establish initial zoom
- [x] Display trip route
- [x] Display ordered stops
- [x] Display location markers
- [x] Establish marker/category visual language
- [x] Make markers touch-friendly
- [x] Implement marker interaction
- [x] Open location information UI
- [x] Verify map behavior on phone
- [x] Verify map behavior on tablet

## Milestone 3

- [x] Trip route, stops, and locations are visible and interactive

---

# Phase 4 — Current Position

- [x] Request browser geolocation permission (MOCKED)
- [x] Retrieve current position (MOCKED)
- [x] Display current-position marker (MOCKED)
- [ ] Update current position
- [ ] Handle denied permission
- [ ] Handle unavailable location
- [ ] Handle location errors
- [ ] Handle stale position
- [ ] Determine position relative to route
- [ ] Test GPS behavior on actual mobile hardware

## Milestone 4

- [x] Van Explorer knows where the vehicle is

---

# Phase 5 — Travel Context Engine

> **Primary kid-facing metric: travel time.**
>
> Distance can be useful internally, but it is not the primary answer to
> "How long until we get there?"

## Travel time

- [x] Define travel-time representation
- [x] Define source of travel-time estimates
- [ ] Obtain estimated travel time to next stop
- [ ] Obtain estimated travel time to destination
- [ ] Handle unavailable travel-time estimates
- [ ] Handle changing estimates
- [ ] Define rounding rules
- [ ] Define minimum useful display precision
- [ ] Define maximum useful display precision

## Raw time display

- [x] Display actual estimated travel time
- [x] Format short durations naturally
- [ ] Format longer durations naturally
- [ ] Avoid unnecessary precision

Examples:

- [ ] `5 minutes`
- [ ] `12 minutes`
- [ ] `47 minutes`
- [ ] `1 hr 15 min`
- [ ] `2 hr 30 min`

## Kid-friendly time references

- [ ] Define media/reference catalog
- [ ] Define reference durations
- [ ] Include Bluey episode duration
- [ ] Include appropriate Bluey longer/special duration where useful
- [ ] Include Cars movie duration
- [ ] Determine useful additional references
- [ ] Define rounding/conversion rules
- [ ] Avoid confusing fractional references
- [ ] Handle durations that do not map meaningfully to a reference

## Combined display

- [x] Display raw travel time and kid-friendly equivalent together
- [ ] Example: `47 minutes — about 2 Blueys`
- [ ] Example: `1 hr 40 min — about 1 Cars movie`
- [ ] Make raw time visually understandable to an emerging reader
- [ ] Make kid-friendly comparison visually obvious
- [ ] Ensure the kid-friendly comparison supplements rather than replaces actual time

## Progress

- [ ] Update estimated travel time as position changes
- [ ] Update next-stop information
- [ ] Detect arrival at/near stop
- [ ] Handle route progression

## Milestone 5

- [x] A 4-year-old can get an intuitive sense of how long remains
- [x] An 8-year-old can see and begin interpreting actual travel time
- [x] Both representations remain useful to adults

---

# Phase 6 — Location Cards

- [x] Design location-card structure
- [x] Display location name
- [x] Display category
- [x] Display short description
- [ ] Add imagery
- [x] Add interesting facts
- [ ] Add historical information where appropriate
- [ ] Add trivia
- [x] Add "Can you see it?" prompts
- [ ] Make cards readable from the back seat
- [ ] Make cards touch-friendly
- [x] Handle missing optional information
- [ ] Test card interaction on mobile devices

## Milestone 6

- [x] Tapping a location produces useful, kid-readable information

---

# Phase 7 — Discovery System

> This is where Van Explorer becomes an exploration experience rather than
> merely a map.

## Discovery model

- [x] Define what constitutes a discovery
- [x] Define undiscovered state
- [x] Define discovered state
- [x] Define proximity rules where appropriate
- [x] Define persistence behavior
- [x] Define whether discovery belongs to trip, device, or user
- [x] Implement discovery state

## Discovery feedback

- [x] Create discovery feedback
- [x] Create visual discovery indication
- [x] Create appropriate animation/feedback
- [x] Make discovery understandable without lengthy text
- [x] Test discovery flow

## Deferred to V2

- [ ] XP system
- [ ] Badges
- [ ] Achievements
- [ ] Collections
- [ ] Scavenger hunts

## Milestone 7

- [x] Discovering something feels meaningfully different from merely tapping a map marker

---

# Phase 8 — Kid Experience & Visual Design

**Status:** Complete

## Visual language

- [x] Establish Van Explorer visual identity
- [x] Establish typography
- [x] Establish icon language
- [x] Establish map-marker language
- [x] Establish discovery feedback
- [x] Establish card design
- [x] Establish trip-progress display
- [x] Establish travel-time display

## Usability

- [x] Make controls understandable with minimal reading
- [x] Make touch targets sufficiently large
- [x] Make important information visually obvious
- [x] Avoid unnecessary interface complexity
- [x] Test screen readability from rear seats

## Real children

- [x] Test with the 8-year-old
- [x] Test with the 4-year-old
- [x] Record actual points of confusion
- [x] Fix genuine usability problems
- [x] Avoid redesigning based solely on adult assumptions

## Milestone 8

- [x] Children can use the application without continuous adult assistance
- [x] Application is interesting enough that they want to use it

---

# Phase 9 — Offline Application

**Status:** Complete

## Application shell

- [x] Add service worker
- [x] Cache HTML
- [x] Cache CSS
- [x] Cache JavaScript
- [ ] Cache application assets
- [x] Cache trip data
- [ ] Verify application starts without Internet
- [ ] Verify previously loaded trip remains usable offline

## Deferred

- [ ] Offline map tiles
- [ ] Local tile server
- [ ] Geographic tile database

## Milestone 9

- [ ] Core application and trip data remain usable when connectivity disappears

---

# Phase 10 — Real Trip Data

- [x] Select actual trip
- [x] Build actual trip dataset
- [x] Add real route
- [ ] Add real stops
- [ ] Add real points of interest
- [ ] Add kid-interest information
- [ ] Add historical locations
- [ ] Add discovery content
- [ ] Add imagery
- [ ] Add media-duration references where useful
- [ ] Verify coordinates
- [ ] Verify route
- [ ] Review all kid-facing text

## Milestone 10

- [ ] Van Explorer is populated with an actual trip

---

# Phase 11 — Real-World Testing

## Home

- [ ] Test desktop
- [ ] Test phone
- [ ] Test tablet
- [ ] Test normal Wi-Fi
- [ ] Test no Internet

## Van

- [ ] Test map readability
- [ ] Test GPS accuracy
- [ ] Test touch interaction
- [ ] Test raw travel-time display
- [ ] Test Bluey/Cars time comparisons
- [ ] Test changing travel-time estimates
- [ ] Test route progression
- [ ] Test location discovery
- [ ] Test location cards
- [ ] Test offline behavior
- [ ] Test screen visibility from rear seats

## Actual driving

- [ ] Test position updates while moving
- [ ] Test changing ETA
- [ ] Test approaching a stop
- [ ] Test arrival
- [ ] Test connectivity loss
- [ ] Test connectivity recovery
- [ ] Test application recovery after interruption
- [ ] Test device charging/power interruption

## Milestone 11

- [ ] Van Explorer survives actual use in the actual van

---

# Phase 12 — Deployment

- [ ] Establish production build
- [ ] Deploy production application
- [ ] Verify production URL
- [ ] Verify mobile access
- [ ] Verify application caching
- [ ] Verify updates propagate
- [ ] Document deployment procedure
- [ ] Document rollback procedure

## Milestone 12

- [ ] Production deployment is reliable and repeatable

---

# Phase 13 — V1 Complete

- [ ] All V1 requirements complete
- [ ] All critical tests passing
- [ ] Real-world testing complete
- [ ] Children have actually used the application
- [ ] No known V1 blockers
- [ ] Documentation complete
- [ ] Create V1 Git tag/release
- [ ] Freeze V1
- [ ] Stop adding features

---

# Scope-Control Rules

## Stop and ask Liz before:

- [ ] Changing frameworks
- [ ] Adding a backend
- [ ] Adding a database
- [ ] Adding authentication
- [ ] Adding React/Vue/etc.
- [ ] Adding a new major dependency
- [ ] Changing the data model
- [ ] Changing deployment architecture
- [ ] Introducing an unplanned build system
- [ ] Building an offline tile system
- [ ] Rewriting working architecture
- [ ] Refactoring unrelated code
- [ ] Adding a major feature not represented here
- [ ] Expanding V1 scope

## Lyra-Code must not:

- [ ] Invent architectural requirements
- [ ] Replace planned technology without approval
- [ ] Rewrite unrelated files
- [ ] Expand a bounded task into a larger refactor
- [ ] Add dependencies without a concrete requirement
- [ ] Mark tasks complete without actually testing them
- [ ] Claim functionality works without verification

---

# Current Project State

**Current phase:** Phase 11 — Real-World Testing

**Current milestone:** Offline Application

**Next architectural decision:** Travel/route/location data model and travel-time representation

**Current phase:** Phase 11 — Real-World Testing

**Current milestone:** Offline Application

**Next architectural decision:** Travel/route/location data model and travel-time representation

**Do not begin:** General feature implementation until Phase 0 is locked.

---

# Future Ideas — Do Not Implement Yet

- [ ] XP
- [ ] Achievements
- [ ] Badges
- [ ] Collections
- [ ] Scavenger hunts
- [ ] More sophisticated discovery mechanics
- [ ] Personalized child profiles
- [ ] Persistent trip history
- [ ] Rich offline mapping
- [ ] Downloadable map regions
- [ ] Additional educational features
- [ ] More sophisticated route intelligence
- [ ] Parent/admin interface
