# MineAI World — Embodied 3D Voxel Sandbox & Autonomous AI Companion

**Created & Copyright © 2026 [Md Abir Hossain](https://github.com/hossainabirdev)** · **License:** [Proprietary](./LICENSE) — All Rights Reserved (see [NOTICE](./NOTICE))

**MineAI World** is a real-time 3D voxel sandbox and embodied-agent playground built with Three.js, React, Express, and hybrid cloud + browser AI orchestration. Instead of bolting a detached text chatbot onto a static game, MineAI World gives the AI a **physical 3D body inside the world**—complete with terrain physics, Redstone electrical engineering, drivable vehicles, live interactive 3D computers, visual screenshot debugging, dynamic procedural audio, a bilingual young-boy companion voice, and persistent spatial memory.

---

## Key Features & Player Benefits

### 1. Physically Embodied AI Architect (`CompanionActor`) & Deep Terrain
- **Natural Real-Time Building Flow**: When given an idea or blueprint, your AI companion instantly designs a solution and physically walks, climbs, bridges, and places/mines blocks in real time—complete with adjustable build speed (`0.5x` – `3.0x`) and temporary scaffolding for tall roofs.
- **Grand 3× Body-Scale Proportions by Default**: Houses, villas, gates, rooms, ceilings (6–7 blocks per floor), and panoramic windows are engineered cleanly at ~3× companion scale so interiors feel spacious and walk-through ready (overridden seamlessly whenever you specify exact custom dimensions).
- **Deep Multi-Layer World (`257 × 257 × 84`) with 25+ Underground Strata**: Features a generous ~60×60 flat grassy central plaza around spawn for monumental construction, winding rivers, bridges, pine mountains, woodlands, desert dunes, and deep 25+ block underground dirt, stone, ore, and bedrock strata ready for mining.
- **Smart Obstacle Steering**: Multi-angle fan steering with wall-following hysteresis lets the companion navigate around trees, cliffs, doors, and buildings cleanly—or step aside when pushed.
- **Four Body Modes**:
  - `Free Will (roam)`: Autonomous exploration, biome awareness, and natural greetings.
  - `Follow`: Walks beside you across hills, rivers, and bridges.
  - `Stay`: Holds position on watch.
  - `Manual (pilot)`: Direct `WASD + Space` third-person control of the companion's body.
- **Physical Hand Interaction**: Both you and the companion can flip switches/buttons (`use_switch` / `[E]`), and pick up, carry, or relocate blocks and inventions (`pick_up` / `drop_item` / `[G]`).

### 2. Zero-FPS-Drop Soundtrack, World Ambience & Young-Boy Companion Voice
- **Procedural Ambient Soundtrack (`SoundEngine`)**: Lightweight Web Audio API music scheduler generates calm, felt-piano inspired melodic phrases that adapt dynamically to **Day**, **Sunset**, **Night**, and **Underwater** states—with zero audio asset downloads or per-frame FPS cost.
- **Dynamic Weather & Biome Ambience + Surface Footsteps**: Seamless brown/pink noise filtering for rain, storms, night breezes, underwater muffling, and cave resonance, paired with surface-aware footsteps (`grass`, `stone`, `wood`, `sand`, `water`).
- **Natural Young-Boy Bilingual Voice (`CompanionVoiceEngine`)**: Uses browser-native `window.speechSynthesis` tuned for a friendly young-boy timbre across **English** and **Bangla (`Auto EN / BN`)**. Automatically ducks background music while speaking, filters out coordinates/markdown/emojis, and announces finished builds naturally without interrupting gameplay.

### 3. Seamless Mid-Task Continuity & Verified Spatial Memory
- **Zero-Interruption Multi-Tasking**: Send a new instruction *while* the companion is halfway through constructing a villa ("add a rooftop lamp circuit", "put a car in the driveway") and it **keeps building smoothly without pausing or canceling** the ongoing task—automatically reading live `ActiveBounds` to plan alongside or extend the active project.
- **Persistent Structure Memory & Verified Reports**: Every creation is indexed with its exact bounding box, materials, and status (`completed` / `partial` / `interrupted`). Once physical placement finishes, a **Verified World Report** logs what was actually committed to the world—preventing hallucinated progress or accidental demolition of existing structures.

### 4. Ephemeral Screenshot Paste & Visual Debugging
- **Paste (`Ctrl+V`), Drag-Drop, or Attach Screenshots**: Take a screenshot of any building glitch, unlit room, Redstone gap, or layout issue and drop/paste it directly into the Companion Chat input.
- **Auto-Removing Privacy & Speed**: The AI inspects the screenshot with multimodal vision to diagnose what it sees and immediately run fixes—and the image **automatically deletes itself upon sending**, never bloating chat history or slowing down subsequent turns.

### 5. Real-Time Redstone Electricity & Autonomous Modern Tech
- **Full Voxel Circuit Simulation (`RedstoneSystem`)**:
  - **Sources**: `redstone_lever` (toggle), `redstone_button` (timed pulse), `redstone_plate` (step-triggered by Player, Companion, or Bots), and `redstone_torch` (always ON).
  - **Transmission**: `redstone_wire` (15-block reach + `±1 Y` stair-stepping + solid-block conduction) and directional `redstone_repeater` (signal extension & 2-tick clock loops).
  - **Machines**: `redstone_lamp` (warm glowing illumination), `iron_door` (physically swings 90° open flush to the jamb when energized), and `redstone_piston` (pushes up to 4 blocks and retracts).
- **Proactive Tech Engineering by AI**: When asked to build modern houses, villas, labs, or bases, the AI autonomously designs and wires working Redstone utilities—doorway levers/buttons linked to ceiling/exterior `redstone_lamp`s, pressure-plate smart doors, and indoor `MineOS` workstations.

### 6. Drivable Vehicles & Live 3D Computers / Calculators
- **Engineered Vehicles (`spawn_invention`)**: Build and drive custom cars, boats, planes, and helicopters. Walk close and press `[E]` to enter/exit—featuring steerable front wheels, rotating tires, spinning propellers/rotors, headlights, and aerial `Space` / `Shift` flight controls.
- **Working 3D Digital Devices**: The AI can construct desks, monitors, calculators, and smart wall displays (`deviceKind`: `computer` | `calculator` | `display`) rendered via live `CanvasTexture`. Press `[E]` up close to open the interactive **MineOS Terminal**, **Scientific Calculator**, or **Display Editor**—every command updates the 3D in-world screen live.

### 7. World Radar, Mobile Touch Controls, PWA & Hybrid AI
- **Live World Radar Teleport (`WorldRadar`)**: Toggle the top-down radar map (`M` or HUD button) to track your player, AI companion, bots, and landmarks, and click anywhere on the map to teleport safely.
- **Desktop + Mobile PWA Ready**: Full responsive touch controls (`MobileTouchControls`), installable Progressive Web App support (`PWAInstallButton`), offline fallback indicator, and resizable floating HUD/Chat/Hotbar panels.
- **Hybrid Cloud + Zero-Key Local AI**: Live discovery and vision-aware routing across **Google Gemini**, **Groq LPU**, and **OpenRouter Free** models, plus built-in **WebGPU/WASM Browser AI** (`Qwen 2.5 1.5B` / `Gemma 3 1B`) that runs offline with zero API keys.

---

## Controls

| Action | Key / Input |
|---|---|
| Move / Strafe (or Drive Vehicle) | `W A S D` or Arrow Keys |
| Sprint / Fly Down / Helicopter Descend | `Shift` |
| Jump / Swim / Fly Up / Plane Lift | `Space` |
| Toggle Fly Mode | `F` |
| Camera Mode (`1st` / `3rd` / `Orbit`) | `V` |
| Lock / Unlock Mouse | `L` / `Esc` |
| Mine / Place Block | `Left-Click` / `Right-Click` (or `Auto / Mine / Place` dock) |
| Use Switch / Door / Vehicle / Computer | `E` or `Use` tool mode |
| Pick Up / Carry / Drop Block or Invention | `G` or `Pick` tool mode |
| Rotate Shape Facing | `R` |
| Select Hotbar Slot | `1` – `9` |
| Focus Companion Chat / World Radar | `T` / `M` |
| Paste Ephemeral Screenshot in Chat | `Ctrl+V` (inside chat) or Drag & Drop / Image button |
| Controls Guide / Settings | `H` / `Settings` button |

---

## Architecture Overview

```text
├── LICENSE                           # Proprietary license — All Rights Reserved (code & assets)
├── LICENSE-ASSETS                    # Historical CC BY-NC-SA 4.0 text, retained for prior copies only
├── NOTICE                            # Required attribution & proprietary copyright notice (Md. Abir Hossain)
├── server.ts                         # Optional Express server + Vite dev middleware + server-side API routing
├── src/
│   ├── App.tsx                       # HUD, modals, hybrid browser/server routing, engine & device UI wiring
│   ├── types/game.ts                 # Block catalog, shapes, tool actions, audio/voice settings & save types
│   ├── components/
│   │   ├── CompanionChatDrawer.tsx   # Floating/resizable AI chat, voice quick-mute, screenshot paste/drop & models
│   │   ├── HotbarDock.tsx            # Resizable dock: Auto/Mine/Place/Use/Pick tools, 9-slot hotbar, shapes & materials
│   │   ├── DeviceTerminalModal.tsx   # Interactive MineOS Terminal, Calculator & 3D Display Editor UI
│   │   ├── WorldRadar.tsx            # Top-down live radar map & instant surface teleport
│   │   ├── MobileTouchControls.tsx   # Responsive on-screen joystick & action buttons for touch devices
│   │   ├── PWAInstallButton.tsx      # PWA install prompt & offline status badge
│   │   └── GameModals.tsx            # Settings (Graphics, Controls, AI & Audio, API Keys, About) & World Manager
│   ├── ai/
│   │   ├── companionOrchestrator.ts  # Shared browser- & server-compatible Gemini / Groq / OpenRouter AI orchestrator
│   │   ├── companionMemory.ts        # Persistent long-term rules & conversation digest memory
│   │   ├── companionVoice.ts         # Free bilingual (EN/BN) young-boy SpeechSynthesis voice engine
│   │   ├── userApiKeys.ts            # Per-PC browser localStorage manager for player-supplied BYOK API keys
│   │   ├── localHfClient.ts          # In-browser Transformers.js prompt builder & Web Worker bridge
│   │   └── localHfWorker.ts          # WebGPU/WASM inference Web Worker
│   ├── server/
│   │   └── modelRegistry.ts          # Live provider discovery, probing, cooldowns & compact OpenAI schema generator
│   └── world/
│       ├── VoxelGameEngine.ts        # Three.js renderer, player/vehicle physics, DDA raycasting, audio/env sync
│       ├── voxelWorld.ts             # Dirty-bucket InstancedMesh world, Uint8Array collision grids, 3D DDA, 25+ strata
│       ├── companionActor.ts         # Embodied AI actor, smart steering, scaffolding, carrying, verified reporting
│       ├── redstoneSystem.ts         # Real-time Redstone propagation, repeaters, lamps, swinging iron doors & pistons
│       ├── customObjects.ts          # Composite animated vehicles & live CanvasTexture 3D digital devices
│       ├── botManager.ts             # Autonomous NPC bots (guard, builder, miner, farmer, villager)
│       ├── actionParser.ts           # Strict tool-call & JSON action sanitizer/validator
│       ├── textures.ts               # Procedural pixel-art CanvasTexture & door/lamp material generator
│       └── sound.ts                  # Web Audio procedural SFX, felt-piano ambient soundtrack & weather noise
```

---

## Deploy to Cloudflare Pages from GitHub (No Local Install Required)

You can host **MineAI World** directly on **Cloudflare Pages** so anyone can open the live URL and play immediately without downloading a ZIP or running `npm run dev`:

1. Push this repository to **GitHub**.
2. Open **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git** and pick your repository.
3. Configure the build settings:
   - **Framework preset**: `Vite` (or `None`)
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Leave Cloudflare environment variables **empty**—you do **not** need to put your private API keys on the server.
5. **How each player connects their own API key**:
   - Inside the game, click **Settings → API Keys** (or the key icon next to the model selector in Companion Chat).
   - Paste a **Google Gemini**, **Groq**, or **OpenRouter** API key and click **Save Keys & Connect**.
   - Each visitor's key is saved strictly inside **their own PC's browser (`localStorage`)** and talks directly to the AI provider over HTTPS—never shared with the site host or other players.
   - Anyone without a cloud API key can still play right away using the built-in **Free Browser Local AI** (`Gemma 3 1B` / `Qwen 2.5 1.5B`).

---

## Local Development & Optional Server Environment Variables (`.env`)

If running locally with Express (`npm run dev`), you may optionally copy `.env.example` to `.env`:

```env
GEMINI_API_KEY=
GROQ_API_KEY=
OPENROUTER_API_KEY=
```

Browser-saved keys in **Settings → API Keys** always stay local to that player's browser. Even without any cloud API keys, the **Local Browser AI** models work directly in your browser.

---

## License & Copyright

```text
Required Notice: Copyright (c) 2026 Md. Abir Hossain (https://github.com/hossainabirdev)
```

Copyright (c) 2026 Md. Abir Hossain. All Rights Reserved.
Ownership fingerprint: `MAC-AH-2026-0FE938B72DACA833`

Current versions of this project — source code and creative/visual assets
alike — are **proprietary** under the [LICENSE](./LICENSE) in this
repository. This is NOT open source. You may view the source for learning
and personal, non-commercial use only. Commercial use, copying or
redistribution, modification or derivative works, rewriting/porting
(including with AI assistance), hosting/deploying for others, rebranding,
selling/sublicensing, and removing copyright/fingerprint notices are
strictly prohibited without prior written permission from Md. Abir Hossain.
See [NOTICE](./NOTICE) for the full notice. Protected under the Copyright
Act, 2023 of Bangladesh (Act No. 34 of 2023), the Berne Convention, the WIPO
Copyright Treaty, the USA Copyright Act and DMCA, the GitHub DMCA Takedown
Policy, and Google Play Developer Program Policies on intellectual property.

**License history / prior releases:** Earlier versions of this project were made available under the PolyForm Noncommercial License 1.0.0 (code) and CC BY-NC-SA 4.0 (assets). This licensing change does not revoke rights already granted: anyone who obtained a copy under those licenses retains the rights granted under them for that copy, subject to those licenses' terms. Current and future versions are proprietary under `LICENSE`. The CC BY-NC-SA 4.0 text in
[LICENSE-ASSETS](./LICENSE-ASSETS) is retained for those prior copies; it
does not license current versions.
