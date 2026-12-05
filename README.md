# MineAI World — Embodied 3D Voxel Sandbox & Experimental AI Companion

**MineAI World** is an interactive 3D voxel sandbox and embodied-agent playground built with Three.js, React, Express, and multi-provider AI orchestration. Instead of treating AI as a detached text chatbot, MineAI World gives the AI a **physical 3D body inside the voxel world**—with real terrain collision, obstacle navigation, scaffolding, Redstone engineering, object carrying, and verifiable world memory.

---

## What Makes MineAI World Special & Experimental

Most AI games bolt a text prompt onto static spawns. MineAI World explores **Embodied Spatial Intelligence**:

1. **Physically Embodied AI Actor (`CompanionActor`)**
   - The AI inhabits an articulated 3D character that walks, climbs, swims, steps aside when pushed, builds temporary scaffolds for tall roofs, clears and levels terrain pads (`prepare_site`), and physically carries blocks or inventions in its hands.
   - **Smart Obstacle Steering**: Multi-angle fan steering with wall-following hysteresis lets the companion navigate around trees, buildings, and cliffs—and gracefully breach/repair or step out if boxed in.
   - **Four Body Modes**:
     - `Free Will (roam)`: Autonomous exploration, biome awareness, and natural greetings.
     - `Follow`: Walks beside you across rivers, hills, and bridges.
     - `Stay`: Holds position on watch.
     - `Manual (pilot)`: Take direct `WASD + Space` third-person control of the companion's body.

2. **Verified Execution & Persistent Structure Memory**
   - Every structure built in the world is indexed in **Structure Memory** with its exact 3D bounding box `(x1, y1, z1)..(x2, y2, z2)`, material breakdown, and completion status (`completed`, `partial`, or `interrupted`).
   - When you send follow-up instructions ("add a balcony", "wire a lamp inside", "finish what you started"), the AI reads its own built history so it **builds onto or beside existing creations instead of accidentally demolishing them**.
   - After physical block placement finishes in the 3D engine, a **Verified World Report** logs the exact blocks placed/removed and coordinates actually committed to the world—no hallucinated completion claims.

3. **Real-Time Redstone Electricity Engine (`RedstoneSystem`)**
   - Full voxel circuit simulation with signal strength propagation (range 15, `±1 Y` stair-stepping), solid-block conduction, and 2-tick repeater clocks:
     - **Sources**: `redstone_torch`, `redstone_lever`, `redstone_button`, `redstone_plate` (auto-triggers when Player, Companion, or Bots step on it).
     - **Transmission**: `redstone_wire`, `redstone_repeater` (directional, clock loops).
     - **Machines**: `redstone_lamp`, `iron_door` (electronic solid/passable state), `redstone_piston` (pushes up to 4 blocks and retracts).
   - Both the **Player** and the **AI Companion** can flip switches, press buttons, and pick up/carry/drop blocks or inventions.

4. **Procedural 3D Inventions & Autonomous NPC Bots**
   - Beyond voxel blocks (with 7 shapes: `cube`, `slab`, `pillar`, `cylinder`, `wedge`, `cone`, `sphere` and 4 facings), the AI can engineer composite moving 3D inventions (`spawn_invention` with spinning rotors and bobbing parts) and summon autonomous NPC bots (`guard`, `builder`, `miner`, `farmer`, `villager`) with physics and patrol/work commands.

5. **Hybrid Multi-Provider + In-Browser Local AI Brain**
   - **Cloud Routing (`server.ts` + `modelRegistry.ts`)**: Live model discovery, health probing, cooldown management, and high-reasoning invocation across **Google Gemini**, **Groq LPU**, and **OpenRouter Free** models.
   - **Zero-Key Browser AI (`src/ai/localHfClient.ts` + `localHfWorker.ts`)**: Runs `Gemma 3 1B` or `Qwen 2.5 1.5B` directly inside a Web Worker via WebGPU/WASM using `@huggingface/transformers` with zero API keys required.

---

## Experimental Ideas to Push Even Further

- **Collaborative Co-Building**: Have the player mark a corner with a block and ask the AI to mirror, roof, or wire the rest of the blueprint.
- **Voice-to-Action Embodiment**: Connect live speech input so talking to your companion feels like directing an on-site builder friend.
- **Persistent Multi-Agent Villages**: Assign specialized builder, miner, and guard bots that maintain roads, repair walls, and patrol Redstone-gated settlements.
- **Visual World Perception**: Feed periodic first-person/companion camera snapshots to multimodal models so the AI can visually inspect aesthetics and symmetry.

---

## Controls

| Action | Key / Input |
|---|---|
| Move / Strafe | `W A S D` or Arrow Keys |
| Sprint / Fly Down | `Shift` |
| Jump / Swim / Fly Up | `Space` |
| Toggle Fly Mode | `F` |
| Camera Mode (`1st` / `3rd` / `Orbit`) | `V` |
| Lock / Unlock Mouse | `L` / `Esc` |
| Mine / Place Block | `Left-Click` / `Right-Click` (or use `Auto / Mine / Place` dock) |
| Use Switch / Lever / Button / Door | `E` or `Use` tool mode |
| Pick Up / Carry / Drop Block or Invention | `G` or `Pick` tool mode |
| Rotate Shape Facing | `R` |
| Select Hotbar Slot | `1` – `9` |
| Focus / Toggle Companion Chat | `T` / `M` |
| Controls Guide / Settings | `H` / `Settings` button |

---

## Architecture Overview

```text
├── server.ts                      # Express API + Vite dev middleware + multi-provider AI orchestration
├── src/
│   ├── App.tsx                    # Top HUD, modals, chat lifecycle, engine state wiring
│   ├── types/game.ts              # Block catalog, shapes, tool actions, settings, save & memory types
│   ├── components/
│   │   ├── CompanionChatDrawer.tsx # Draggable/resizable floating AI chat, body modes & model picker
│   │   ├── HotbarDock.tsx         # Tool modes (Auto/Mine/Place/Use/Pick), 9-slot hotbar, shape & material drawers
│   │   └── GameModals.tsx         # Settings modal & World Save/Load/New World manager
│   ├── ai/
│   │   ├── localHfClient.ts       # In-browser Transformers.js prompt builder & worker bridge
│   │   └── localHfWorker.ts       # WebGPU/WASM inference Web Worker
│   ├── server/
│   │   └── modelRegistry.ts       # Live provider discovery, probing, cooldowns & OpenAI schema compactor
│   └── world/
│       ├── VoxelGameEngine.ts     # Three.js renderer, player/camera physics, raycasting, pick/carry, save/load
│       ├── voxelWorld.ts          # InstancedMesh chunkless voxel store, terrain biomes, structure memory, world diff
│       ├── companionActor.ts      # Embodied AI actor, smart steering, scaffolding, carrying, verified reporting
│       ├── redstoneSystem.ts      # Real-time Redstone signal propagation, repeaters, lamps, doors & pistons
│       ├── customObjects.ts       # Composite animated 3D inventions with capsule collision
│       ├── botManager.ts          # Autonomous NPC bots (guard, builder, miner, farmer, villager)
│       ├── actionParser.ts        # Strict tool-call & JSON action sanitizer/validator
│       ├── textures.ts            # Procedural pixel-art CanvasTexture generator
│       └── sound.ts               # Web Audio procedural sound effects
```

---

## Environment Variables (`.env`)

Copy `.env.example` to `.env` (or configure in **Settings > Secrets**) to enable cloud models:

```env
GEMINI_API_KEY=
GROQ_API_KEY=
OPENROUTER_API_KEY=
```

Even without any cloud API keys, the **Local Browser AI** models work directly in your browser.
