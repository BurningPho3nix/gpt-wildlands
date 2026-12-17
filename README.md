# Wildlands • Cedar Pass

Explore 10 × 10 km of alpine terrain at your own pace. Scale Meadow crag, follow ridgelines between summits, watch six wildlife species, and move equipment around camp. The map shows your position and heading. The graphics preset stays in this browser.

![Wildlands title screen overlooking Cedar Pass base camp on the original 400× graphics preset](assets/cedar-pass.jpg)

## Play locally

Use Node.js 22.18+ (22.x) or 24+ and a browser with WebGL 2 and hardware acceleration. From the project directory run

```sh
npm ci
npm run dev
```

Open the printed local URL and choose **Explore** or **Continue**. The game loads its assets locally.

## Touch controls

Phones and tablets show touch controls automatically. On a device with both touch and a mouse, tap **Explore** or **Resume** to play by touch.

- Drag the left stick to walk. Push past the ring to sprint. Swipe the scenery with another finger to look around.
- Tap **Crouch** while sprinting to slide. Hold **Jump** for a higher leap.
- Face a wall or ladder and tap **Climb**. Steer with the stick, then tap **Release** to drop or **Jump** to push off. Look at nearby gear to pick it up or set it down.
- Use the camera and lens buttons to change views and zoom. Tap the map to zoom the chart, travel to a site or reset to camp. The pause button saves your outing and opens the menu.

## Keyboard, mouse and gamepad

Click **Explore** or **Continue** to capture the mouse. Escape pauses the simulation and releases the pointer.

| Action | Keyboard and mouse | Standard gamepad during play |
| --- | --- | --- |
| Move and look | WASD and mouse | Left and right sticks |
| Sprint | Shift | Press left stick |
| Crouch or slide at speed | C or left Ctrl | B |
| Jump | Space | A |
| Switch first-person and third-person views | V | Y |
| Zoom | Right mouse | Left trigger |
| Grip a rock face or ladder | Hold F | Hold right trigger |
| Climb, descend or traverse | W, S, A, D | Left stick |
| Push off the wall | Space | A |
| Grab or drop within four metres | E | X |
| Reset | R | Back |
| Pause | Escape | Start |
| Toggle topographic map | M | Left bumper |
| Zoom map | Scroll or + / − | Keyboard |
| Fast travel | 1–9 | Keyboard |
| Outer ranges | Shift + 1–4 | Keyboard |

The travel keys select base camp, north summit, glacier pass, wind ridge, south saddle, east spur, Meadow crag, Cedar grove and Fox hollow in that order.

The original valley is at the center of the 100 km² world. Use these shortcuts to start a hike farther out.

| Keys | Destination | Terrain |
| --- | --- | --- |
| Shift + 1 | Juniper hill | Wooded slopes in the northwest |
| Shift + 2 | Granite crown | Snowfields in the northeast |
| Shift + 3 | Fir shoulder | Forested foothills in the southeast |
| Shift + 4 | West divide | Snowy ridges in the southwest |

## Install and play offline

Open Wildlands online and choose **Install Wildlands** in the top right when your browser offers it. You can also use your browser’s install or **Add to Home Screen** command. The installed game opens in its own window with the same controls.

Wait for **Ready offline** before disconnecting. The first visit caches about 50 MB for the whole game, including all four graphics presets. Offline play works in a regular tab too. Click **Update ready · Reload** to load the new version immediately. Your local save stays on this device. Other open tabs keep running until you reload them.

To try this locally, run `npm run build` and `npm run preview`, then open the localhost URL. The service worker runs in production builds served at the site root over HTTPS or localhost. The development server leaves it disabled.

## Continue an outing

The game keeps one autosave in localStorage for this browser profile and site. It saves every five seconds during play, when you pause, when the tab is hidden and when you leave the page. Press **Esc** to check the save status before quitting. Reopen the same URL and choose **Continue** to return to the location shown on the title screen.

Choose **New exploration** to start at Base camp with a fresh map, default camera, cargo and wildlife. The game asks before replacing your existing save. **Keep current save** returns you to the menu. Graphics settings stay the same. Export your current save first if you want to keep both outings.

The save includes your position, heading, camera tilt and view mode, crouch or climbing state, cargo placement, carried item and nearby wildlife positions. Movement starts at rest. If you saved on a wall, hold **F** to resume climbing or press **Space** to push off. The map and graphics preset are stored separately. Press **R** during play to return to camp and reset cargo and wildlife while keeping discoveries. The next autosave records that reset.

Clearing site data removes these saves. Other browsers, devices and ports have separate storage. If browser storage is blocked or full, the pause menu warns you and play continues.

## Move a save between computers

1. On the title or pause screen, choose **Import/export saves** at the bottom left, then **Export save**. Copy the downloaded `wildlands-….json` file to the other computer.
2. On that computer, choose **Import/export saves** and **Import save**. Select the file and check the location in the preview.
3. If a local save exists, compare the two locations and choose **Replace save** or **Keep current save**. On a new computer with no save, choose **Confirm import**. Select **Continue** to play.

Graphics settings stay on each computer. The game reads and writes the file locally.

## Field map

Press **M** for the whole region. The blank grid fills in as you explore, with colour, terrain shading and elevation contours within 14 metres of your path. Scroll or press **+** and **−** to zoom up to 64× around your position. The overview groups the central valley labels into small dots until you zoom in. Fast travel uncovers only the destination. Your discoveries are saved in this browser, including across resets and graphics changes. The game places discoveries from the old valley map at their original coordinates. It only writes changed sections of the new map.

## Climbing

Press **7** and walk straight ahead to reach the first face. When the grip prompt appears, hold **F** and move up with **W**. Keep going at the lip to pull yourself over. If the ledge lacks standing room, traverse to a clear section. Rest by holding your grip without moving. Release **F** to let go, or press **Space** to jump back. Put down any cargo before climbing.

At base camp, follow the ladder to the left of the lookout stairs. There are also rock formations north of North summit, Glacier pass and Wind ridge. You can grip steep mountain slopes between the marked locations.

## Graphics

Check **Fullscreen** in the Graphics menu to fill the screen. Uncheck it to return to windowed play. The checkbox follows the browser’s fullscreen state for the current session.

Open **Graphics** from the start or pause menu. Choose a preset, wait for the preview to change, then select **Back** and **Resume**. Switching keeps your position, camera, cargo, wildlife and exploration progress. If a preset fails to load, the previous one stays active. All four aim for 60 FPS. **High** keeps the previous 400× settings. If you saved **get wrecked**, that selection now loads the 800× version. The HUD shows the actual animation rate.

| Preset | Target hardware | Maximum rendered pixels at 16:9 | Rendering |
| --- | --- | --- | --- |
| potato | Raspberry Pi 5 | 1280 × 720 | Fixed pixel budget, simplified lighting, nearby foliage, terrain LOD |
| normal | 50× Pi 5 | 2560 × 1440 | MSAA, filtered 4096² shadows, 2048 × 1152 mirror, dense grass to 42 m, trees to 350 m around camp |
| high | 400× Pi 5 | 3840 × 2160 | MSAA, filtered shadows up to 6144², 3072 × 1728 mirror, contact shadows, light shafts, meadow cover to 65 m, trees to 1 km around camp |
| get wrecked | 800× Pi 5 | 3840 × 2160 | MSAA, filtered shadows up to 8192², 4096 × 2304 mirror, wind-shaped snow with boot prints, meadow cover to 80 m, trees to 1.35 km around camp |

The three adaptive modes can reduce each dimension to 80% of its starting size. Menus and text render at browser resolution. Actual performance depends on the GPU, driver, browser and scene.

## Development

Three.js renders the scene on the main thread, which also handles input, sound and the interface. A dedicated Web Worker runs Rapier at 60 ticks per second and handles movement, climbing, collision queries, cargo and wildlife behavior. Rendering uses the most recent completed simulation state. The game sends at most one movement update at a time.

The remaining logical CPUs reported by the browser supply a pool of workers for landscape generation. They build the horizon in parallel strips, prepare cliff geometry, paint fir needles, generate grass and stones and preload mountain tiles just beyond the visible area. They transfer typed arrays to the renderer. Extra workers retire after a burst. On a four-core Pi this allows one simulation worker and two scenery workers alongside the main thread. The browser and OS schedule the threads. A single-core device or a browser that blocks worker startup runs the same jobs locally.

The game, workers, tests and asset tools use TypeScript 7 with strict checking. Run `npm run lint` for Oxlint checks and `npm run typecheck` for the TypeScript compiler. `npm run build` checks the whole project before Vite bundles the game. Node runs the tests and offline tools directly, so use explicit `.ts` extensions for local modules and `import type` for type-only dependencies.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run preview
npx playwright install chromium
npm run test:browser
npm run test:mobile
npm run test:pwa
npm run test:saves
```

The save test closes and relaunches Chromium using a temporary profile. It also checks resets, corrupt data, disabled storage and moving a downloaded save between two browser profiles.

Serve the contents of `dist/` over HTTP. Browser tests capture screenshots there. Use `V3D=1 npm run test:browser` on a Linux Pi desktop to exercise all presets with ANGLE GLES. Set `CHROMIUM_PATH` to use a specific Chromium executable for tests, screenshots and benchmarks.

### Performance checks

Run `npm run benchmark` for a 720p walk on Linux with X11 or Xwayland. The harness disables frame limiting and vsync in Playwright Chromium, counts completed WebGL fences, reports the actual render size each second and captures each scene after sampling. It lists active workers and reports main-thread CPU time per completed frame. The camp walk samples potato for 8 seconds, normal for 10 seconds, high for 80 seconds and get wrecked for 160 seconds to capture more completed frames on slower devices. Throughput can differ from displayed frame rates.

After building, use these options with any preset.

| Command | Measurement |
| --- | --- |
| `SINGLE_THREAD=1 node tests/benchmark.ts potato` | Runs the game without workers by reporting one logical CPU. Browser and GPU scheduling stay unchanged. |
| `GPU_STATS=1 node tests/benchmark.ts normal` | Counts draw calls and triangles per submitted frame. Also reports GPU milliseconds if WebGL timer queries are available. Profiling adds overhead, so compare runs using the same options. |
| `ROUTES=1 node tests/benchmark.ts normal` | Adds third-person, climbing, summit and mirror routes at a 2560 × 1440 viewport. |
| `ROUTES=1 OUTER=1 node tests/benchmark.ts "get wrecked"` | Includes Juniper hill, Granite crown and Fir shoulder at a 3840 × 2160 viewport. |

The benchmark prints the Pi 5 reference rate for the selected preset. The 60 FPS target corresponds to 1.2 FPS on the Pi for normal (50×), 0.15 FPS for high (400×) and 0.075 FPS for get wrecked (800×), assuming linear scaling. These are planning estimates. Actual frame rates need testing on the target hardware.

For a full-resolution comparison, run `npm run build -- --mode benchmark` before the commands above. This disables adaptive resolution in that build. Check the reported pixel sizes and run `npm run build` again to restore normal adaptive scaling before deploying.

On potato, the renderer submits small scenery batches directly and updates the terrain mesh when the hiker crosses a detail boundary. On normal, high and get wrecked, it tests 30 m terrain patches and packs visible trees, rocks and ground cover into instance buffers. The main view includes an extra 1.5 m around its edges so small steps can reuse the same lists. Turning, zooming and resizing refresh the view. The mirror and sun use separate lists so an offscreen tree can still cast a shadow or appear in the mirror. These optimizations leave collision geometry and scenery density unchanged.

Each 30 m camp terrain patch caches its triangles for grass and mixed surfaces. A change in the hiker’s position rebuilds only patches whose detail or edge stitching changes. The main view and mirror share those triangles and keep separate lists of visible patches. The mirror camera narrows its view to the glass while keeping the same pixel density. The mirror refreshes at up to 20 Hz on potato, 30 Hz on normal and roughly 60 Hz on high and get wrecked.

On potato, skeletal animation uses vertex uniforms. All presets use the same gameplay collision geometry.

## World streaming

The renderer keeps a 50 m grid for distant ridges and draws a window around the player. Close terrain uses 250 m tiles with 10 m samples. The four nearest tiles supply mountain collision at all quality levels. Outer edges meet the distant mesh along interpolated borders. Trees and wildlife use seeded 100 m cells, and ground cover follows the hiker in 10 m cells. An animal's position is retained when it leaves the active area.

## Wildlife and scenery

Use right mouse to zoom. Try these locations after starting a new outing. Animals wander away from their starting spots, so approach slowly.

| Where to look | Wildlife |
| --- | --- |
| Base camp and rocky slopes | Bighorn sheep and mountain goats |
| Snowfields, especially North summit (2) | Arctic hares with white winter coats |
| Meadow crag (7) and valley clearings | White-tailed deer |
| Cedar grove (8) and the western lowlands | Bull moose |
| Fox hollow (9) and the woods | Red foxes |

The game scatters residents across the region using elevation and tree cover. Nearby animals follow their own paths, stop to rest, steer around obstacles and flee if approached. When you leave a region, distant animals stop simulating and retain their positions until you return. Reset starts the wildlife over. The field map never gives away undiscovered habitats.

The walking rigs plant each foot in world space and adapt to the slope. Hares use a separate bounding gait with animated ears, paws and haunches. Animals beyond 32 metres use lighter meshes and less frequent poses. Run `node tests/portraits.ts` after building to capture all six species at each detail level. Set `WALK=1` to capture a side view at 30 frames per second, then run `ffmpeg -framerate 30 -i dist/walk%d.jpg -pix_fmt yuv420p dist/walk.mp4` to review the animals in motion.

The procedural conifers use a shared needle texture for layered branches and distant silhouettes. On **normal**, **high** and **get wrecked**, the trees have flared trunks, furrowed bark and drooping sprays with varied needle colours. Grass grows in seeded patches along the trail and across the foothills, thinning above the tree line. Nearby blades curve in the breeze. The boulders use fractured shapes, granite normal maps, patches of moss and loose chips. Rock and snow cover vary with elevation and slope. These three presets use detailed mountain rock, wildlife and hiker models.

**High** and **get wrecked** render the main scene into a multisampled buffer with half-float colour on supported GPUs. A depth pass adds contact shadows. A separate pass traces sunlight through gaps in the canopy and softens highlights at quarter resolution on high and half resolution on get wrecked. The mirror stays independent of those effects.

A scenery worker traces the sun across the 10 m elevation grid to shade valleys behind ridges. Layered clouds drift over the slopes, mist collects in low ground, and snow settles on exposed ridges according to the slope and the rock underneath. Wind moves the crowns of the conifers and patches of ferns, lupines and golden oat grass. High draws detailed mountain tiles out to 1.75 km along each axis and distant ridges out to 2.25 km. Get wrecked extends those distances to 2.25 km and 2.75 km. It also doubles the cloud layers and samples contact shadows at two distances. Climbing surfaces and collisions stay the same across presets.

On **get wrecked**, a worker generates the surface of the snow. The renderer combines broad drifts, fine grain and glints in direct sunlight. Snow collects on sheltered slopes and ledges. Walk across North summit (2) and turn around to see boot prints. These marks stay in a 16 m square around your latest step and clear when you rebuild the scene.

## Asset credits

Footsteps use [recordings and licences listed in the audio credits](public/audio-credits.txt). The game caches all 30 clips for offline play.

The local meshes and textures in `assets/kit` are derived from Mint's CC0 [Arctic hare](https://mint.gg/free-3d-models/arctic-hare), [red fox](https://mint.gg/free-3d-models/red-fox), [white-tailed deer buck](https://mint.gg/free-3d-models/white-tailed-deer-buck), [bull moose](https://mint.gg/free-3d-models/bull-moose), [mountain goat](https://mint.gg/free-3d-models/mountain-goat), [bighorn sheep](https://mint.gg/free-3d-models/bighorn-sheep), [supply crate](https://mint.gg/free-3d-models/sci-fi-supply-crate), [mossy boulder](https://mint.gg/free-3d-models/mossy-boulder), [dome tent](https://mint.gg/free-3d-models/dome-camping-tent), [hiking backpack](https://mint.gg/free-3d-models/hiking-backpack) and [camping lantern](https://mint.gg/free-3d-models/metal-camping-lantern). To regenerate, put the original GLBs in one directory named by their URL slugs, renaming mountain-goat.glb to goat.glb and bighorn-sheep.glb to sheep.glb. Run `node tools/pack-assets.ts /path/to/glbs` with ImageMagick installed. The converter uses meshoptimizer. On potato, it regenerates texture coordinates for the crate, backpack, lantern and tent with xatlas and transfers colours from the original surfaces using three-mesh-bvh. Both tools run offline and stay out of the game bundle.


The player uses the [Grab3D rigged Hiker](https://grab3d.com/models/characters/hiker/) under CC0. To rebuild the three levels of detail, run `node tools/pack-hiker.ts /path/to/hiker-rigged.glb`. The two included animation clips drive walking and running. The game positions limbs procedurally for climbing and crouching.

The photographic panorama and materials are local versions of [Alps Field](https://polyhaven.com/a/alps_field), [Rock Face](https://polyhaven.com/a/rock_face), [Leafy Grass](https://polyhaven.com/a/leafy_grass), [Grass Path 2](https://polyhaven.com/a/grass_path_2) and [Brown Planks 03](https://polyhaven.com/a/brown_planks_03) from [Poly Haven](https://polyhaven.com/license) under CC0. The panorama is resized for two texture budgets. Barlow and Barlow Condensed are bundled through Fontsource under the SIL Open Font License.

Originally derived from [the Qt prototype](https://github.com/BurningPho3nix/gpt-5.5-c--qt-game-3d).
