# Stormline

An arcade 3D street racer that runs in the browser, built with [three.js](https://threejs.org). Customise a car in the garage, then race seven rivals over three laps through a neon city, a desert canyon or a stormy mountain pass.

## Run it

There is no build step. The game uses JavaScript modules, so it needs a local web server rather than opening the file directly:

```
python3 -m http.server 8000
```

Then open http://localhost:8000. You need an internet connection, because three.js and the font load from public CDNs.

## Controls

| Input | Action |
| --- | --- |
| Arrows or WASD | Drive |
| Space or Shift | Nitro (use it with a full bar for a Shockwave) |
| Brake while turning | Drift, which refills nitro |
| C | Change camera |
| P or Esc | Pause |
| 1 to 6, 0 | Switch each graphics upgrade, or all six |

Gamepads and touch screens also work.

## How it works

Everything is in `game.js`; `index.html` holds the menus, garage and HUD.

- **Track:** a closed spline. Every car has a distance along it and an offset from the centre, and a height function adds the bridges.
- **Set pieces:** bridges, tunnels, ramps and nitro pads are placed automatically wherever the road is straight enough.
- **Crashes:** a hard hit turns a car into a free rigid body with momentum, spin and tyre friction. It rejoins the track once it has grip again.
- **Wet road:** the scene is rendered a second time from a mirrored camera, then blended into the road shader with puddles and ripples.
- **Lighting:** each track's sky is drawn once to an HDR panorama, which also lights the cars.
- **Motion blur:** worked out per pixel from depth, with each car's own movement taken into account.
- **Performance:** scenery is instanced, and the resolution drops automatically if the frame rate does.

## Credits

Built with Claude. The graphics techniques were inspired by a reel from [alexmakesz](https://www.instagram.com/p/Dhf_DHNp4dd/). The cars, tracks and signs are original designs.
