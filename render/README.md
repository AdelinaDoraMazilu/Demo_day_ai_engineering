# How the room is made

The site is static: the browser loads the files in `assets/` and draws the room itself. Everything in `render/` runs only on your own computer, when the room changes.

`scene.py` builds the whole ship from code in Blender. `bake.py` lets Blender calculate how light falls in it, once, and stores that in light maps. Every lamp that can be switched has its own layer, so the page can mix them live. That is why it looks rendered but still runs on a phone.

## What to run after a change

| You changed | Run |
|---|---|
| Times, names, links, lights | Nothing. Edit `script.js` |
| A company logo, or the order of the companies | `logos.py` (files are listed at the top), the `order` list in `scene.py`, then bake with `only=gate,env,model`, `pack.py`, `poster.py` |
| Walls, floor, ceiling, signs | bake with `only=room,env,model`, `pack.py`, `poster.py` |
| Doors, stairs, stand, phone console | bake with `only=move,model`, `pack.py` |
| The deck or the message | bake with `only=deck,env,model`, `pack.py` |
| Colours, glow, exposure | Nothing to bake: `js/engine/materials.js`, `js/room.js` (`put(...)`), `js/engine/stage.js` |

If you leave out a part whose shape changed, `bake.py` stops and tells you which one.

```
set BLENDER="C:\Program Files\Blender Foundation\Blender 5.1\blender.exe"

python render/logos.py
%BLENDER% -b --factory-startup --python render/scene.py -- preview OUT_DIR start left deck     quick pictures, a few seconds each
%BLENDER% -b --factory-startup --python render/bake.py -- draft                                everything, rough: 2 minutes
%BLENDER% -b --factory-startup --python render/bake.py --                                      everything, final: 12 minutes
python render/pack.py
python -m http.server 8765 --bind 127.0.0.1                                                    keep this one running
python render/poster.py
python render/shots.py http://127.0.0.1:8765/ OUT_DIR                                          all screen shapes, speed, errors
```

Python needs Pillow, numpy, scipy and websocket-client. `earth.py` makes the view from the deck out of NASA satellite pictures. `vendor.py` copies Three.js into `js/vendor/`.

## The code of the page

| File | What it does |
|---|---|
| `script.js` | The settings: companies, times, links, lights |
| `js/main.js` | Starts everything, remembers the lights, opens links |
| `js/room.js` | This room: lamps, clocks, door, stairs, what can be clicked |
| `js/board.js` | The console screen on phones |
| `js/engine/player.js` | Walking, stairs, collisions, tapping the floor to walk |
| `js/engine/input.js` | Keyboard, mouse, touch and controller, turned into the same few actions |
| `js/engine/materials.js` | Surfaces, light maps, reflections, sky |
| `js/engine/stage.js` | Drawing: mirror floor, glow, sharpness, adapting to slow devices |

`js/engine/` knows nothing about Demo Day, so other rooms can use it. A new room needs a model with light maps (copy `scene.py` as a start), its own `room.js`, and its own floor plan in `player.js` (`free()` says where you can stand, `ground()` how high the floor is).
