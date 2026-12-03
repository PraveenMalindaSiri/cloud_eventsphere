# Current weather enrichment

Catalogue owns `GET /api/v1/catalogue/events/{eventId}/weather`. It validates a UUID, reads its own published-event repository and keeps the existing list/detail DTOs unchanged. Invalid IDs or query parameters return 400; missing and draft events share 404. This optional request is independent of capacity, booking, issuance and staff entry.

The exact synthetic labels Harbour Hall, Lantern Studio, Greenway Pavilion, Forum Room, Observatory Theatre and Foundry Courtyard all map to **Colombo demonstration location**, latitude 6.9271, longitude 79.8612. These are demonstration coordinates, not verified addresses. Organiser demonstrations can reuse these labels; other venue text returns 200 `{eventId,status:"unavailable",weather:null}` without an external call. This reports current conditions, never a forecast for the event date.

The only provider request is HTTPS GET `https://api.open-meteo.com/v1/forecast`, with `latitude=6.9271`, `longitude=79.8612`, `current=temperature_2m,weather_code`, `temperature_unit=celsius`, `timeformat=unixtime`, `timezone=UTC`. No keys, application headers, identity, event ID or user input are forwarded. Redirects are not followed; normal TLS verification remains enabled. There is no runtime endpoint override.

The adapter accepts JSON with zero UTC offset, `current_units.time="unixtime"`, `temperature_2m="°C"`, `weather_code="wmo code"`, finite numeric temperature, a documented WMO code (including 97 in the current documentation), and an integer Unix timestamp within years 1970–9999. It converts provider seconds to canonical UTC, retaining the provider's reported time. It selects three fields rather than relaying the response. See the [official parameter and response documentation](https://open-meteo.com/en/docs).

The total provider deadline is 2000 ms, including body reads; the body limit is 65536 bytes. Non-JSON, malformed/truncated/oversized data, invalid units/time/code, redirects, 429, other non-200 statuses, cancellation and transport errors produce the normal safe Catalogue 503 envelope. There are no retries or Retry-After sleeps. A process holds at most one successful location value for 60 seconds and one coalesced in-flight call. Failure is not cached, and expired success is never served. This bounded pilot cache is not a distributed rate limiter.

The event-detail panel has loading, available, unmapped and retry states; navigation aborts obsolete browser requests and ignores late results. It displays Celsius, WMO code, provider-reported UTC time, attribution and licence. Booking, ticket lookup and entry have no weather input or dependency. Browser weather requests omit credentials and have a five-second deadline.

Provider terms checked 2026-12-03 permit educational non-commercial use. The free API limits are below 10000 calls/day, 5000/hour and 600/minute, with no availability guarantee. This pilot uses a very small live-check budget; reassess terms and volume before broader use. [Terms](https://open-meteo.com/en/terms). The free pricing page also lists 300000 calls/month; paid subscriptions use a separate keyed customer endpoint, which this implementation does not use. [Pricing](https://open-meteo.com/en/pricing).

Data is attributed to [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). EventSphere selects fields and formats time; the UI discloses that transformation.

`npm run test:weather` uses injected responses and a loopback HTTP fixture. It never contacts Open-Meteo and is failure-handling evidence, not an instructor-approved mock or evidence of deployed provider availability. Actual provider and deployed results are separately reported in the Phase 7C completion report. No new infrastructure, API key, VPC/NAT, KMS key, database, service, geocoding or map is required.

Run `npm run check:weather` for **one actual external request** through the native adapter, with the same deadline and validation. It requires internet access, returns nonzero on failure, never calls AWS and does not retry. Use it sparingly; it is intentionally excluded from the offline check.
