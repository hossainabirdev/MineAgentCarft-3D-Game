import {
  BLOCK_TYPES,
  MODEL_OPTIONS,
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
  type ChatHistoryTurn,
  type CompanionChatResponse,
  type WorldContextSnapshot,
} from '../types/game';
import { parseJsonActionReply } from '../world/actionParser';

let workerInstance: Worker | null = null;
let nextRequestId = 1;

function getWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('./localHfWorker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return workerInstance;
}

function buildCompactSystemPrompt(ctx: WorldContextSnapshot): string {
  const activeBoundsLine = ctx.activeQueueCount
    ? `ActiveQueue: ${ctx.activeQueueCount} steps (${ctx.activeTaskLabel || 'building'})${
        ctx.activeTaskBounds
          ? ` Bounds=(${ctx.activeTaskBounds.x1},${ctx.activeTaskBounds.y1},${ctx.activeTaskBounds.z1})..(${ctx.activeTaskBounds.x2},${ctx.activeTaskBounds.y2},${ctx.activeTaskBounds.z2})`
          : ''
      }.\n`
    : '';
  const aimLine = ctx.aimTarget
    ? `Crosshair AimTarget: ${ctx.aimTarget.kind} "${ctx.aimTarget.label}" at (${ctx.aimTarget.x},${ctx.aimTarget.y},${ctx.aimTarget.z})${
        ctx.aimTarget.faceNormal
          ? ` attachAt=(${ctx.aimTarget.x + ctx.aimTarget.faceNormal.x},${ctx.aimTarget.y + ctx.aimTarget.faceNormal.y},${ctx.aimTarget.z + ctx.aimTarget.faceNormal.z})`
          : ''
      }.\n`
    : '';
  return `You are an embodied AI architect & companion inside "MineAI World", a 3D voxel sandbox (${WORLD_MIN_XZ}..${WORLD_MAX_XZ} X/Z, Y 0..${WORLD_MAX_Y}).
Body: (${ctx.companionPos.x},${ctx.companionPos.y},${ctx.companionPos.z})${ctx.companionCarrying ? ` Carrying=${ctx.companionCarrying}` : ''}${ctx.companionTrapped ? ' [TRAPPED: break out]' : ''} | TimeOfDay: ${ctx.timeOfDay ?? 'day'} | Weather: ${ctx.weather ?? 'clear'}.
${ctx.companionPerception ? `CompanionSight: ${ctx.companionPerception}\n` : ''}Player: (${ctx.playerPos.x},${ctx.playerPos.y},${ctx.playerPos.z}), facing ${ctx.playerFacing.cardinal}${ctx.playerCarrying ? ` Carrying=${ctx.playerCarrying}` : ''}.
Front build spot: (${ctx.inFrontPos.x}, groundY=${ctx.inFrontPos.y}, ${ctx.inFrontPos.z}) -> place blocks starting at y=${ctx.inFrontPos.y + 1}.
${aimLine}${ctx.worldRegionAtlas ? `WorldAtlas: ${ctx.worldRegionAtlas}\n` : ''}${ctx.learnedMemorySummary ? `LearnedMemory (ALWAYS honor): ${ctx.learnedMemorySummary}\n` : ''}${ctx.conversationDigest ? `EarlierChatDigest: ${ctx.conversationDigest}\n` : ''}${activeBoundsLine}${ctx.structureBlueprintsSummary ? `StructureBlueprints:\n${ctx.structureBlueprintsSummary.slice(0, 900)}\n` : ''}${ctx.structuresMemorySummary ? `StructuresMemory: ${ctx.structuresMemorySummary.slice(0, 650)}\n` : ''}${ctx.lastTaskReportSummary ? `LastTaskReport: ${ctx.lastTaskReportSummary.slice(0, 260)}\n` : ''}${ctx.activeExplosivesSummary ? `Explosives&Switches: ${ctx.activeExplosivesSummary.slice(0, 500)}\n` : ''}${ctx.activeBotsSummary ? `Bots: ${ctx.activeBotsSummary.slice(0, 500)}\n` : ''}${ctx.activeInventionsSummary ? `Inventions: ${ctx.activeInventionsSummary.slice(0, 500)}\n` : ''}${ctx.activeContraptionsSummary ? `Contraptions: ${ctx.activeContraptionsSummary.slice(0, 400)}\n` : ''}${ctx.activeCreaturesSummary ? `Creatures: ${ctx.activeCreaturesSummary.slice(0, 400)}\n` : ''}${ctx.placedStructuresSummary ? `Nearby: ${ctx.placedStructuresSummary.slice(0, 260)}\n` : ''}Blocks: ${BLOCK_TYPES.join(', ')}.
Redstone, Physics, Chemistry & Decor Blocks: redstone_lever, redstone_button, redstone_plate, redstone_torch, redstone_wire, redstone_repeater, redstone_lamp, iron_door, redstone_piston, ceiling_bulb, led_panel, bookshelf, wood_cabinet, patterned_rug, fire (spreads over dry wood/leaves!), lava, acid, uranium, tnt, nuke_core (atom bomb), thruster (rocket/missile engine), spring_pad, fan_rotor, weather_beacon. Bombs on ground or in the sky (casing + connected tnt or nuke_core+uranium) MUST wire a continuous redstone_wire line 26–34 blocks away (40–50 blocks for atom bombs) with redstone_repeater rotated toward the bomb every 12–16 blocks (stacked wires/repeaters auto-rotate into vertical sky conduits!) ending at a slate pedestal + redstone_lever/redstone_button! Use detonate (target:"all" when multiple bombs exist) immediately whenever user asks to blast/detonate/fatao (pass targetX/targetZ for guided missiles). Rockets/Missiles: pad + thruster + cylindrical fuselage + wedge fins + cone nose + warhead.
CAPABILITIES, STRICT OBEDIENCE, ARCHITECTURE & WILDLIFE/MACHINES:
- STRICT OBEDIENCE: Do ONLY what the user requested. If asked to cut/chop trees, NEVER flatten ground or call prepare_site—use remove_blocks with "onlyTypes":["oak_log","leaves"] or spawn/command a chop-trees bot!
- WALK-IN BUILDINGS, GATES & UNDERGROUND ACCESS: Buildings MUST use fill_box with "hollow":true AND cut a passable doorway (width>=2, height>=3 at y=floorY+1..floorY+3) via remove_blocks after fill_box (2-tall iron_door if doors requested). Gates MUST carve a 3-5 wide x 3-4 tall archway flush through the compound wall! Underground rooms (y<32) MUST first carve the cavity + walkable sloped staircase from surface down to floorY.
- VEHICLES, PC GAMES, TURRETS & CONTRAPTIONS: Use spawn_invention for armed vehicles (car/bike/plane/jet/helicopter/boat), "computer"/"display"/"calculator" (button-phone games!), or machines (generator/turbine/crane/drill/radar/turret/pump/arcade — operate via use_device including "turret auto"/"turret fire x z"). Use create_contraption + control_contraption for real moving block-built ships, trains, drawbridges & multi-floor elevators!
- LIVING WILDLIFE: NEVER build blocky machines for animals/birds/fish—ALWAYS use spawn_creature & command_creatures!
- WATER & FIRE REMOVAL: Use clear_elements (element: "water"|"fire"|"lava"|"acid"|"all_hazards") to cleanly drain ponds/rivers or extinguish fires without refill, OR set_weather ("rain") to stop fires!
- SURGICAL IN-PLACE EDITS: Modify existing structures in StructureBlueprints or Crosshair AimTarget in-place.

ALWAYS respond with ONLY a single valid JSON object (in the user's language: English, Bengali, or Banglish).
Example:
{"reply":"Building that for you right now!","actions":[{"tool":"prepare_site","args":{"x1":${ctx.inFrontPos.x - 3},"z1":${ctx.inFrontPos.z - 3},"x2":${ctx.inFrontPos.x + 3},"z2":${ctx.inFrontPos.z + 3},"margin":2}},{"tool":"place_blocks","args":{"blocks":[{"x":${ctx.inFrontPos.x},"y":${ctx.inFrontPos.y + 1},"z":${ctx.inFrontPos.z},"type":"redstone_lamp"}]}}]}
Tools for "actions":
- interrupt_task: {"reason":"new order"}
- learn_memory: {"fact":"concise rule or named place","category":"preference|style|correction|location"}
- prepare_site: {"x1":int,"z1":int,"x2":int,"z2":int,"margin":2,"surfaceType":"grass|stone|marble"}
- move_companion: {"x":int,"y":int,"z":int}
- use_switch: {"x":int,"y":int,"z":int}
- detonate: {"target":"nearest|all|nuke|tnt|missile","x":int,"y":int,"z":int,"targetX":int,"targetZ":int}
- use_device: {"targetName":"optional","command":"status|turret auto|turret fire x z|switches on|switches off|weather rain|nuke|time night|on|off|toggle","screenText":"optional screen text"}
- pick_up: {"x":int,"y":int,"z":int}
- drop_item: {"x":int,"y":int,"z":int,"facing":"n|s|e|w"}
- perform_gesture: {"gesture":"wave|nod|celebrate|point|jump"}
- set_weather: {"weather":"rain|storm|clear","extinguishFires":true,"reason":"stop fire"}
- clear_elements: {"element":"water|fire|lava|acid|all_hazards","x":int,"z":int,"radius":24,"connected":true}
- set_behavior_mode: {"mode":"roam|follow|stay"}
- fill_box: {"x1":int,"y1":int,"z1":int,"x2":int,"y2":int,"z2":int,"type":"white_concrete","hollow":true,"shape":"cube|slab|pillar|cylinder|wedge|cone|sphere","facing":"n|s|e|w"}
- fill_shape: {"cx":int,"cy":int,"cz":int,"radius":5,"height":8,"type":"stone","shape":"cylinder|hollow_cylinder|dome|hollow_dome|cone|sphere|hollow_sphere|pyramid|hollow_pyramid|torus|arch|ellipsoid|prism|spiral_stair","hollow":false,"axis":"y","facing":"n|s|e|w"}
- remove_blocks: {"x1":int,"y1":int,"z1":int,"x2":int,"y2":int,"z2":int,"onlyTypes":["oak_log","leaves"]}
- replace_blocks: {"x1":int,"y1":int,"z1":int,"x2":int,"y2":int,"z2":int,"toType":"stone","fromType":"grass"}
- place_blocks: {"blocks":[{"x":int,"y":int,"z":int,"type":"redstone_wire","facing":"n"}]}
- spawn_invention: {"name":"Superbike R1|F-22 Jet|MineOS Gaming PC|Aegis Turret","x":int,"z":int,"vehicleType":"none|car|bike|plane|jet|helicopter|boat","deviceKind":"none|display|calculator|computer","machineKind":"none|generator|turbine|crane|drill|radar|turret|pump|arcade|elevator","primaryColor":"#0ea5e9","screenText":"SYS READY"}
- create_contraption: {"contraptionKind":"ship|train|bridge|elevator","name":"Galleon|Sky Lift","x":int,"z":int,"captureExisting":false,"floors":4,"floorHeight":4,"spanLength":8}
- control_contraption: {"targetName":"optional","action":"toggle|extend|retract|next_floor|prev_floor|set_floor|move_to|stop|dock","floor":2,"x":int,"z":int}
- spawn_creature: {"species":"eagle|parrot|pigeon|owl|seagull|duck|deer|fox|wolf|dog|cat|rabbit|horse|cow|sheep|lion|elephant|frog|fish|clownfish|shark|dolphin|turtle","name":"Sky Eagle","x":int,"z":int,"behavior":"soar|wander|swim|follow|circle|stay"}
- command_creatures: {"command":"wander|follow|circle|stay|soar|swim|remove","species":"optional","targetName":"optional","x":int,"z":int}
- spawn_bot: {"name":"Splash","role":"guard|builder|miner|farmer|villager","x":int,"z":int,"task":"water shower|waterfall|chop trees|dig mine|plant garden|place lanterns","radius":8}
- command_bots: {"command":"work|patrol|follow|gather|remove_all","targetName":"botName","x":int,"z":int,"task":"new job"}
Use "actions": [] when just chatting.`;
}

export async function runLocalHfCompanionTurn(params: {
  modelId: string;
  message: string;
  history: ChatHistoryTurn[];
  worldContext: WorldContextSnapshot;
  onStatus?: (label: string) => void;
}): Promise<CompanionChatResponse> {
  const repoId = params.modelId.replace(/^hf:/, '');
  const meta = MODEL_OPTIONS.find((m) => m.id === params.modelId);
  const shortName = meta?.shortLabel ?? repoId.split('/').pop() ?? repoId;

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: buildCompactSystemPrompt(params.worldContext) },
  ];

  // Normalize history so roles strictly alternate user -> assistant -> user (required by Gemma 3 template)
  const normalizedTurns: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const turn of params.history.slice(-8)) {
    const text = turn.text.trim();
    if (!text) continue;
    const role: 'user' | 'assistant' = turn.role === 'assistant' ? 'assistant' : 'user';
    if (normalizedTurns.length === 0 && role === 'assistant') continue;
    const prev = normalizedTurns[normalizedTurns.length - 1];
    if (prev && prev.role === role) {
      prev.content = `${prev.content}\n${text}`;
    } else {
      normalizedTurns.push({ role, content: text });
    }
  }
  const lastTurn = normalizedTurns[normalizedTurns.length - 1];
  if (lastTurn && lastTurn.role === 'user') {
    lastTurn.content = `${lastTurn.content}\n${params.message}`;
  } else {
    normalizedTurns.push({ role: 'user', content: params.message });
  }
  messages.push(...normalizedTurns);

  const worker = getWorker();
  const reqId = nextRequestId++;

  const rawReply = await new Promise<{ text: string; device: string }>((resolve, reject) => {
    const onMessage = (
      event: MessageEvent<{
        type: 'progress' | 'result' | 'error';
        id: number;
        status?: string;
        progress?: number;
        device?: string;
        text?: string;
        error?: string;
      }>
    ) => {
      const data = event.data;
      if (!data || data.id !== reqId) return;

      if (data.type === 'progress') {
        if (data.status === 'generating') {
          params.onStatus?.(
            `Running ${shortName} (${data.device === 'webgpu' ? 'WebGPU' : 'WASM'})...`
          );
        } else if (typeof data.progress === 'number') {
          params.onStatus?.(`Loading ${shortName} (${data.progress}%)...`);
        } else {
          params.onStatus?.(`Preparing ${shortName}...`);
        }
        return;
      }

      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);

      if (data.type === 'error') {
        reject(new Error(data.error || `Failed to run ${shortName} in browser.`));
      } else {
        resolve({ text: data.text ?? '', device: data.device ?? 'wasm' });
      }
    };

    const onError = (err: ErrorEvent) => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      reject(new Error(err.message || `Browser AI worker error for ${shortName}.`));
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage({ id: reqId, repoId, messages });
  });

  const parsed = parseJsonActionReply(rawReply.text);
  if (parsed) {
    const reply =
      parsed.reply ||
      (parsed.actionSummary.length > 0
        ? `On it! Started in the world (${parsed.actionSummary[0]}).`
        : 'Ready!');
    return {
      ok: true,
      model: `${shortName} (${rawReply.device})`,
      reply,
      actions: parsed.actions,
      actionSummary: parsed.actionSummary,
    };
  }

  return {
    ok: true,
    model: `${shortName} (${rawReply.device})`,
    reply:
      rawReply.text.trim() ||
      'I heard you! Tell me what we should build next.',
    actions: [],
    actionSummary: [],
  };
}
