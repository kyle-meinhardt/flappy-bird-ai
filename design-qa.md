# Design QA

## Flight Lab V2

Compared the running app with the four V2 designs at 1536 × 1024 in an isolated headless Chrome profile. The simulator retains its 288 × 464 canvas aspect ratio. The preview centers the first two openings before play. Starting a flight creates a fresh state at the original position and speed.

The sprite draws at 32 × 21 pixels with its original pivot and 20 × 20 collision box. Each gate remains 52 pixels wide with a 96-pixel opening. A pixel comparison with the gates hidden verified that wood and brass occupy only the collision rectangles at 35 positions across five seeds, including partially visible gates.

### Gameplay regression check

The browser alternated Space and pointer inputs whenever `observe(state).gapOffset > 0.2`. The comparison with the pre-redesign engine checked bird coordinates, pitch, gate bounds, scores and collision timing on all 3,228 ticks. All 218 sampled frames also matched when both canvases used the same rendering mode.

| Seed | Ticks | Gates cleared | Outcome |
| --- | ---: | ---: | --- |
| 3 | 539 | 4 | Gate collision |
| 42 | 1,089 | 11 | Gate collision |
| 2997145760 | 1,600 | 18 | Still flying when the check ended |

### Interface checks

- Checked Play, Description, Train, Test and New experiment across phone, tablet and desktop sizes. Verified pause, resume, restart, seed validation, notes, renaming, checkpoint selection, replay controls and the network viewer.
- Created and continued an experiment and ran 100 validation courses in an isolated project copy.
- Opened the public export at a nested path and checked saved replays, the network viewer and standalone reports without a local API.
- Ran `node --test *.test.mjs` with Node 26. All ten tests passed.

## Earlier dusk design

Compared the supplied portrait screenshot and Safari's ready state side by side at the same display width. The first comparison showed a seam in the scrolling ground and a cooler horizon than the reference. The revised capture showed continuous diagonal bands, a warmer dusk gradient, and two distinct mountain ridges.

The game uses original ImageGen art. The prompts specified a dithered dusk sky with a small cream moon, a tileable indigo ridge, a violet-and-amber swift, and copper plank and diagonal honey ground textures. The moving sprite and textured gates have distinct designs from the reference.

The page shows one button and the in-game count. Safari verified the Play action and rendered gameplay. A deterministic interaction check cleared one gate with keyboard and pointer input, verified the counter, and reset it on restart. All six physics tests passed. Training did not run.

final result: passed
