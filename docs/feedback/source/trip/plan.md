# Trip sharing

Send friends a link to your trip. They see the route, the dates, and what to pack, without installing anything.

## How links work

Each trip has one link. Turning sharing off breaks it, and turning it on again makes a new one.

Links never expire. The owner can see how many people opened one, but not who.

```question
Who can open a shared link?
* Anyone with the link | No sign-in, so it works in a group chat.
- Only people you invite | Safer, but everyone needs an account.
```

## What friends see

| Part | Shown | Notes |
| --- | --- | --- |
| Route | Yes | On a map they can zoom |
| Dates | Yes | In their own time zone |
| Packing list | Yes | Read only |
| Costs | No | The owner's business |

## Offline

Pages load once and then work without a signal:

- The map keeps the area around the route.
- The packing list keeps what you ticked.
  - Ticks stay on your own phone.

## The API

```ts
const link = await trips.share(trip.id)
link.url      // https://trails.example/t/8fk2
link.revoke()
```

## Not in this version

Editing a trip together, comments, and sharing a single day. We looked at comments first, and they need accounts.
