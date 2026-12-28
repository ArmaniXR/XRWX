# XRWX 2.2 · Sky Viewer

A green, aviation-inspired HUD for mobile cameras, desktop exploration and WebXR. Based on Armani Cassel’s 2024 XRWX project.

[Open the viewer](https://xrwx.onrender.com/) · [On-device cloud scan](https://xrwx.onrender.com/?view=scan) · [Load live KSHV observations](https://xrwx.onrender.com/?station=KSHV)

## First look

The viewer shows a five-second countdown over a labeled Shreveport demo, then requests your location. If the browser already has permission it can proceed immediately after the countdown. XRWX sends a snapshot of your coordinates to its weather server for the nearest available observation, forecast and alerts. Tap **Live here** to start early or update your position after moving. Tap **Skip** to stay in the demo.

Select the station name for manual ICAO lookup. If location access fails, the station picker opens automatically. With a station selected, forecasts, warnings and satellite imagery use the airport's position. A direct station link or a [demo link](https://xrwx.onrender.com/?view=demo) bypasses the countdown.

Choose **Start camera** for the rear lens and motion sensors. The horizon is gravity-referenced to the displayed screen orientation, including either landscape direction. Yaw smoothing is independent of pitch and roll. The countdown pauses during camera setup and while the app is in the background. If a permission is unavailable, select a station or drag the view. Tap the heading for sensor controls, field of view and true-north alignment. A browser compass can use magnetic north. Set true north manually when precision matters.

| Control | What it shows |
| --- | --- |
| Live here | A single tap retrieves an observer position, METAR, forecast and alerts. If location permission fails, manual station selection stays available. |
| Sim | Generates cloud decks at reported heights in A-Frame. Enabled initially for the sample, optional over live weather and camera. Tap Clouds separately to show or hide height labels. |
| Heading | Tap to align north and toggle the zero-elevation ring. Sixteen sectors span the horizon. Looking above or below it moves the band offscreen. |
| Book | Ten illustrated cloud genera with daylight, dusk and night views, comparison pairs and an altitude ruler for station layers. |
| Fronts | Current WPC analysis around the selected point, even in the demo. Tap the status to reopen the map. Select a boundary in the list to highlight its bearing span and nearest point on the horizon. In manual mode, use **Look toward** to turn the sky. |
| Wind | Surface particles fade above the horizon. Tap the dial to see the components along and across your current heading. The vane points downwind with barbs at the source. No assumed flow for VRB or calm. |
| Clouds | Symbols show reported coverage and airport base height. With Scan off, tap the sky to select a deck. |
| Scan | In camera mode the Scan switch replaces Sim. Aim at the sky or tap a specific cloud to inspect the image on your device. |
| Alerts | Active NWS alerts at the selected point. Open the banner for severity, instructions and a north-up outline where supplied. The demo can display a clearly marked simulated area. |
| GOES | Latest available NOAA NESDIS East/West GeoColor image, even in demo mode. Tap its status for the north-up map, opacity and projection altitude. |
| Measure | Horizontal range in miles or km, using the selected base divided by the tangent of elevation. The green one-mile reference cylinder reaches the selected base in 3D. Tap the reticle to freeze or release the range estimate. Below 2° the estimate is hidden. |
| Forecast | Interactive hourly temperature, precipitation probability and sky cover in local 24-hour time. Tap an hour to inspect it. |
| Temperature | Observation, dew point, visibility, altimeter, reporting station and raw METAR when available. |

## On-device daylight scan

Open [Cloud scan](https://xrwx.onrender.com/?view=scan) to bypass the automatic location request. Tap **Start camera** or try the sample illustration. In the main viewer, starting the camera also starts Scan. The green corners mark the square being analyzed. Tap any visible cloud to sample that spot, or tap the reading to inspect the center. A held crop lets you compare the original with the green mask. Use the guide to compare possible shapes visually. Close the panel to resume.

The center label describes the target. The percentage is the fraction of cloud-like pixels across the surrounding square. For example, a blue center can have clouds along the edges. A single view cannot give whole-sky coverage, a reliable genus or a measured cloud base. Station layers appear separately. The scanner withholds estimates in many dark, clipped or obstructed views. Haze, white objects, thin clouds, camera processing and strong light can still cause errors.

Analysis uses a 128 × 128 crop of the source video, including compensation for screen cropping. It compares red and blue levels with local brightness, contrast and edge direction. The HUD, simulated clouds and satellite pixels never enter the sample. Analysis runs at up to two automatic samples per second and slows when readback is expensive. Opening a panel pauses sampling. Turning off the camera or hiding the page stops the stream. Enabling Sim, Measure or GOES pauses Scan.

The browser needs the site assets to load. Once loaded, the camera analysis runs locally with no inference API, model download, saved frames or image uploads. Tapped pixels are held in memory only for the inspection panel. Weather feeds and location access are separate. The normal homepage still requests location after the countdown.

## A-Frame scene and mobile performance

The embedded scene uses [A-Frame 1.8.0](https://aframe.io/docs/1.8.0/introduction/installation.html), loaded from the official CDN with a pinned jsDelivr fallback. The camera uses the same roll, pitch and heading as the instrument layer. Only the ground portion of the existing meadow illustration is sampled in the 3D demo. No live camera frame goes into the scene. If A-Frame or WebGL is unavailable, 2D instruments continue with an illustrated demo, and supported devices retain basic WebXR.

Simulation uses a seeded texture atlas and spatially distributed cloud patches in a single mesh. Positions, lighting and wind-driven drift are illustrative. A clear report, missing height or vertical visibility contributes no generated deck. Camera startup switches generated clouds off so users can opt in explicitly. The reference cylinder and the sky use the same scale. One scene unit represents one kilometre inline, converted to metres in XR.

Touch and lower-power devices use smaller textures and a capped 1,000-pixel 3D viewport on the long side. Idle frames skip rendering. Sustained slowdown reduces quality and drift cadence. Turning Sim off releases generated cloud resources. Motion preferences can pause drift and wind particles.

## Headsets

Open the HTTPS site in the headset browser, choose a location and select the headset icon. Check the session types reported by that browser.

- **Meta Quest** offers a passthrough view where the browser exposes immersive AR, plus a synthetic sky in immersive VR.
- **Apple Vision Pro M2 and M5** target Safari’s windowed view and immersive VR. The VR scene is synthetic. Safari’s WebXR support does not expose the real sky in immersive AR. The scan is a phone-camera feature.

Face a known true north at eye level before entering opaque VR. Keep facing that way, then select once with a controller trigger or pinch to establish north. WebXR uses a local reference frame. Select again to open the layers and guide. Point or look at a button and select it. Use **Realign** after turning the reference frame, or **Exit** to return. Stereo projection, recentering, controller and pinch input have automated coverage. Physical headset checks remain on the field checklist.

## Surface analysis and cloud identification

The [WPC coded surface analysis](https://www.wpc.ncep.noaa.gov/html/read_coded_bull_hrtxt.html) is checked every ten minutes while enabled. The map is north-up and uses an observer-centered azimuthal equidistant projection. Lines within 2,000 km are ranked by the closest projected segment. H and L labels include pressure in hPa. The time on the map is analysis time in UTC. Older analyses drop out at six hours. Coarse coordinates, timing and changes since analysis limit precision. TROF can represent several types of boundaries. The viewer gives no motion, arrival time or visual detection of a front.

The mini guide uses original illustrations and descriptions inspired by [shrimbly’s Cloud Field Guide](https://github.com/shrimbly/cloud-field-guide) and Cloud Lab by Lovis Odin. It uses [WMO temperate levels](https://cloudatlas.wmo.int/en/some-useful-concepts-levels.html) and credits the source in the app. The larger project’s media and rendering engine are not bundled. The headset includes the illustrated day view of all ten genera.

## Interpretation and privacy

- METAR CB and TCU identify reported types. Other layer names group base heights approximately for midlatitudes. The partial circles summarize coverage categories. Reference dots show elevation at a one-mile radius. Neither the dots nor the illustrative sky locate actual clouds.
- The experimental camera scan estimates daylight appearance. Treat guide suggestions as visual comparisons.
- GOES imagery is sampled at roughly kilometer scale and projected onto a flat plane at the selected cloud base, a manual height or a 5 km assumption. Satellite parallax, scan delay, surface features, camera optics and orientation errors all affect the match. Scan time is shown when available.
- Foreground weather updates run every 90 seconds. GOES refreshes every 10 minutes when enabled. This independent viewer cannot replace official warnings or flight products. Do not use for navigation or safety decisions.
- Coordinates are sent in URL queries rounded to four decimal places. The application uses short-lived in-memory caches. Hosting providers may log requests. NWS receives the point, AviationWeather receives station IDs, and NOAA receives an approximate satellite bounding box. Only units, horizon preference and lens angle are stored locally.

## Run and deploy

Use Node 22. Run `npm test` and `npm start`. There are no server package dependencies or build tools. The client downloads the pinned A-Frame runtime over HTTPS. Open http://localhost:3000 on the same machine. Use HTTPS on phones and headsets. Render can use `npm install` and `node server.js`, with its supplied PORT. Set WEATHER_USER_AGENT to an identifying contact if desired.

- `/api/fronts` serves a shared NOAA WPC analysis without sending any location data.
- `/api/health` returns the release version.
- `/api/weather?station=KSHV` or `/api/weather?lat=32.4473&lon=-93.8244` combines observations, forecast and active alerts. A feed failure is indicated separately.
- `/api/metar?stationId=KSHV` retains the original JSON interface.
- `/api/goes?lat=32.4473&lon=-93.8244` returns the map PNG and projection metadata.

See [AviationWeather](https://aviationweather.gov/data/api/), [NWS](https://www.weather.gov/documentation/services-web-api), [NOAA NESDIS GeoColor](https://satellitemaps.nesdis.noaa.gov/arcgis/rest/services/MERGEDGC_Last_24hr/ImageServer) and the [WebXR specification](https://www.w3.org/TR/webxr/).
