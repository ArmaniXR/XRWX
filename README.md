# XRWX 2.0 · Sky Viewer

A green, aviation-inspired HUD for mobile cameras, desktop exploration and WebXR. Based on Armani Cassel’s 2024 XRWX project.

[Open the viewer](https://xrwx.onrender.com/) · [Load live KSHV observations](https://xrwx.onrender.com/?station=KSHV)

## First look

The viewer opens on a labeled Shreveport demo with an illustrative generated sky, sample METAR and sample hourly forecast. The background without a camera is always illustrative. Select the location name for an ICAO station or GPS. A station chooses the airport as the forecast, warning and satellite point. With GPS, these layers use the observer’s location, with a separate nearby reporting station. GPS is a snapshot. Reselect it after moving.

Choose **Start camera** for the rear lens and motion sensors. In the demo this also requests nearby weather. If a permission is unavailable, select a station or drag the view. Tap the heading for sensor controls, field of view and true-north alignment. A browser compass can use magnetic north. Set true north manually when precision matters.

| Control | What it shows |
| --- | --- |
| Wind | Surface particles follow reported flow. The vane points downwind with barbs at the source. Tap the dial for details. No assumed flow for VRB or calm. |
| Clouds | Symbols show reported coverage and airport base height. Tap the sky to pick a deck or run a camera scan. |
| Alerts | Active NWS alerts at the selected point. Open the banner for severity, instructions and a north-up outline where supplied. The demo can display a clearly marked simulated area. |
| GOES | Latest available NOAA NESDIS East/West GeoColor image, even in demo mode. Tap its status for the north-up map, opacity and projection altitude. |
| Measure | Horizontal range in miles or km, using the selected base divided by the tangent of elevation. Tap the reticle to freeze or release. Below 2° the estimate is hidden. |
| Forecast | Interactive hourly temperature, precipitation probability and sky cover in local 24-hour time. Tap an hour to inspect it. |
| Temperature | Observation, dew point, visibility, altimeter, reporting station and raw METAR when available. |

## Headsets

Open the HTTPS site in the headset browser, choose a location and layers, then select the headset icon. Use pass-through where immersive AR is offered. Immersive VR uses a synthetic sky. Face true north at eye level and press the trigger or pinch to align the local reference frame. Repeat after recentering. Use the headset’s system exit control to return. WebXR capabilities vary and headset cameras are not exposed to the phone-only scan.

## Interpretation and privacy

- METAR CB and TCU identify reported types. Other layer names group base heights approximately for midlatitudes. The partial circles summarize coverage categories. Reference dots show elevation at a one-mile radius. Neither the dots nor the illustrative sky locate actual clouds.
- The experimental daylight scan measures color and texture in a central crop locally on demand. It can confuse haze, buildings and clouds. It does not infer cloud height or confirm a genus. No camera imagery leaves the device.
- GOES imagery is sampled at roughly kilometer scale and projected onto a flat plane at the selected cloud base, a manual height or a 5 km assumption. Satellite parallax, scan delay, surface features, camera optics and orientation errors all affect the match. Scan time is shown when available.
- Foreground weather updates run every 90 seconds. GOES refreshes every 10 minutes when enabled. This independent viewer cannot replace official warnings or flight products. Do not use for navigation or safety decisions.
- Coordinates are sent in URL queries rounded to four decimal places. The application uses short-lived in-memory caches. Hosting providers may log requests. NWS receives the point, AviationWeather receives station IDs, and NOAA receives an approximate satellite bounding box. Only units and lens angle are stored locally.

## Run and deploy

Use Node 22. Run `npm test` and `npm start`. There are no runtime packages or build tools. Open http://localhost:3000 on the same machine. Use HTTPS on phones and headsets. Render can use `npm install` and `node server.js`, with its supplied PORT. Set WEATHER_USER_AGENT to an identifying contact if desired.

- `/api/health` returns the release version.
- `/api/weather?station=KSHV` or `/api/weather?lat=32.4473&lon=-93.8244` combines observations, forecast and active alerts. A feed failure is indicated separately.
- `/api/metar?stationId=KSHV` retains the original JSON interface.
- `/api/goes?lat=32.4473&lon=-93.8244` returns the map PNG and projection metadata.

See [AviationWeather](https://aviationweather.gov/data/api/), [NWS](https://www.weather.gov/documentation/services-web-api), [NOAA NESDIS GeoColor](https://satellitemaps.nesdis.noaa.gov/arcgis/rest/services/MERGEDGC_Last_24hr/ImageServer) and the [WebXR specification](https://www.w3.org/TR/webxr/).
