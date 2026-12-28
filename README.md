# XRWX 2.1 · Sky Viewer

A green, aviation-inspired HUD for mobile cameras, desktop exploration and WebXR. Based on Armani Cassel’s 2024 XRWX project.

[Open the viewer](https://xrwx.onrender.com/) · [Load live KSHV observations](https://xrwx.onrender.com/?station=KSHV)

## First look

The viewer opens on a labeled Shreveport demo with an illustrative generated sky, sample METAR and sample hourly forecast. The background without a camera is always illustrative. Select the location name for an ICAO station or GPS. A station chooses the airport as the forecast, warning and satellite point. With GPS, these layers use the observer’s location, with a separate nearby reporting station. GPS is a snapshot. Reselect it after moving.

Choose **Start camera** for the rear lens and motion sensors. In the demo this also requests nearby weather. If a permission is unavailable, select a station or drag the view. Tap the heading for sensor controls, field of view and true-north alignment. A browser compass can use magnetic north. Set true north manually when precision matters.

| Control | What it shows |
| --- | --- |
| Heading | Tap to align north and toggle the zero-elevation ring. Sixteen sectors span the horizon. Looking above or below it moves the band offscreen. |
| Book | Ten illustrated cloud genera with daylight, dusk and night views, comparison pairs and an altitude ruler for station layers. |
| Fronts | Current WPC analysis around the selected point, even in the demo. Tap the status to reopen the map. Select a boundary in the list to highlight its bearing span and nearest point on the horizon. In manual mode, use **Look toward** to turn the sky. |
| Wind | Surface particles fade above the horizon. Tap the dial to see the components along and across your current heading. The vane points downwind with barbs at the source. Tap the dial for details. No assumed flow for VRB or calm. |
| Clouds | Symbols show reported coverage and airport base height. Tap the sky to pick a deck or run a camera scan. |
| Alerts | Active NWS alerts at the selected point. Open the banner for severity, instructions and a north-up outline where supplied. The demo can display a clearly marked simulated area. |
| GOES | Latest available NOAA NESDIS East/West GeoColor image, even in demo mode. Tap its status for the north-up map, opacity and projection altitude. |
| Measure | Horizontal range in miles or km, using the selected base divided by the tangent of elevation. Tap the reticle to freeze or release. Below 2° the estimate is hidden. |
| Forecast | Interactive hourly temperature, precipitation probability and sky cover in local 24-hour time. Tap an hour to inspect it. |
| Temperature | Observation, dew point, visibility, altimeter, reporting station and raw METAR when available. |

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
- The experimental daylight scan measures color and texture in a central crop locally on demand. It can confuse haze, buildings and clouds. It does not infer cloud height or confirm a genus. No camera imagery leaves the device.
- GOES imagery is sampled at roughly kilometer scale and projected onto a flat plane at the selected cloud base, a manual height or a 5 km assumption. Satellite parallax, scan delay, surface features, camera optics and orientation errors all affect the match. Scan time is shown when available.
- Foreground weather updates run every 90 seconds. GOES refreshes every 10 minutes when enabled. This independent viewer cannot replace official warnings or flight products. Do not use for navigation or safety decisions.
- Coordinates are sent in URL queries rounded to four decimal places. The application uses short-lived in-memory caches. Hosting providers may log requests. NWS receives the point, AviationWeather receives station IDs, and NOAA receives an approximate satellite bounding box. Only units, horizon preference and lens angle are stored locally.

## Run and deploy

Use Node 22. Run `npm test` and `npm start`. There are no runtime packages or build tools. Open http://localhost:3000 on the same machine. Use HTTPS on phones and headsets. Render can use `npm install` and `node server.js`, with its supplied PORT. Set WEATHER_USER_AGENT to an identifying contact if desired.

- `/api/fronts` serves a shared NOAA WPC analysis without sending any location data.
- `/api/health` returns the release version.
- `/api/weather?station=KSHV` or `/api/weather?lat=32.4473&lon=-93.8244` combines observations, forecast and active alerts. A feed failure is indicated separately.
- `/api/metar?stationId=KSHV` retains the original JSON interface.
- `/api/goes?lat=32.4473&lon=-93.8244` returns the map PNG and projection metadata.

See [AviationWeather](https://aviationweather.gov/data/api/), [NWS](https://www.weather.gov/documentation/services-web-api), [NOAA NESDIS GeoColor](https://satellitemaps.nesdis.noaa.gov/arcgis/rest/services/MERGEDGC_Last_24hr/ImageServer) and the [WebXR specification](https://www.w3.org/TR/webxr/).
