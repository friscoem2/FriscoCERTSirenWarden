# Composite radar

The siren map uses the same NOAA/NWS MRMS composite reflectivity product as the supplied Frisco weather project: `conus_cref_qcd` at `https://opengeo.ncep.noaa.gov/geoserver/conus/ows`. Only this radar product was transferred. The Open Meteo forecast, other map layers, login, reservations and reporting are unchanged.

The existing radar switch, timeline, playback speed and opacity controls remain. Radar requests begin when the panel is opened. History uses at most six timestamps advertised by the service, including time ranges; timestamps are never invented. If history is not advertised, the panel shows an untimed current image and disables playback. Enabled radar checks for updated metadata every five minutes while the page is visible and signed in.

## Request controls

* One padded viewport image, up to 1280 by 900 pixels, replaces a burst of map tiles. Requests wait for map movement to settle, with at least 1.5 seconds between loads for a layer. Small pans reuse the existing image.
* Playback loads a maximum of six images sequentially, then switches their opacity to animate the cached images. Hidden history frames do not fetch again during map movement. Moving the map pauses playback; switching radar off removes the layers and cancels their requests.
* The dedicated `/api/radar` route reuses the donor project's bounded cache and queue. It joins identical pending requests, allows two active upstream requests with 500 milliseconds between starts, uses ETag revalidation, and respects Retry After and service cooldowns for 403, 429 and 503 responses.
* Capabilities are cached for up to five minutes; timestamped images for up to one hour, subject to shorter upstream cache instructions. Cached fallback responses carry a stale flag, and the UI identifies cached or older imagery. Memory, body sizes and queue length are bounded.
* Only the fixed HTTPS NOAA endpoint, GetCapabilities and composite GetMap requests are accepted. Arbitrary URLs, other products, duplicate parameters, oversized images and redirects are rejected. No credentials or member records are handled by this route, and no new environment variables or dependencies are required.

The cache and queue are shared within each warm Vercel function instance. They are not a distributed service wide rate limit, so the controls reduce upstream traffic without guaranteeing that NOAA will never throttle or become unavailable. Forecast requests continue using their existing path.

Deploy the updated project to Vercel to enable the new API function. `node --test` includes radar cache, cooldown, request validation, viewport reuse, playback and API response checks. The donor project is retained only as a reference and is not modified.
