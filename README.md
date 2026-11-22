# Grand Web Auto

Grand Web Auto is a standalone browser driving prototype set in a compact coastal district. Start on foot, take the Falcon XR from the curb, and explore six by six city blocks with parks, traffic, and pedestrians.

## Play locally

Install Node.js 22.12 or later, then run:

```sh
npm ci
npm run dev
```

Open [the game](http://127.0.0.1:5173/). To serve the production build, run `npm run build` and `npm run preview`, then open [the production preview](http://127.0.0.1:4173/). The build is static and includes its GLBs locally. WebGPU is attempted first, with WebGL2 fallback. Add `?renderer=webgl` to force WebGL2.

| Input | Action |
| --- | --- |
| W A S D or arrow keys | Walk, or accelerate, steer, brake, and reverse |
| Shift | Run on foot, or hold to build into a sprint |
| Space | Jump on foot or apply the rear handbrake |
| E | Approach the Falcon XR driver's door, or exit after coming to a stop |
| C | Cycle chase, wide chase, and hood cameras |
| L | Toggle Falcon XR headlights and running taillights |
| Drag the game view | Look around |
| R | Recover the car to its starting curb |
| Esc | Pause or view the controls |
| F3 | Toggle frame time, physics time, draw calls, and chunk counts |

Touch controls appear on coarse-pointer devices. The enter and exit prompt also works as a button.

## Architecture

- **PlayCanvas** owns rendering, the camera, GLB loading, and skeletal animation. The asset catalog and visual rigs live in `src/render/assets.js`. Asset scale, alignment, and clip names can be adjusted there independently of gameplay systems.
- **Rapier** runs at 60 Hz. The car has a dynamic chassis plus four raycast springs and dampers. The controller applies contact-patch forces, speed-sensitive front steering, rear drive, braking, an anti-roll term, and combined longitudinal and lateral tire grip. Chassis mass and force placement produce pitch, roll, and load transfer.
- **bitECS** stores 18 traffic cars and 24 pedestrians in typed arrays. Vehicles follow lane routes and slow for nearby traffic and the player. Pedestrians follow sidewalk routes and pause for nearby obstacles. Render entities and nearby traffic collision bodies are reused.
- **City streaming** follows the player across 64 m blocks. Near blocks use detailed buildings, props, and colliders. Distant blocks use simpler silhouettes. A Web Worker prepares distant block data and transfers instance arrays to the main thread. PlayCanvas renders repeated geometry in frustum-culled hardware instance batches.
- **Vegetation** uses the same chunk stream. Elms, cypresses, palms, and grass share instanced meshes. GLSL and WGSL vertex shaders bend branches and flutter leaves and grass. Far trees use two alpha-cutout cards baked from each species mesh.
- **Falcon XR graphics** use two reduced Spectral GT RS LODs. The current Rapier wheel poses drive four separate render wheels. Near headlights cast unshadowed spot beams, and tail lamps brighten under braking.

### Vehicle appearance

Add `?paint=a25d4e` to the game URL to set a hex paint color. The detailed model and materials are configured in `src/render/vehicle-visual.js`. Near and far exports use the same chassis, wheels, and driver-door socket. The interaction descriptor in `src/sim/vehicle-interaction.js` supplies the approach point, hinge angle, seat, and steering-wheel position for a replacement vehicle.

### Character and driver door

Walking, running, and sprinting blend according to the speed actually reached by the Rapier capsule. Each stride advances with distance traveled. During ground contact the animation controller holds the foot in world space and uses two-bone IK to place the foot on the surface. Turn and acceleration add torso lean.

Approach the driver's side and press E. The character aligns using its capsule, reaches for the door, steps over the sill, then sits and closes the door before driving controls engage. E opens the same sequence in reverse when the vehicle is stopped. The capsule checks the standing space and the approach route, and the moving door checks its sweep for obstacles.

## Verification

```sh
npm test
npm run build
npm run test:browser
npm run test:browser -- --webgpu
```

The browser smoke test serves the production build on loopback and needs Chrome. Set `CHROME_PATH` if Chrome lives outside the default location. It checks character movement, vehicle entry and exit, camera switching, acceleration, steering, braking, chunk streaming, moving traffic, vehicle recovery, pause, and performance telemetry. Screenshots are saved in `.local/`.

### Performance

Use F3 during a drive to compare average and 95th-percentile frame times, physics tick time, draw calls, and the number of resident chunks. The 60 FPS frame budget is 16.7 ms. For a repeatable comparison, use the production build at 1920 × 1080 and allow several seconds for shaders, assets, and the frame-time sample to warm up.

The production smoke route crossed two city blocks at 1920 × 1080 in headless Chrome on a Windows machine with a GeForce GTX 1070 and an Intel Core i5-9400F. These are driving samples from the in-game frame timer after asset and shader warmup. First-load shader work can cause larger frame times.

| Renderer | Previous average FPS / p95 | With vegetation and Spectral |
| --- | ---: | ---: |
| WebGL2 | 120 FPS / 8.6 ms | 120 FPS / 11.6 ms |
| WebGPU | 120 FPS / 8.5 ms | 117 FPS / 11.6 ms |

See [asset credits](ASSETS.md) for sources, filenames, and license information.
