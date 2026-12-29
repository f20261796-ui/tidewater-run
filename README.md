# Tidewater Run

A 3D driving game in the browser. Reach each checkpoint before the clock runs out, slip past traffic to earn boost, and drift through the corners to win back time.

**Play it:** https://claude.ai/artifact/8Wq5qAK8cvgF7FhDzdgHG6

![Driving under a full moon](docs/night.jpg)

| Evening | Rain at night |
| --- | --- |
| ![Evening](docs/evening.jpg) | ![Rain](docs/rain.jpg) |

## What it does

- **Five cars** with their own weight, grip and power. Pick one and paint it.
- **Day, evening and night**, each in clear weather, rain or snow. Rain makes the road slippery and shiny. Snow keeps your tyre tracks.
- **Traffic and crashes.** Cars are rigid bodies whose ends crumple and stay bent.
- **Your own music.** Add songs from your device. They stay in your browser.
- **Phones too**, with touch buttons.

## Controls

| Key | Does |
| --- | --- |
| Arrows or `WASD` | Drive |
| `Space` / `Shift` | Drift / boost |
| `P` | Pause |
| `C` / `T` / `V` | Change car / weather / time of day |
| `Q` | Picture quality |
| `N` / `M` | Next song / car sounds |

## How it works

Plain JavaScript and [Three.js](https://threejs.org), with no build step. The driving and crash code never touches the screen, so it can be tested on its own.

| File | What's in it |
| --- | --- |
| `drive.js` | Handling: two axles with slip angles, weight that shifts, one pool of grip shared by braking, power and cornering |
| `crash.js` | Crash physics, 720 small steps a second |
| `road.js` | The road's shape: one 3.84 km lap with a tunnel and three wide corners |
| `game.js` | The game itself: traffic, checkpoints, camera, screen and controls |
| `cars.js` | Car models, built in code |
| `look.js`, `shaders.js`, `shade.js` | Materials, wet road, lamps and shadows |
| `sky.js`, `weather.js`, `tracks.js` | Sky, rain and snow, tyre tracks |
| `sound.js`, `ambience.js`, `music.js` | Engine and weather sound made in code, and your songs |

Auto quality lowers the picture resolution when a computer is slow. The game pauses when you leave the tab, and shakes less if your device asks for reduced motion.

## Run it

```bash
python3 -m http.server 8000
```

Open http://localhost:8000. You need a browser with WebGL 2, and internet for Three.js and the font.

## Test it

`tests/` has small drivers that steer the real handling code around the real road and report speed, grip and wall hits. On macOS:

```bash
cd tests
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m lap-lab.js
```

Swap in `drive-lab.js` (steering and braking), `smooth-lab.js` (how calm it feels on a keyboard) or `road-lab.js` (the road's shape). They print numbers to read, not a pass or fail.

`sky-fair.js` and `look.html` painted the sky pictures, and `sky-paint.js` painted the moon.

## Known limits

- One player. No online racing.
- It's heavy on the graphics chip. Older laptops should use Low quality.

## Credits

Built by Ishan Fulbandhe with Claude, an AI coding assistant. Uses Three.js (MIT) and the Saira font (OFL). Cars, road, sky, moon and sounds are all made in code.
