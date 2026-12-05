import { env, pipeline } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends.onnx.wasm) {
  const ortVersion = env.backends.onnx.versions?.web || '1.31.0-dev.20260914-8d85527a0';
  env.backends.onnx.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ortVersion}/dist/`;
}

type ChatTurn = { role: 'system' | 'user' | 'assistant'; content: string };

interface WorkerRequest {
  id: number;
  repoId: string;
  messages: ChatTurn[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cachedGenerator: any = null;
let cachedRepoId = '';
let cachedDevice: 'webgpu' | 'wasm' = 'wasm';

async function detectDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter?: () => Promise<unknown | null> };
    };
    if (nav?.gpu?.requestAdapter) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // Fall back to WASM
  }
  return 'wasm';
}

function pickDtype(repoId: string, device: 'webgpu' | 'wasm'): 'q4f16' | 'q4' | 'int8' {
  if (device === 'webgpu') return 'q4f16';
  if (repoId.includes('gemma-3-1b')) return 'q4';
  if (repoId.includes('Qwen2.5-1.5B')) return 'q4';
  return 'q4';
}

async function getOrLoadGenerator(repoId: string, requestId: number) {
  if (cachedGenerator && cachedRepoId === repoId) {
    return { generator: cachedGenerator, device: cachedDevice };
  }

  // Dispose previous pipeline if switching models to free memory
  if (cachedGenerator && typeof cachedGenerator.dispose === 'function') {
    try {
      await cachedGenerator.dispose();
    } catch {
      // Ignore disposal errors
    }
  }
  cachedGenerator = null;
  cachedRepoId = '';

  const device = await detectDevice();
  const dtype = pickDtype(repoId, device);

  const loadWith = async (targetDevice: 'webgpu' | 'wasm', targetDtype: 'q4f16' | 'q4' | 'int8') => {
    return pipeline('text-generation', repoId, {
      device: targetDevice,
      dtype: targetDtype,
      progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
        self.postMessage({
          type: 'progress',
          id: requestId,
          status: info?.status ?? 'loading',
          progress: typeof info?.progress === 'number' ? Math.round(info.progress) : undefined,
          file: info?.file,
          device: targetDevice,
        });
      },
    });
  };

  try {
    cachedGenerator = await loadWith(device, dtype);
    cachedDevice = device;
  } catch (err) {
    if (device === 'webgpu') {
      // Retry on WASM if WebGPU shader compilation fails on user's GPU
      const fallbackDtype = pickDtype(repoId, 'wasm');
      try {
        cachedGenerator = await loadWith('wasm', fallbackDtype);
      } catch {
        cachedGenerator = await loadWith('wasm', 'int8');
      }
      cachedDevice = 'wasm';
    } else if (dtype !== 'int8') {
      cachedGenerator = await loadWith('wasm', 'int8');
      cachedDevice = 'wasm';
    } else {
      throw err;
    }
  }

  cachedRepoId = repoId;
  return { generator: cachedGenerator, device: cachedDevice };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, repoId, messages } = event.data;
  try {
    const { generator, device } = await getOrLoadGenerator(repoId, id);
    self.postMessage({
      type: 'progress',
      id,
      status: 'generating',
      device,
    });

    const output = await generator(messages, {
      max_new_tokens: 2048,
      temperature: 0.4,
      do_sample: true,
      return_full_text: false,
    });

    let generated = '';
    const first = Array.isArray(output) ? output[0] : output;
    const rawText = first?.generated_text;
    if (typeof rawText === 'string') {
      generated = rawText;
    } else if (Array.isArray(rawText) && rawText.length > 0) {
      const last = rawText[rawText.length - 1];
      generated = typeof last?.content === 'string' ? last.content : String(last ?? '');
    }

    // Strip any reasoning <think> blocks (e.g., Qwen3)
    generated = generated.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

    self.postMessage({
      type: 'result',
      id,
      text: generated,
      device,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({
      type: 'error',
      id,
      error: message,
    });
  }
};
