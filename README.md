# MineAI World — Embodied 3D Voxel Sandbox & Autonomous AI Companion

**MineAI World** is a real-time 3D voxel sandbox and embodied-agent playground built with Three.js, React, Express, and hybrid cloud + browser AI orchestration. Instead of bolting a detached text chatbot onto a static game, MineAI World gives the AI a **physical 3D body inside the world**—complete with terrain physics, Redstone electrical engineering, drivable vehicles, live interactive 3D computers, visual screenshot debugging, and persistent spatial memory.

---

## Key Features & Player Benefits

### 1. Physically Embodied AI Architect (`CompanionActor`) & Grand Scale
- **Natural Real-Time Building Flow**: When given an idea or blueprint, your AI companion instantly designs a solution and physically walks, climbs, bridges, and places/mines blocks in real time—complete with adjustable build speed (`0.5x` – `3.0x`) and temporary scaffolding for tall roofs.
- **Grand 3× Body-Scale Proportions by Default**: Houses, villas, gates, rooms, ceilings (6–7 blocks per floor), and panoramic windows are engineered cleanly at ~3× companion scale so interiors feel spacious and walk-through ready (overridden seamlessly whenever you specify exact custom dimensions).
- **Expanded World (`257 × 257 × 57`) with Pre-Leveled Central Plain**: Features a generous ~60×60 flat grassy central plaza right around spawn for immediate monumental construction, surrounded by winding rivers, bridges, pine mountains, woodlands, desert dunes, and harbor coves.
- **Smart Obstacle Steering**: Multi-angle fan steering with wall-following hysteresis lets the companion navigate around trees, cliffs, doors, and buildings cleanly—or step aside when pushed.
- **Four Body Modes**:
  - `Free Will (roam)`: Autonomous exploration, biome awareness, and natural greetings.
  - `Follow`: Walks beside you across hills, rivers, and bridges.
  - `Stay`: Holds position on watch.
  - `Manual (pilot)`: Direct `WASD + Space` third-person control of the companion's body.
- **Physical Hand Interaction**: Both you and the companion can flip switches/buttons (`use_switch` / `[E]`), and pick up, carry, or relocate blocks and inventions (`pick_up` / `drop_item` / `[G]`).

### 2. Seamless Mid-Task Continuity & Verified Spatial Memory
- **Zero-Interruption Multi-Tasking**: Send a new instruction *while* the companion is halfway through constructing a villa ("add a rooftop lamp circuit", "put a car in the driveway") and it **keeps building smoothly without pausing or canceling** the ongoing task—automatically reading live `ActiveBounds` to plan alongside or extend the active project. (Only explicit stop/cancel/replace requests pause or clear the queue.)
- **Persistent Structure Memory & Verified Reports**: Every creation is indexed with its exact `(x1,y1,z1)..(x2,y2,z2)` bounding box, materials, and status (`completed` / `partial` / `interrupted`). Once physical placement finishes, a **Verified World Report** logs what was actually committed to the world—preventing hallucinated progress or accidental demolition of existing structures.

### 3. Ephemeral Screenshot Paste & Visual Debugging
- **Paste (`Ctrl+V`), Drag-Drop, or Attach Screenshots**: Take a screenshot of any building glitch, unlit room, Redstone gap, or layout issue and drop/paste it directly into the Companion Chat input.
- **Auto-Removing Privacy & Speed**: The AI inspects the screenshot with multimodal vision to diagnose what it sees and immediately run fixes—and the image **automatically deletes itself upon sending**, never bloating chat history or slowing down subsequent turns.

### 4. Real-Time Redstone Electricity & Autonomous Modern Tech
- **Full Voxel Circuit Simulation (`RedstoneSystem`)**:
  - **Sources**: `redstone_lever` (toggle), `redstone_button` (timed pulse), `redstone_plate` (step-triggered by Player, Companion, or Bots), and `redstone_torch` (always ON).
  - **Transmission**: `redstone_wire` (15-block reach + `±1 Y` stair-stepping + solid-block conduction) and directional `redstone_repeater` (signal extension & 2-tick clock loops).
  - **Machines**: `redstone_lamp` (warm glowing illumination), `iron_door` (physically swings 90° open flush to the jamb when energized), and `redstone_piston` (pushes up to 4 blocks and retracts).
- **Proactive Tech Engineering by AI**: When asked to build modern houses, villas, labs, or bases, the AI autonomously designs and wires working Redstone utilities—doorway levers/buttons linked to ceiling/exterior `redstone_lamp`s, pressure-plate smart doors, and indoor `MineOS` workstations—without needing to be micromanaged.

### 5. Drivable Vehicles & Live 3D Computers / Calculators
- **Engineered Vehicles (`spawn_invention`)**: Build and drive custom cars, boats, planes, and helicopters. Walk close and press `[E]` to enter/exit:
  - Steerable front wheels (`steerable:true`), rotating tires (`wheel:true`), spinning nose propellers or helicopter overhead rotors (`propeller:true`), glowing headlights/taillights, and aerial `Space` / `Shift` flight controls.
- **Working 3D Digital Devices**: The AI can construct desks, monitors, calculators, and smart wall displays (`deviceKind`: `computer` | `calculator` | `display`) rendered via live `CanvasTexture`. Press `[E]` up close to open the interactive **MineOS Terminal**, **Scientific Calculator**, or **Display Editor**—every command or calculation updates the 3D in-world screen live.

### 6. Smooth Engine Performance & Fast Loading
- **Zero-Allocation Hot Paths**: Contiguous `Uint8Array` solid/opaque lookup grids replace string-key map checks during physics, movement, and lighting.
- **Dirty-Bucket `InstancedMesh` Syncing**: Block edits rebuild only affected material/shape buckets instead of rescanning the full 160,000+ block volume, while non-opaque Redstone placements skip neighbor stone/grass rebuilds.
- **3D DDA Voxel Raycasting**: Instant analytical ray-voxel intersection (with accurate sub-voxel bounds for slabs, wires, buttons, levers, repeaters, and swung doors) replaces heavy per-frame CPU triangle raycasting.
- **Crisp Textures & Tuned Shadows**: Sharp `NearestFilter` pixel textures without mipmap upload stalls, capped pixel ratio, streamlined shadow cascades, and deduplicated HUD updates keep framerate smooth.

### 7. Customizable Floating Workspace, Worlds & Hybrid AI
- **Resizable Floating Chat & Hotbar Dock**: Drag and resize the Companion Chat drawer, resize the bottom hotbar dock smoothly, and toggle contextual `[E]` / `[G]` interaction prompts near switches, doors, pickups, vehicles, and devices.
- **World Save / Load / Export & Settings**: Persistent multi-slot local world saves, new world reset, JSON world export/import, and quick access to FOV, render distance, sound volume, camera sensitivity, and AI build speed.
- **Hybrid Cloud + Zero-Key Local AI**: Live discovery and smart vision-aware routing across **Google Gemini**, **Groq LPU**, and **OpenRouter Free** models, plus built-in **WebGPU/WASM Browser AI** (`Qwen 2.5 1.5B` / `Gemma 3 1B`) that runs offline with zero API keys.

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
| Focus / Toggle Companion Chat | `T` / `M` |
| Paste Ephemeral Screenshot in Chat | `Ctrl+V` (inside chat) or Drag & Drop / Image button |
| Controls Guide / Settings | `H` / `Settings` button |

---

## Architecture Overview

```text
├── server.ts                         # Optional Express server + Vite dev middleware + server-side API routing
├── src/
│   ├── App.tsx                       # HUD, modals, hybrid browser/server routing, engine & device UI wiring
│   ├── types/game.ts                 # Block catalog, shapes, tool actions, image payloads, save & memory types
│   ├── components/
│   │   ├── CompanionChatDrawer.tsx   # Floating/resizable AI chat, ephemeral screenshot paste/drop, body modes & model picker
│   │   ├── HotbarDock.tsx            # Resizable dock: Auto/Mine/Place/Use/Pick tools, 9-slot hotbar, shapes & materials
│   │   ├── DeviceModal.tsx           # Interactive MineOS Terminal, Calculator & 3D Display Editor UI
│   │   └── GameModals.tsx            # Settings modal (incl. browser-only API Keys tab) & World Save/Load/Import/New World manager
│   ├── ai/
│   │   ├── companionOrchestrator.ts  # Shared browser- & server-compatible Gemini / Groq / OpenRouter AI orchestrator
│   │   ├── userApiKeys.ts            # Per-PC browser localStorage manager for player-supplied BYOK API keys
│   │   ├── localHfClient.ts          # In-browser Transformers.js prompt builder & Web Worker bridge
│   │   └── localHfWorker.ts          # WebGPU/WASM inference Web Worker
│   ├── server/
│   │   └── modelRegistry.ts          # Live provider discovery, probing, cooldowns & compact OpenAI schema generator
│   └── world/
│       ├── VoxelGameEngine.ts        # Three.js renderer, player/vehicle physics, DDA raycasting, pick/carry, save/load
│       ├── voxelWorld.ts             # Dirty-bucket InstancedMesh world, Uint8Array collision grids, 3D DDA raycaster, biomes
│       ├── companionActor.ts         # Embodied AI actor, smart steering, scaffolding, carrying, verified reporting
│       ├── redstoneSystem.ts         # Real-time Redstone propagation, repeaters, lamps, swinging iron doors & pistons
│       ├── customObjects.ts          # Composite animated vehicles & live CanvasTexture 3D digital devices
│       ├── botManager.ts             # Autonomous NPC bots (guard, builder, miner, farmer, villager)
│       ├── actionParser.ts           # Strict tool-call & JSON action sanitizer/validator
│       ├── textures.ts               # Procedural pixel-art CanvasTexture & door/lamp material generator
│       └── sound.ts                  # Web Audio procedural sound effects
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
