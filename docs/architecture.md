# Van Explorer — Architecture

## V2 Implementation Decisions

- Runtime & Server: Node.js + Express (single-origin server serving /api/\* and static frontend files).
- Database: SQLite (single-file relational DB on a persistent homelab directory/volume, managed via sequential SQL migrations).
- Primary Deployment: Homelab server (reachable from the van's Archer A7 over WireGuard), while remaining environment-driven and portable for standard self-hosted installs.
- Image Storage: Local filesystem directory behind an ImageStorage service and authenticated /api/images/:id route, generating a compressed web size + thumbnail on upload.

## 1. Purpose

Van Explorer is a child-facing trip exploration application for family road trips.

It presents children with geographic context, trip progress, interesting places, child-friendly travel-time comparisons, and parent-approved choices while the family travels.

Van Explorer is not a navigation system. It does not replace the adult's normal navigation tools and does not decide where the family should drive.

The application has two interfaces:

- **Child interface:** exploration, trip progress, discoveries, and choices.
- **Parent interface:** trip creation, editing, configuration, and management.

Both interfaces use the same underlying application and data model, with permissions determining which actions are available.

---

## 2. V2 Architectural Direction

V2 moves Van Explorer from a static-data web application to a web application with a server and persistent database.

The major architectural components are:

```text
                         Van Explorer
                              |
                 +------------+------------+
                 |                         |
          Child Interface            Parent Interface
                 |                         |
                 +------------+------------+
                              |
                           API / Server
                              |
          +-------------------+-------------------+
          |                   |                   |
       Database          Route Service       Image/Asset
          |                   |               Storage
          |                   |
     Trip definitions     Routing provider
     Runtime state
     Accounts
     Choices
     Discoveries
```

The client remains a browser application using HTML, CSS, JavaScript, and Leaflet.

The server provides persistent application data and server-side integrations that should not be exposed to the browser, particularly routing-provider credentials.

The database stores persistent application data.

---

## 3. Deployment Model

Van Explorer should be deployable in more than one environment.

### 3.1 Public/ordinary deployment

A normal Van Explorer installation should require only:

- A server capable of running the application backend
- A database
- Appropriate authentication
- Internet access for external services that require it

It must not require a specialized "van server."

This is important because other families using the public project are unlikely to have an Archer A7, local DAS, or equivalent equipment.

### 3.2 Personal van deployment

For the author's own use, the Van Explorer server may eventually run on infrastructure available in the van.

The Archer A7 running OpenWrt is currently used primarily as the van's networking, DAS, and media infrastructure. It has:

- 32 GB USB storage used for OpenWrt overlay/system storage
- 1 TB SSD attached as DAS

The router is not required to become a dedicated application server.

If a sufficiently lightweight Van Explorer server can run there reliably, that is a valid deployment option. If it cannot, Van Explorer should instead run elsewhere.

The application architecture must not depend on this deployment.

### 3.3 Home deployment

The homelab is another possible deployment environment.

The application should not require a WireGuard connection to the home network during normal travel.

---

## 4. Client / Server Responsibilities

### Client

The browser client is responsible for:

- Rendering the child interface
- Rendering the parent interface
- Displaying maps
- Obtaining browser/device GPS
- Maintaining short-lived local runtime information
- Performing geographic calculations that do not require server data
- Performing dead reckoning
- Displaying trip progress
- Displaying POIs
- Displaying stop information
- Displaying imagery
- Presenting child-friendly travel-time comparisons
- Sending and receiving persistent application state through the API
- Providing appropriate behavior during temporary loss of connectivity

The client must not contain private API credentials.

### Server

The server is responsible for:

- Authentication integration
- Parent/child authorization
- Trip persistence
- Trip creation and editing
- Runtime trip-state persistence
- Choice persistence and communication
- Discovery persistence
- Routing-provider access
- Route caching
- Serving application data through an API
- Validating mutations
- Managing persistent data
- Providing a stable boundary between the client and external services

The server does not need to perform every geographic calculation. Work should remain on the client when doing so is simpler and does not expose private information or credentials.

---

## 5. Authentication and Authorization

Van Explorer requires two permission levels:

- **Parent**
- **Child**

There is no requirement for a larger role hierarchy.

Authentication should preferably be compatible with common authentication infrastructure rather than requiring Van Explorer to invent a completely separate identity system.

The application should support either:

- Its own simple account authentication, or
- Integration with an external authentication layer such as Authelia or Authentik

The application should not require one particular authentication product.

Authentication establishes identity.

Authorization establishes whether the authenticated user is a parent or child and what that user may do.

### Parent

A parent may:

- Create trips
- Edit trips
- Save trips
- Manage trip content
- Manage stops
- Manage POIs
- Manage choices
- Manage trip settings
- Manage active-trip state where appropriate
- View child choices
- Respond to child choices

### Child

A child may:

- View the active trip
- Explore the map
- View stops
- View POIs
- View imagery
- View discoveries
- Make parent-approved choices
- See relevant feedback about choices

A child cannot directly modify the trip definition.

---

## 6. Persistent Data Model

The database should distinguish three broad classes of persistent information.

### 6.1 Trip definition

Trip definition describes what the parent has planned and configured.

It includes:

- Trip
- Legs
- Stops
- POIs
- Choice groups
- Choices
- Child-facing content
- Images and image references
- Time references
- Planned route information where appropriate

The trip definition is editable.

It is not an immutable plan.

### 6.2 Trip runtime state

Runtime state describes what is happening during a particular journey.

It may include:

- Active trip
- Current leg
- Current stop
- Current route
- Route version
- Last known GPS position
- Last valid GPS timestamp
- Current route progress
- Child choices
- Choice response state
- Discoveries
- Actual itinerary changes
- Other persistent information needed to recover the active trip after interruption

Runtime state is associated with a particular trip journey rather than being confused with the reusable trip definition.

### 6.3 Account/application data

This includes:

- User accounts or external identity references
- Parent/child roles
- Trip ownership
- Trip sharing or access
- Other application-level metadata

---

## 7. Trip Definition vs. Active Trip

A reusable trip definition and a particular journey using that definition are separate concepts.

For example:

```text
Saved Trip
"The Great Atlantic Adventure"
        |
        +-- Legs
        +-- Stops
        +-- POIs
        +-- Choices
        +-- Content

Trip Run
"The Great Atlantic Adventure — 2026-08-30"
        |
        +-- current position
        +-- current route
        +-- current progress
        +-- choices
        +-- discoveries
        +-- itinerary changes
```

This distinction allows a parent to change what is happening on the current trip without destroying the underlying reusable trip.

It also allows the same saved trip to be used again.

---

## 8. Trip Changes During Travel

The real world does not necessarily follow the original itinerary.

Van Explorer must support meaningful changes during a trip.

Examples include:

- An unexpected breakdown
- A long delay
- A missed stop
- A new overnight stop
- A substantially different highway route
- A stop being abandoned
- A planned stop being replaced
- A new destination being added

A short excursion does not necessarily constitute an itinerary change.

For example, stopping for gas does not normally mean the trip should acquire a new route.

A substantial change in the journey may cause the active route and runtime itinerary to change.

The original saved trip definition should remain recoverable unless the parent explicitly edits it.

---

## 9. Child Choices

Choices are persistent application state, not temporary UI selections.

A child selecting an option must result in a server-side state change.

The selection should survive:

- Browser refresh
- Accidental navigation
- Device interruption
- Temporary connectivity loss
- Reopening the application

A choice should have enough state to distinguish at least:

- Available
- Selected
- Responded to, where applicable

The parent should be able to see a child's selection.

Parent response is desirable but is not required for the basic choice mechanism to function.

Choice state belongs to the active trip/run rather than permanently modifying the underlying choice definition.

A parent may later change the available choices without rewriting historical choice selections.

---

## 10. POIs and Stops

POIs and Stops remain deliberately distinct.

### Stop

A Stop represents a meaningful place in the family's journey.

Examples:

- Lunch
- Overnight location
- Planned activity
- Major destination
- Break

A stop may contain choices.

### POI

A POI is something interesting for children to notice, investigate, or learn about while traveling.

A POI does not imply that the family is stopping.

Examples:

- Historic site
- Weird roadside attraction
- Natural landmark
- Highway-visible landmark
- Interesting building
- Child-interest location
- Family-history location

POIs exist primarily to make travel interesting and provide geographic context.

A POI may be discovered or displayed without ever becoming a stop.

On the child map every POI on the current leg always shows a marker (a generic mystery marker until discovered, a star once discovered), regardless of distance; distance (`unlock_radius_m`) gates only the tap-to-discover action, which reveals the POI's name and details.

---

## 11. Imagery

POIs and stops may have associated imagery.

Images should be represented as persistent content or references to persistent content rather than being embedded directly into every trip record.

The architecture should leave room for:

- Uploaded images
- Externally hosted images where appropriate
- Generated thumbnails
- Multiple images per location

The initial implementation should use the simplest reliable storage mechanism available in the selected deployment.

---

## 12. GPS and Location

The browser/device provides the vehicle's geographic position.

Van Explorer does not require navigation-level GPS accuracy.

The application should tolerate:

- Lower-accuracy location sources
- Temporary GPS outages
- Stale fixes
- Temporary location-service errors

The application needs enough accuracy to determine the approximate geographic area or town in which the vehicle is traveling.

### GPS loss

A temporary loss of GPS must not immediately discard the current position.

The client keeps the last known position.

When a valid recent GPS fix exists and a recent speed estimate is available, the client may continue using dead reckoning.

Dead reckoning should continue to use the most recently known route and estimated speed.

When GPS resumes, the application should reconcile the dead-reckoned position with the new valid fix.

A temporary GPS outage should not disable unrelated application functionality.

When dead reckoning cannot run (e.g. no recent speed estimate, or the cap below is reached), the client shows "Waiting for GPS".

Demo Mode is manual only; it is never entered automatically on GPS loss.

---

## 13. Dead Reckoning

Dead reckoning is a normal part of Van Explorer's location behavior.

The client may estimate movement along the current route using:

- Last valid GPS position
- Recent movement history
- Estimated speed
- Route geometry
- Elapsed time since the last valid fix

Dead reckoning is intended to bridge temporary GPS loss, not replace GPS indefinitely.

The application should retain the last useful position for a limited period even when GPS is unavailable.

Dead reckoning is used only when a recent speed estimate exists, is capped at 300 s, and estimated positions never unlock discoveries.

---

## 14. Routing

Google Maps Platform is the initial routing provider.

Routing access belongs behind a server-side route service.

The browser must not contain the Google routing API credential.

Conceptually:

```text
Client
  |
  v
Van Explorer API
  |
  v
RouteService
  |
  v
Google Routes API
```

The routing implementation should request only the information Van Explorer actually needs, including:

- Route geometry
- Distance
- Duration

Traffic-aware routing is not required.

The initial routing mode should use ordinary driving routing without traffic-aware routing.

Routing requests should be minimized and cached where practical.

---

## 15. Route Updating

The application distinguishes:

### Planned route

The route associated with the saved trip definition.

### Current route

The route currently being used to describe the vehicle's journey toward the relevant destination.

A substantial deviation from the planned route may cause the current route to be recalculated.

A minor excursion should not automatically replace the route.

Examples of minor excursions:

- Gas station
- Rest area
- Brief food stop
- Short local detour

Examples of substantial deviations:

- Choosing a different highway for a significant portion of the journey
- Missing the planned route and continuing on another major route
- Changing the destination
- Adding an unplanned overnight stop

The exact route-replacement heuristic remains an implementation decision.

---

## 16. Routing Failure

If the routing service becomes unavailable:

- The most recent usable route should remain available.
- The application should continue using that route for position tracking and display.
- The application should not repeatedly discard the route because a refresh failed.
- A successful routing request may replace the cached route later.

Routing failure should not prevent the child interface from continuing to display already-known trip information.

---

## 17. Travel Time

The route provider supplies estimated travel duration.

Van Explorer presents that information but does not independently calculate normal ETA.

Raw travel time remains the primary kid-facing measure.

Examples:

```text
57 minutes
≈ 2 Blueys
```

or:

```text
1 hr 40 min
≈ 1 movie
```

The time-reference catalog should remain configurable data rather than application code.

---

## 18. Offline Boundary

Van Explorer is not required to provide complete offline functionality.

The application should instead define a practical offline boundary.

When the network disappears temporarily, the client should retain enough local state to continue:

- Displaying the application shell
- Displaying already-loaded trip information
- Displaying the most recently known route
- Displaying the last known location
- Continuing dead reckoning for the supported GPS-loss interval
- Displaying already-loaded POI and stop information
- Preserving locally pending state until it can be synchronized

Server-dependent operations cannot be guaranteed while disconnected.

Examples include:

- Fetching a new route
- Loading data not previously cached
- Synchronizing a new parent edit
- Delivering a new choice response

The client should reconcile pending state when connectivity returns.

Offline map tiles are not currently a requirement.

---

## 19. Connectivity in the Van

The van network is expected to remain available during normal travel.

The current travel configuration provides Internet connectivity through a phone connected to the van router.

Because this connection ultimately uses mobile data, child devices should not be allowed to consume large amounts of bandwidth unnecessarily.

Van Explorer should therefore avoid unnecessary large downloads.

In particular:

- Route requests should be infrequent.
- Images should be appropriately sized.
- Already-loaded assets should be reused.
- The child interface should not continuously download large resources.
- Repeated refreshes should not cause unnecessary full-trip downloads.

Bandwidth efficiency is a product requirement, not merely a van-server concern.

Map tiles come from the configured OSM tile URL, honouring the OSM tile usage policy: attribution, HTTP caching, and no bulk/offline tile download.

---

## 20. Caching and Development

Production caching must not make normal development dependent on clearing browser history or manually purging caches.

Development and production should have distinct caching behavior.

Development should prioritize predictable immediate updates.

Production should provide reliable caching of stable assets while allowing new application versions to become available without requiring users to manually clear browser data.

The service-worker strategy should therefore be revised as part of the v2 implementation.

---

## 21. Parent Trip Creation and Editing

The parent interface is a first-class part of v2.

Parents should no longer need to construct the application's complete trip definition by manually editing JSON.

The parent interface should eventually allow creation and editing of:

- Trips
- Legs
- Stops
- POIs
- Choice groups
- Choices
- Child-facing content
- Images
- Time references
- Relevant route information

The UI should manipulate the same underlying data model used by the child interface.

JSON may remain useful as an import/export or development format, but it should no longer be the primary authoring interface.

---

## 22. Saved Trips

Parents should be able to maintain multiple saved trips.

A saved trip is reusable planning data.

An active trip/run is a particular use of that saved trip.

This permits:

- Reusing a trip
- Copying a trip
- Editing a future trip without changing a current trip
- Maintaining multiple unrelated trips
- Eventually sharing trips with other users

At most one run is active at a time; starting a new run ends any existing active/paused run.

---

## 23. Database

A database is appropriate for v2 because Van Explorer now has persistent relational concepts including:

- Users
- Roles
- Trips
- Legs
- Stops
- POIs
- Choices
- Active trip runs
- Choice state
- Discovery state
- Route state
- Ownership/access relationships

A relational database is the natural initial direction because these entities have explicit relationships and persistent state.

The application should not make the database engine part of the client architecture.

---

## 24. API Boundary

The client should communicate with the server through a defined API.

Initial API responsibilities should include:

```text
Authentication / session
Trips
Stops
Legs
POIs
Choices
Trip runs
Runtime state
Route requests
```

The API should distinguish reads from mutations.

Examples:

```text
GET    /api/trips
GET    /api/trips/:id
POST   /api/trips
PATCH  /api/trips/:id

GET    /api/trips/:id/pois
POST   /api/trips/:id/pois
PATCH  /api/pois/:id

GET    /api/runs/:id
PATCH  /api/runs/:id

POST   /api/runs/:id/choices/:choiceId
POST   /api/runs/:id/route
```

These paths are conceptual rather than a final API contract.

---

## 25. External Services

External services should remain behind replaceable application interfaces.

Initial external integrations may include:

- Authentication provider
- Google Routes API
- Image storage/provider

The child-facing application should not directly depend on the implementation details of these providers.

---

## 26. Security

Private credentials must remain server-side.

In particular:

- Google API keys used for server-side routing must not be shipped to the browser.
- Authentication credentials must not be embedded in trip data.
- Parent-only mutations must be enforced server-side.
- Child restrictions must not depend solely on hiding UI controls.
- Parent-only fragments of the API must be enforced server-side. This is a single-family, trusted-homelab deployment: reads of trips, the active run, and its images are shared by all authenticated family members. Multi-family sharing remains future work (§22).

---

## 27. Technology Direction

The existing client technology remains appropriate:

- HTML
- CSS
- Vanilla JavaScript
- Leaflet

A frontend framework is not currently required.

The server technology was selected based on:

- Simplicity
- Resource requirements
- Maintainability
- Authentication integration
- Database support
- Ease of deployment
- Suitability for both ordinary hosting and the author's constrained van hardware

The server does not need to be artificially small. It does need to be proportionate to the application's actual requirements.

---

## 28. Architectural Goals

The v2 architecture should provide:

- Persistent trips
- GUI trip creation/editing
- Persistent child choices
- Parent visibility of choices
- Recoverable active-trip state
- Dynamic route updates
- Route persistence during routing outages
- Dead reckoning during temporary GPS loss
- Server-side routing credentials
- Practical offline behavior
- Production caching that does not interfere with development
- Parent/child permissions
- Multiple saved trips
- A deployment model suitable for both personal and public use
- No required WireGuard connection
- No required van server
- $0 recurring operating cost where practical
- Room for future parent features without redesigning the core data model

---

## 29. Explicit Non-Goals

Van Explorer is not intended to become:

- A turn-by-turn navigation system
- A replacement for Google Maps or Apple Maps
- A general trip-planning service
- A restaurant-discovery service
- A live traffic service
- A genealogy database
- A general educational platform
- An unrestricted child web browser
- A native mobile application unless a future requirement establishes a reason
- A sophisticated offline mapping platform

Gamification beyond the existing discovery concept remains optional future work.

---

## 30. Current Architectural State

The existing static Cloudflare Pages implementation is the working v1 baseline.

It remains useful and is preserved independently through its Git tag.

V2 is a new architectural direction rather than a requirement to make the existing implementation conform to the new architecture immediately.

The first v2 implementation work should establish the server, database, persistent data model, and API boundaries before progressively moving existing client functionality onto them.
