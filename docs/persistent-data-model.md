# Van Explorer — Persistent Data Model

### `Trip`

```text
TripVan Explorer — Persistent Data Model
├── id
├── name
├── start
├── destination
└── legs[]
```

Where `start` and `destination` are references to Stops.

The ordered `legs[]` collection establishes leg order; there is no `order` field on Leg. That follows the explicit ownership decision.

### `Leg`

```text
Leg
├── id
├── startStopId
├── endStopId
├── plannedRoute
└── poiIds[]
```

`plannedRoute` contains the parent's route information/geometry where supplied.

Runtime route information does **not** belong here permanently.

### `Stop`

```text
Stop
├── id
├── name
├── type
├── location
├── hotel
├── plannedArrival
├── hopedForDeparture
├── description
├── photos[]
├── funFacts[]
├── activities[]
└── choiceGroups[]
```

The existing document deliberately makes most Stop content optional.

One important distinction: the product document says "planned duration of stay," while the Data Model says "hoped-for departure."

I would **not invent a second field** to resolve that. For V1, `hopedForDeparture` is the canonical field because that is what the current data model actually specifies.

### `PointOfInterest`

```text
PointOfInterest
├── id
├── name
├── location
├── category
├── description
├── funFacts[]
├── historicalInformation
├── familyConnection
├── photos[]
├── activities[]
├── thingsToLookFor[]
└── highwayVisibility
```

All content fields except the identity/location/category/importance information are optional.

This preserves the explicit principle that a minor POI can be very small while a significant destination can contain much richer information.

### Choices

```text
ChoiceGroup
├── id
├── title
└── choices[]

Choice
├── id
├── name
├── location
├── description
├── foodType
├── atmosphere
├── childRelevantFeatures[]
├── parentProvidedTradeoffs[]
├── photo
└── parentNotes
```

A `ChoiceGroup` is two decisions; its `choices[]` are the mutually selectable options.

No price field is necessary for V1.

### Location

We don't need a giant reusable `Location` object just because multiple things have coordinates.

A simple value object is enough:

```text
Location
├── latitude
└── longitude
```

That keeps the model boring.

---
## Details
## 1. Stop types and POI categories

These can be locked directly from the current sources.

**Stop type:**

```text
destination
overnight
break
planned_stop
optional_stop
```

**POI category:**

```text
historical_site
historic_building
genealogical_family
natural_landmark
roadside_attraction
child_interest
food
highway_visible
other
```

The exact machine-readable spelling isn't dictated by the documents, but these correspond one-to-one with the canonical categories. I would use stable enum values like the above rather than storing arbitrary category strings.

---

## 2. Runtime state

This is where we need to be particularly disciplined.

Runtime state should be separate from persistent trip data, as explicitly required by the architecture.

Conceptually:

```text
RuntimeState
├── gps
│   ├── latitude
│   ├── longitude
│   ├── accuracy
│   └── timestamp
│
├── route
│   ├── geometry
│   ├── distanceRemaining
│   └── durationRemaining
│
├── geographicContext
│   ├── town
│   ├── county
│   └── state
│
└── progress
    ├── currentLeg
    ├── nextStop
    ├── distanceTraveled
    ├── durationTraveled
    └── arrivalState
```

The exact calculations remain implementation work.

Critically, **we don't persist `RuntimeState` as trip data**.

---

## 3. Child-friendly time configuration

This is simple enough to lock now:

```text
TimeReference
├── id
├── name
└── durationSeconds
```

Example:

```json
{
  "id": "bluey",
  "name": "Bluey",
  "durationSeconds": 480
}
```

The canonical source explicitly requires a configurable dictionary rather than hard-coding these values into application logic.

The conversion logic itself stays outside the data model.

---

## 4. Discovery state

This is the one place where the existing documents intentionally leave some implementation details open.

For V1, we only need enough state to satisfy the product requirement that basic discovery/achievement progress be recorded.

Therefore:

```text
DiscoveryState
├── poiId
├── discovered
└── discoveredAt
```

That's enough.

No XP.

No badges.

No collection system.

No child profiles.

No elaborate achievement taxonomy.

The checklist's "Achievements — V2" should therefore be interpreted as referring to the **elaborate reward system**, not the basic discovery state required by V1.

---

# 5. Serialization

For V1, JSON is the obvious fit and is already anticipated by the checklist.

The persistent trip should be one document with a structure approximately like:

```text
{
  version,
  trip,
  stops,
  pois,
  timeReferences
}
```

The important architectural point is that the Trip's `legs[]` contain IDs referencing the Stops and POIs rather than embedding enormous nested structures.

That gives us:

- stable IDs

- explicit relationships

- straightforward validation

- easy loading

- no database requirement

- easy hand-authoring of initial trip data


It also avoids duplicating Stop objects when a Stop is referenced by the end of one Leg and start of another.

I would **not add a database at this point**.

---

# 6. External interfaces

These are the only service boundaries we need to establish before implementation.

### `RouteService`

Conceptually:

```text
getRoute(origin, destination, options?)
    → RouteResult
```

`RouteResult` provides:

```text
RouteResult
├── geometry
├── distance
└── duration
```

This directly reflects the canonical routing contract.

The implementation will initially be Google Routes API behind this interface.

### `GeolocationService`

Conceptually:

```text
watchPosition()
    → Position updates
```

A position contains:

```text
latitude
longitude
accuracy
timestamp
```

The browser's geolocation API is the initial implementation.

### Geographic-context service

We need a boundary for:

```text
getGeographicContext(latitude, longitude)
    → town / county / state
```

The canonical model deliberately leaves the specific service undecided.

That's fine. **The interface can be defined now; choosing the provider can happen when implementing that bounded task.**

---

# 7. Validation

We can keep V1 validation deliberately boring.

### Required identifiers

Every persistent entity gets a unique string `id`.

### Required fields

**Trip**

- `id`

- `name`

- `start`

- `destination`

- `legs`


**Leg**

- `id`

- `startStopId`

- `endStopId`

- `poiIds`


**Stop**

- `id`

- `name`

- `type`

- `location`


**POI**

- `id`

- `name`

- `location`

- `category`

- `importance`


**ChoiceGroup**

- `id`

- `title`

- at least one Choice


**Choice**

- `id`

- `name`


**TimeReference**

- `id`

- `name`

- positive duration


Everything else is optional.

### Relationship validation

The loader should reject:

- duplicate IDs

- references to nonexistent Stops

- references to nonexistent POIs

- nonexistent Trip start/destination

- malformed coordinates

- invalid enum values

- malformed legs

- empty required collections where prohibited


It should **not** reject missing optional child-facing content.

That distinction matters because the canonical model explicitly permits sparse POIs.

---