# Interview questions about TransitPulse YYC

These are the questions I expect an interviewer to ask about this project, with short, simple answers. Each answer points to the code where it happens, so I can open the file and show it.

## The big picture

**1. What does the project do, in one or two sentences?**
It tracks every Calgary Transit bus in real time. It compares the live data with the timetable to find ghost buses (scheduled trips with no bus), and it keeps a history so it can say how reliable each route is at each hour.

**2. Why did you build it?**
Ghost buses are a real problem for riders: the app says a bus is coming, and it never shows up. The City publishes open data that can answer "is this a real bus?", but no one shows it to riders. It was also a good way to practise real-time systems with messy real data, not a tutorial dataset.

**3. Walk me through the architecture.**
A worker downloads the feeds every 30 seconds, decodes them, runs the ghost check, saves the newest snapshot in Redis and publishes a message. The API server listens for that message and pushes the new data to browsers with Socket.IO. History goes into Postgres, and the reliability and "my stop" pages read it through a REST API. There is a Mermaid diagram in the README.

**4. Why is the worker separate from the API server?**
They do different jobs. The worker does slow, scheduled work (downloading, decoding, writing history). The server answers users. If the worker crashes, the site stays up and shows the last data. I could also run several API servers, and Redis pub/sub would keep them all up to date.

## Data

**5. What is GTFS and GTFS-Realtime?**
GTFS is the standard format for transit timetables: a zip of CSV files (routes, trips, stops, stop times). GTFS-Realtime is the live part: vehicle positions, trip updates (predicted arrival times) and alerts. It is sent as Protocol Buffers, a compact binary format, so you need the schema to decode it.

**6. What problems did you find in the real data?**

- Most predictions were exactly 24 hours too late, so I wrote `fixDayShift` to correct them.
- At a trip's first stop the departure time is just "now", which made buses look 2 hours late, so I only use arrival times.
- There are no CTrain positions at all, so I skip trains in the ghost check.
- Buses have a trip ID but no route ID, so I look up the route in the timetable.
- Downloads are sometimes cut off at 64 KB, so the poller retries.

I found these by saving real feeds and studying them, not by trusting the specification.

**7. How do you know the 24-hour bug was a feed problem and not your bug?**
The times were off by exactly 86,400 seconds for almost every trip, while the feed's own timestamp was correct. A bug in my code would not land on exactly one day. After the fix, predicted delays matched where the buses really were on the map.

**8. How do you handle time zones?**
All times are stored as Unix seconds (UTC), which never change. I only convert to Calgary time for display and for the "by hour" grouping, with `America/Edmonton`: `Intl` in JavaScript and `AT TIME ZONE` in SQL. Timetable times can go past 24:00 (a 25:30 trip belongs to yesterday's service day), so each trip time is computed from the start of its service day.

## Ghost buses

**9. How do you decide a bus is a ghost?**
The trip must be on today's timetable, running right now, not cancelled, and have no bus reporting it for more than 5 minutes. Before calling it a ghost, I rule out other reasons: the bus is still finishing its previous trip, it lost its signal for a moment, or it finished a bit early. The rules are in `server/src/ghosts/detector.ts`.

**10. How do you avoid false alarms?**
Mainly with the grace periods and the "covered" rule, and by skipping the check when the feed itself is old (over 3 minutes). Without that last rule, a feed outage would turn every trip into a ghost at once. The detector also remembers earlier checks, so it knows how long a trip has been missing.

**11. Where do you draw a ghost bus on the map?**
Where the timetable says it should be. I find the two stops the bus should be between at this moment and place it in between, by how much of that time has passed. That is linear interpolation (`server/src/ghosts/position.ts`).

## Storage and performance

**12. Why both Redis and PostgreSQL?**
Redis holds the latest snapshot and does pub/sub. It is fast, the data is replaced every 30 seconds, and losing it is fine. Postgres holds things that must last and need queries: the timetable and the reliability history.

**13. What happens if the worker stops?**
The Redis keys expire after 5 minutes, so the app does not show old buses as if they were live. The health endpoint and the map say the data is old. The history just has a gap.

**14. How do you save the history without making duplicates?**
The same prediction appears in many polls. Each row has a primary key (service day, trip, stop), and I use `INSERT ... ON CONFLICT DO UPDATE`, an "upsert". The newest prediction wins. I send all rows in one query with `unnest`, so it is one round trip per poll, not hundreds.

**15. How do you calculate the reliability scores?**
With SQL in Postgres, not in JavaScript, because the database is good at grouping millions of rows. "On time" is 1 minute early to 5 minutes late. `GROUPING SETS` returns the per-hour numbers and the route total from one query. I also hide percentages when there are too few arrivals, because "100% on time" from 2 arrivals means nothing.

**16. How big does the data get?**
Each day adds a lot of arrival rows, so old history is deleted after 90 days, and the important columns have indexes (route + time, stop + time). The next step would be summarising old days into daily totals.

## Real time

**17. Why Socket.IO and not polling from the browser?**
The server knows the moment new data arrives, so it can push it. Thousands of browsers do not each have to ask every few seconds. Socket.IO also reconnects automatically and falls back if WebSockets are blocked. The "my stop" page does poll every 30 seconds, because it is per stop and simple REST is enough there.

**18. How does a browser that just opened the page get data straight away?**
On connect, the server sends the latest snapshot it has from Redis. The user does not wait up to 30 seconds for the next update.

**19. How did you keep the map fast with hundreds of buses?**
Each marker is wrapped in `React.memo`, and icons are reused, so when an update arrives React only redraws the buses whose data changed.

## Testing and quality

**20. How did you test it?**
There are about 180 tests with Vitest:

- Pure functions (decoding, ghost rules, merging arrivals) get unit tests with small, made-up inputs.
- Database code runs against a real test Postgres, not mocks, because SQL bugs only show up in a real database. Each test file uses its own schema, so the files can run in parallel.
- The React pages are tested with Testing Library, with a fake socket and a fake fetch passed in as props.

**21. Why pass fakes as props instead of mocking modules?**
It makes the dependency visible. `App` takes `connect` and `fetcher`, the real app uses the defaults, and tests pass fakes. No hidden magic, and the same idea works on the server (`createUpdateHandler({store, enricher, ...})`).

**22. What does CI check?**
On every push and pull request, GitHub Actions runs lint, the formatting check, the type check, all tests (with a throwaway Postgres service) and the web build. If any step fails, the change is not ready.

**23. How do you handle secrets?**
They live in `.env`, which is in `.gitignore`. `.env.example` lists every setting with safe placeholder values. CI uses its own throwaway password. Ports are bound to `127.0.0.1`, so the databases are not open to the network.

## Reflection

**24. What was the hardest part?**
Trusting the data. The code was straightforward once I knew what the feed really contained, but finding the 24-hour shift and the first-stop problem took real investigation: saving feeds, comparing with the timetable, and checking against the map.

**25. What would you do differently?**
I would save a day of raw feeds at the very start and study them before writing the history code. I would have found the data problems earlier, and I would not have had to clean bad rows out of the database later.

**26. What would you build next?**
Deploying it publicly, push notifications for my stop, a weekly ghost-bus report and drawing ghost buses along the real route shape. There is a longer list at the end of the README.

**27. How would it scale to every transit agency in Canada?**
Run one worker per agency (they are independent), add an agency ID to the tables, and partition the history table by date. The API servers already scale sideways because Redis pub/sub keeps them in sync.
