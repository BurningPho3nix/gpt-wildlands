# Wildlands Field Station

A C++20 first-person playground built with SDL3, Vulkan, and Bullet. Explore a 300 × 300 metre valley with timber lookouts, open log lodges, conifers, animated wildlife, and a standing mirror. Walk up the lookout stairs, slide under cover, or pick up the striped buoy beside the trail and throw it into the stack of cases.

![The field station, lookout, wildlife, and movable cargo as seen in the game](assets/field-station.jpg)

## Build and run

```sh
cmake -S . -B build
cmake --build build --parallel
./build/vulkan-world-shooter
ctest --test-dir build --output-on-failure
```

The build requires CMake 3.21+, a C++20 compiler, pkg-config, SDL3, Vulkan headers and loader, and shaderc. Running the game requires a Vulkan graphics device or software Vulkan driver. CMake uses an installed Bullet development package when available and otherwise downloads a checksum-pinned Bullet 3.24 source archive on first configure. For an offline build, install Bullet or point CMake at an unpacked copy with `-DFETCHCONTENT_SOURCE_DIR_BULLET=/path/to/bullet`.

## Controls

| Action | Keyboard and mouse | SDL gamepad |
| --- | --- | --- |
| Look | Click to capture, then move the mouse | Right stick |
| Move | W A S D | Left stick |
| Sprint | Hold Shift while moving | Hold left stick button while moving |
| Crouch | Hold Ctrl or C | Hold B / East |
| Slide | Crouch at sprint speed | Crouch at sprint speed |
| Jump | Space, release early for a shorter jump | A / South |
| Aim | Hold right mouse button | Hold left trigger |
| Fire a pulse | Left click | Right trigger |
| Pick up or drop cargo | E while looking at cargo within reach | X / West |
| Throw held cargo | Left click | Right trigger |
| Reset the field | R | Back / View |
| Show controls | F1 | Start / Menu |
| Release the mouse | Esc | |

Movement runs at 120 physics ticks per second. The capsule accelerates and brakes on the ground, retains momentum in the air, and checks overhead clearance before standing. Short jump buffering and a brief grace period at ledges make takeoffs more forgiving. Cases tumble, buoys bounce and roll, and the grab constraint keeps held objects in contact with the world. Pulses test each segment of their flight and transfer an impulse at the point of impact.

## Models

The Blender-authored kit is embedded at build time. The executable can run from any working directory. To regenerate the Wavefront mesh and material files after editing the modeling script, run this from the project root and rebuild.

```sh
blender --background -noaudio --python-exit-code 1 --python tools/model_field_station.py
```

The runtime reads triangulated OBJ positions, object names, and per-face materials from the kit. Named limb groups animate around their joints. The terrain and static structures use the same triangles for rendering and collision. Cargo uses box and sphere shapes, and wildlife uses compound collision shapes.

Derived from [the original Qt prototype](https://github.com/BurningPho3nix/gpt-5.5-c--qt-game-3d).
