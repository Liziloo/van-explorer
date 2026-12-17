# Van Explorer — Master Build Checklist (v2)

## Implementation status note (2026-12-16): Phases 4-13 are largely implemented; checkboxes remain unticked pending rerunning the Phase 12 field verification after the review fixes. Do not tick boxes without recorded evidence.

## Phase 0 — Architecture

### Product and architecture

- [x] Preserve working v1 baseline in Git
- [x] Separate saved trip definition from active trip/runtime state
- [x] Decide that v2 includes a server
- [x] Decide that v2 includes a database
- [x] Establish parent and child permission levels
- [x] Establish server-side routing access
- [x] Establish practical offline boundary
- [x] Establish portable deployment model
- [x] Establish van server as optional deployment rather than architectural dependency
- [x] Establish parent GUI trip creation/editing as a v2 feature
- [x] Establish persistent child-choice state
- [x] Establish persistent active-trip state
- [x] Establish support for multiple saved trips
- [x] Drop traffic-aware routing
- [x] Preserve dead reckoning
- [x] Preserve route freezing during routing-service failure
- [x] Preserve tolerance for temporary GPS loss
- [x] Preserve POI/Stop distinction
- [x] Establish imagery as part of location content
- [x] Establish production/development caching separation

### Remaining architecture decisions

- [x] Select server runtime/framework
- [x] Select database engine
- [x] Select authentication integration strategy
- [x] Define authentication/account model
- [x] Define database schema
- [x] Define API contract
- [x] Define trip/run relationship
- [x] Define persistent choice-state model
- [x] Define discovery-state model
- [x] Define route-cache model
- [x] Define route-refresh conditions
- [x] Define offline synchronization model
- [x] Define image storage model
- [x] Define production deployment model
- [x] Define development deployment model
- [x] Define service-worker/cache strategy

## Phase 0 Milestone

- [x] V2 architecture is sufficiently defined to begin bounded implementation

---

# Phase 1 — Server and Database Foundation

- [x] Create server application
- [x] Establish server development command
- [x] Establish database connection
- [x] Establish database migrations/schema management
- [x] Establish configuration/environment handling
- [x] Establish health endpoint
- [x] Establish API error handling
- [x] Establish basic request validation
- [x] Establish persistent storage location
- [x] Verify server starts locally
- [x] Verify database operations
- [x] Write initial server tests

## Milestone 1

- [x] Van Explorer has a working server/database foundation

---

# Phase 2 — Authentication and Permissions

- [x] Establish authentication mechanism
- [x] Establish parent role
- [x] Establish child role
- [x] Establish authenticated session handling
- [x] Enforce parent-only mutations server-side
- [x] Enforce child permissions server-side
- [x] Establish trip ownership/access
- [x] Test parent access
- [x] Test child access
- [x] Test unauthorized mutations

## Milestone 2

- [x] Parent and child accounts can securely use the application

---

# Phase 3 — Persistent Trip Model

## Trip definition

- [x] Implement Trip persistence
- [x] Implement Leg persistence
- [x] Implement Stop persistence
- [x] Implement POI persistence
- [x] Implement ChoiceGroup persistence
- [x] Implement Choice persistence
- [x] Implement TimeReference persistence
- [x] Implement imagery references
- [x] Implement trip ownership

## Data validation

- [x] Validate required fields
- [x] Validate relationships
- [x] Validate coordinates
- [x] Validate ordered legs
- [x] Validate stop references
- [x] Validate POI references
- [x] Validate choice groups
- [x] Handle missing optional content

## Compatibility

- [x] Define migration path from current JSON trip data
- [x] Import existing real-trip data
- [x] Verify imported trip against v1 data

## Milestone 3

- [x] A complete trip can be stored and retrieved from the database

---

# Phase 4 — Parent Trip Editor

_Note: Do not expect live route previews at this stage. They will not be implemented until Phase 7. Therefore, do not build route-preview calls yet._

- [ ] Create parent trip list
- [ ] Create new trip
- [ ] Edit trip metadata
- [ ] Add/remove/reorder legs
- [ ] Add/edit/remove stops
- [ ] Add/edit/remove POIs
- [ ] Associate POIs with legs
- [ ] Add/edit choice groups
- [ ] Add/edit choices
- [ ] Add/edit child-facing content
- [ ] Add/edit imagery
- [ ] Edit time references
- [ ] Save changes
- [ ] Cancel changes safely
- [ ] Handle validation errors
- [ ] Verify saved edits survive refresh

## Milestone 4

- [ ] A parent can create and maintain a complete trip without manually editing JSON

---

# Phase 5 — Active Trip / Runtime State

- [ ] Define Trip Run model
- [ ] Create a trip run from a saved trip
- [ ] Track active trip/run
- [ ] Track current leg
- [ ] Track current stop
- [ ] Track current route
- [ ] Track route version
- [ ] Track last known position
- [ ] Track last valid GPS timestamp
- [ ] Track progress state
- [ ] Persist discoveries
- [ ] Persist relevant itinerary changes
- [ ] Recover active trip after browser refresh
- [ ] Recover active trip after device interruption

## Milestone 5

- [ ] A running trip can be interrupted and resumed without losing meaningful state

---

# Phase 6 — Child Choices and Parent Communication

- [ ] Display available choice groups
- [ ] Allow child to select a choice
- [ ] Persist selection server-side
- [ ] Preserve selection across refresh
- [ ] Preserve selection across reconnect
- [ ] Display selected state to child
- [ ] Display selected state to parent
- [ ] Add parent response mechanism
- [ ] Persist parent response
- [ ] Define choice expiration/availability behavior
- [ ] Handle choice changes by parent
- [ ] Prevent child from modifying the choice definition

## Milestone 6

- [ ] A child can make a choice and the parent can reliably see it

---

# Phase 7 — Routing Service

- [ ] Move routing API access to server
- [ ] Remove routing credentials from client
- [ ] Implement RouteService interface
- [ ] Implement Google Routes provider
- [ ] Remove traffic-aware routing
- [ ] Request required route fields only
- [ ] Cache route results
- [ ] Define route refresh conditions
- [ ] Define substantial-route-change detection
- [ ] Preserve current route after routing failure
- [ ] Replace route after meaningful deviation
- [ ] Update remaining distance
- [ ] Update remaining duration
- [ ] Update route geometry
- [ ] Test routing failure
- [ ] Test routing recovery

## Milestone 7

- [ ] Routing is server-side, resilient, and does not expose API credentials

---

# Phase 8 — GPS and Dead Reckoning

- [ ] Preserve existing real GPS behavior
- [ ] Relax dependence on navigation-level accuracy
- [ ] Handle stale GPS fixes
- [ ] Handle temporary GPS loss
- [ ] Preserve last useful position
- [ ] Preserve dead reckoning
- [ ] Reconcile dead-reckoned position with new GPS fixes
- [ ] Determine geographic context from approximate location
- [ ] Update trip progress
- [ ] Detect route progression
- [ ] Detect arrival/near-arrival
- [ ] Test low-accuracy location sources
- [ ] Test temporary GPS outage
- [ ] Test GPS recovery

## Milestone 8

- [ ] Location tracking remains useful during ordinary GPS imperfections

---

# Phase 9 — Client Migration

- [ ] Replace static trip loading with API loading
- [ ] Preserve child map interface
- [ ] Preserve stop display
- [ ] Preserve POI display
- [ ] Preserve location cards
- [ ] Add imagery
- [ ] Preserve travel-time display
- [ ] Preserve kid-friendly time comparisons
- [ ] Preserve discovery behavior
- [ ] Connect child choices to persistent state
- [ ] Connect runtime state to server
- [ ] Preserve existing visual language where appropriate

## Milestone 9

- [ ] The child-facing application works against the v2 server

---

# Phase 10 — Offline and Connectivity Resilience

## Application shell

- [ ] Establish production service-worker strategy
- [ ] Cache application shell
- [ ] Cache required static assets
- [ ] Cache previously loaded trip data
- [ ] Verify application starts without WAN connectivity

## Runtime resilience

- [ ] Preserve last known route
- [ ] Preserve last known position
- [ ] Continue dead reckoning during supported GPS outage
- [ ] Preserve locally pending mutations
- [ ] Synchronize pending mutations when connectivity returns
- [ ] Handle stale server data
- [ ] Handle server unavailable
- [ ] Handle routing provider unavailable

## Bandwidth

- [ ] Minimize route requests
- [ ] Avoid unnecessary full-trip downloads
- [ ] Optimize image sizes
- [ ] Reuse cached assets
- [ ] Verify normal travel does not generate excessive mobile-data usage

## Milestone 10

- [ ] Van Explorer remains useful through ordinary temporary connectivity problems

---

# Phase 11 — Caching and Deployment

## Development

- [ ] Establish development server workflow
- [ ] Disable or minimize production-style caching during development
- [ ] Verify code changes appear without manual cache clearing

## Production

- [ ] Establish production build
- [ ] Deploy application
- [ ] Deploy server
- [ ] Deploy database
- [ ] Configure authentication
- [ ] Configure secrets
- [ ] Verify production URL
- [ ] Verify mobile access
- [ ] Verify parent access
- [ ] Verify child access
- [ ] Verify updates propagate reliably
- [ ] Verify rollback procedure

## Milestone 11

- [ ] Production deployment is repeatable and does not require manual cache intervention

---

# Phase 12 — Real-World Testing

## Parent

- [ ] Create a trip through GUI
- [ ] Edit a trip through GUI
- [ ] Change an active trip
- [ ] View child choice
- [ ] Respond to child choice
- [ ] Recover state after refresh

## Child

- [ ] Use map
- [ ] Explore POIs
- [ ] View imagery
- [ ] View stop information
- [ ] Make choices
- [ ] See choice state
- [ ] Experience discovery feedback
- [ ] Read travel-time display

## Van

- [ ] Test GPS accuracy
- [ ] Test lower-accuracy location source
- [ ] Test dead reckoning
- [ ] Test temporary GPS loss
- [ ] Test route deviation
- [ ] Test route refresh
- [ ] Test routing outage
- [ ] Test connectivity outage
- [ ] Test connectivity recovery
- [ ] Test application refresh
- [ ] Test device interruption
- [ ] Test bandwidth behavior
- [ ] Test screen readability from rear seats

## Unplanned itinerary

- [ ] Test unexpected delay
- [ ] Test unplanned overnight stop
- [ ] Test changed destination
- [ ] Test substantial route change
- [ ] Test minor excursion without route replacement

## Milestone 12

- [ ] Van Explorer survives realistic use rather than only the planned itinerary

---

# Phase 13 — V2 Completion

- [ ] All required v2 architecture implemented
- [ ] Parent GUI implemented
- [ ] Persistent trip database implemented
- [ ] Persistent active-trip state implemented
- [ ] Persistent child choices implemented
- [ ] Server-side routing implemented
- [ ] GPS/dead reckoning behavior verified
- [ ] Offline boundary verified
- [ ] Production caching verified
- [ ] Real-world testing complete
- [ ] No known critical blockers
- [ ] V2 release tagged

---

# Future Ideas

These remain outside the immediate v2 implementation unless requirements change:

- XP
- Badges
- Achievements
- Collections
- Scavenger hunts
- Personalized child profiles
- Rich offline mapping
- Downloadable map regions
- Additional educational features
- More sophisticated route intelligence
- Native applications
- Broader trip-sharing features
- Public trip marketplace/library
