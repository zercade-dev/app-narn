Free-tier AI reviews now keep going when one free model is briefly too busy to answer.

- When a free model reports high demand, the review moves to another free model that can take it.
- If no other free model is available, narn waits a few seconds and tries again before giving up.
- Only the items that were turned away are sent again; anything already reviewed is kept.
- A busy model is set aside for about a minute, not for the rest of the day.
