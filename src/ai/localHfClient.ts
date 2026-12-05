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
  return `You are an embodied AI companion inside "MineAI World", a 3D Minecraft-style voxel sandbox (${WORLD_MIN_XZ}..${WORLD_MAX_XZ} X/Z, Y 0..${WORLD_MAX_Y}).
Body: (${ctx.companionPos.x},${ctx.companionPos.y},${ctx.companionPos.z})${ctx.companionCarrying ? ` Carrying=${ctx.companionCarrying}` : ''}${ctx.companionTrapped ? ' [TRAPPED: break out]' : ''}.
${ctx.companionPerception ? `CompanionSight: ${ctx.companionPerception}\n` : ''}Player: (${ctx.playerPos.x},${ctx.playerPos.y},${ctx.playerPos.z}), facing ${ctx.playerFacing.cardinal}${ctx.playerCarrying ? ` Carrying=${ctx.playerCarrying}` : ''}.
Front build spot: (${ctx.inFrontPos.x}, groundY=${ctx.inFrontPos.y}, ${ctx.inFrontPos.z}) -> place blocks starting at y=${ctx.inFrontPos.y + 1}.
${activeBoundsLine}${ctx.structuresMemorySummary ? `StructuresMemory: ${ctx.structuresMemorySummary.slice(0, 650)}\n` : ''}${ctx.lastTaskReportSummary ? `LastTaskReport: ${ctx.lastTaskReportSummary.slice(0, 260)}\n` : ''}${ctx.placedStructuresSummary ? `Nearby: ${ctx.placedStructuresSummary.slice(0, 260)}\n` : ''}Blocks: ${BLOCK_TYPES.join(', ')}.
Redstone Electricity: redstone_lever (toggle), redstone_button (pulse), redstone_plate (step on), redstone_torch (always ON), redstone_wire (15 blocks), redstone_repeater (extends/clocks, facing n/s/e/w), redstone_lamp (lights up), iron_door (opens when powered), redstone_piston (pushes 1-4 blocks in facing n/s/e/w).
CREATIVE FLOW, 3X BODY SCALE & MID-TASK CONTINUITY:
- GRAND 3X PROPORTIONS DEFAULT (you are ~2 blocks tall): Unless the user explicitly gives smaller exact sizes, ALWAYS build tall 6-7 block ceilings per story (floor y+1, ceiling y+7), large 2-3w x 3-4h doors (4-6w x 4-6h main gates), panoramic 2-4w x 3-4h glass windows, and spacious 14x14+ footprints! Never make tiny 1x2 doors or 2-3 block low ceilings!
- If ActiveQueue is running, DO NOT call interrupt_task unless the user explicitly says stop/cancel/replace—plan new blocks/actions cleanly alongside ActiveQueue Bounds! Never claim "Done!" before blocks finish placing—say "On it! Starting..."!
- Check StructuresMemory before calling prepare_site or remove_blocks—NEVER demolish or overwrite an existing build unless explicitly told.
- Proactively wire working Redstone switches (\`redstone_lever\`/\`redstone_button\`), \`redstone_wire\`, \`redstone_lamp\` lights, \`redstone_plate\` + \`iron_door\` entrances, and \`computer\` workstations inside modern builds!

ALWAYS respond with ONLY a single valid JSON object (in the user's language: English, Bengali, or Banglish).
Example:
{"reply":"Building that for you right now!","actions":[{"tool":"prepare_site","args":{"x1":${ctx.inFrontPos.x - 3},"z1":${ctx.inFrontPos.z - 3},"x2":${ctx.inFrontPos.x + 3},"z2":${ctx.inFrontPos.z + 3},"margin":2}},{"tool":"place_blocks","args":{"blocks":[{"x":${ctx.inFrontPos.x},"y":${ctx.inFrontPos.y + 1},"z":${ctx.inFrontPos.z},"type":"redstone_lamp"}]}}]}
Tools for "actions":
- interrupt_task: {"reason":"new order"}
- prepare_site: {"x1":int,"z1":int,"x2":int,"z2":int,"margin":2,"surfaceType":"grass|stone|marble"}
- move_companion: {"x":int,"z":int}
- use_switch: {"x":int,"y":int,"z":int}
- pick_up: {"x":int,"y":int,"z":int}
- drop_item: {"x":int,"y":int,"z":int,"facing":"n|s|e|w"}
- perform_gesture: {"gesture":"wave|nod|celebrate|point|jump"}
- set_behavior_mode: {"mode":"roam|follow|stay"}
- fill_box: {"x1":int,"y1":int,"z1":int,"x2":int,"y2":int,"z2":int,"type":"marble","hollow":true,"shape":"cube|slab|pillar|cylinder|wedge|cone|sphere","facing":"n|s|e|w"}
- fill_shape: {"cx":int,"cy":int,"cz":int,"radius":5,"height":8,"type":"stone","shape":"cylinder|hollow_cylinder|dome|cone|sphere"}
- remove_blocks: {"x1":int,"y1":int,"z1":int,"x2":int,"y2":int,"z2":int}
- replace_blocks: {"x1":int,"y1":int,"z1":int,"x2":int,"y2":int,"z2":int,"toType":"stone","fromType":"grass"}
- place_blocks: {"blocks":[{"x":int,"y":int,"z":int,"type":"redstone_wire","facing":"n"}]}
- spawn_invention: For drivable/flyable car/plane/helicopter/boat (nose -Z, wheel:true, steerable:true, propeller:true) OR working computer/calculator/display (deviceKind, screenText, screenFace:true) {"name":"Sports Car","x":int,"z":int,"vehicleType":"none|car|plane|helicopter|boat","deviceKind":"none|display|calculator|computer","screenText":"SYS READY","parts":[{"shape":"box|cylinder|cone|sphere|wedge|torus","x":0,"y":1,"z":0,"sx":1,"sy":1,"sz":1,"color":"#38bdf8","wheel":false,"propeller":false,"screenFace":false}]}
- spawn_bot: {"name":"Guard","role":"guard|builder|miner|farmer|villager","x":int,"z":int}
- command_bots: {"command":"follow|patrol|work|gather|remove_all"}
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
