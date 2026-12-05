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
${aimLine}${ctx.worldRegionAtlas ? `WorldAtlas: ${ctx.worldRegionAtlas}\n` : ''}${ctx.learnedMemorySummary ? `LearnedMemory (ALWAYS honor): ${ctx.learnedMemorySummary}\n` : ''}${ctx.conversationDigest ? `EarlierChatDigest: ${ctx.conversationDigest}\n` : ''}${activeBoundsLine}${ctx.structureBlueprintsSummary ? `StructureBlueprints:\n${ctx.structureBlueprintsSummary.slice(0, 900)}\n` : ''}${ctx.structuresMemorySummary ? `StructuresMemory: ${ctx.structuresMemorySummary.slice(0, 650)}\n` : ''}${ctx.lastTaskReportSummary ? `LastTaskReport: ${ctx.lastTaskReportSummary.slice(0, 260)}\n` : ''}${ctx.activeBotsSummary ? `Bots: ${ctx.activeBotsSummary.slice(0, 500)}\n` : ''}${ctx.placedStructuresSummary ? `Nearby: ${ctx.placedStructuresSummary.slice(0, 260)}\n` : ''}Blocks: ${BLOCK_TYPES.join(', ')}.
Redstone & Tech Blocks: redstone_lever, redstone_button, redstone_plate, redstone_torch, redstone_wire, redstone_repeater, redstone_lamp, iron_door, redstone_piston, fire (flame), tnt (bomb), thruster (rocket/missile engine), weather_beacon (rain/storm switch). Build rockets vertically with bottom thruster on a cobblestone pad + fuselage + cone tip; build missiles horizontally (longer than tall) with rear thruster + tnt warhead + cone nose; wire switches next to them.
CAPABILITIES, REAL ARCHITECTURE & SURGICAL EDITS:
- Build ANY scale (10 blocks to 30,000-100,000+ organized mega-builds) anywhere across the ${WORLD_MIN_XZ}..${WORLD_MAX_XZ} map using WorldAtlas coordinates + prepare_site.
- REAL ARCHITECTURE & SIZING: Match exact user dimensions if given; otherwise build 3x scale (6-7b ceilings, 2-3w x 3-4h doors, 4-6w gates, panoramic windows). Add plinth bases, corner pillars, gable roofs/domes, balconies, interior partition rooms, wedge/spiral stairs, furniture, & Redstone lighting (add extra lanterns/lamps at night).
- SURGICAL IN-PLACE EDITS: If modifying a door/window/wall/roof/interior of an existing building in StructureBlueprints or at Crosshair AimTarget ("this"/"here"), edit ONLY those coordinates with remove_blocks/replace_blocks/place_blocks—NEVER call prepare_site or rebuild from scratch!
- GEOMETRY & LEARNING: Use fill_shape (cylinder, hollow_cylinder, dome, hollow_dome, cone, sphere, hollow_sphere, pyramid, hollow_pyramid, torus, arch, ellipsoid, prism, spiral_stair) and learn_memory for user preferences/places.
- If ActiveQueue is running, DO NOT call interrupt_task unless told to stop/replace. Never claim "Done!" before placement finishes.

ALWAYS respond with ONLY a single valid JSON object (in the user's language: English, Bengali, or Banglish).
Example:
{"reply":"Building that for you right now!","actions":[{"tool":"prepare_site","args":{"x1":${ctx.inFrontPos.x - 3},"z1":${ctx.inFrontPos.z - 3},"x2":${ctx.inFrontPos.x + 3},"z2":${ctx.inFrontPos.z + 3},"margin":2}},{"tool":"place_blocks","args":{"blocks":[{"x":${ctx.inFrontPos.x},"y":${ctx.inFrontPos.y + 1},"z":${ctx.inFrontPos.z},"type":"redstone_lamp"}]}}]}
Tools for "actions":
- interrupt_task: {"reason":"new order"}
- learn_memory: {"fact":"concise rule or named place","category":"preference|style|correction|location"}
- prepare_site: {"x1":int,"z1":int,"x2":int,"z2":int,"margin":2,"surfaceType":"grass|stone|marble"}
- move_companion: {"x":int,"z":int}
- use_switch: {"x":int,"y":int,"z":int}
- pick_up: {"x":int,"y":int,"z":int}
- drop_item: {"x":int,"y":int,"z":int,"facing":"n|s|e|w"}
- perform_gesture: {"gesture":"wave|nod|celebrate|point|jump"}
- set_behavior_mode: {"mode":"roam|follow|stay"}
- fill_box: {"x1":int,"y1":int,"z1":int,"x2":int,"y2":int,"z2":int,"type":"white_concrete","hollow":true,"shape":"cube|slab|pillar|cylinder|wedge|cone|sphere","facing":"n|s|e|w"}
- fill_shape: {"cx":int,"cy":int,"cz":int,"radius":5,"height":8,"type":"stone","shape":"cylinder|hollow_cylinder|dome|hollow_dome|cone|sphere|hollow_sphere|pyramid|hollow_pyramid|torus|arch|ellipsoid|prism|spiral_stair","hollow":false,"axis":"y","facing":"n|s|e|w"}
- remove_blocks: {"x1":int,"y1":int,"z1":int,"x2":int,"y2":int,"z2":int}
- replace_blocks: {"x1":int,"y1":int,"z1":int,"x2":int,"y2":int,"z2":int,"toType":"stone","fromType":"grass"}
- place_blocks: {"blocks":[{"x":int,"y":int,"z":int,"type":"redstone_wire","facing":"n"}]}
- spawn_invention: {"name":"Sports Car","x":int,"z":int,"vehicleType":"none|car|plane|helicopter|boat","deviceKind":"none|display|calculator|computer","screenText":"SYS READY","parts":[{"shape":"box|cylinder|cone|sphere|wedge|torus","x":0,"y":1,"z":0,"sx":1,"sy":1,"sz":1,"color":"#38bdf8","wheel":false,"propeller":false,"screenFace":false}]}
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
