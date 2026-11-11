import { pipeline, env, TextGenerationPipeline, TextStreamer, InterruptableStoppingCriteria, StoppingCriteriaList } from '@huggingface/transformers';

env.allowLocalModels = false;

let generator: TextGenerationPipeline | null = null;
const stoppingCriteria = new InterruptableStoppingCriteria();

interface WorkerMessageData {
    type: 'load' | 'generate' | 'abort';
    context?: string;
    question?: string;
}

interface PipelineProgressEvent {
    status: string;
    name?: string;
    file?: string;
    progress?: number;
    loaded?: number;
    total?: number;
}

interface GeneratedMessage {
    role: string;
    content: string;
}

interface PipelineOutput {
    generated_text: GeneratedMessage[];
}

interface WebGPUAdapter { 
    readonly features?: unknown;
} 

interface WebGPU { 
    requestAdapter(): Promise<WebGPUAdapter | null>; 
} 

interface NavigatorWithGPU { 
    readonly gpu?: WebGPU;
}

async function hasWebGPU(): Promise<boolean> { 
    if (typeof navigator === 'undefined' || !('gpu' in navigator)) return false; 
    const nav = navigator as NavigatorWithGPU;
    if (!nav.gpu) return false;
    try { 
        const adapter = await nav.gpu.requestAdapter(); 
        return adapter !== null;
    } catch { 
        return false;
    }
}

self.addEventListener('message', async (e: MessageEvent<WorkerMessageData>) => {
    const { type, context, question } = e.data;

    if (type === 'abort') { 
        stoppingCriteria.interrupt(); 
        return;
    }

    if (type === 'load') {
        try {
            self.postMessage({ status: 'init', message: 'Downloading local LLM weights...' });
            
            /**  
             * Text generation pipeline with the SmolLM2-1.7B-Instruct model
             * 4-bit quantization to fit in typical browser memory
            */ 
            if(!process.env.CI) { 
                // generator = await pipeline('text-generation', 'HuggingFaceTB/SmolLM2-1.7B-Instruct', {
                const useWebGPU = await hasWebGPU();
                generator = await pipeline('text-generation', 'HuggingFaceTB/SmolLM2-360M-Instruct', {
                    dtype: useWebGPU ? 'q4f16' : 'q4',
                    device: useWebGPU? 'webgpu' : 'wasm',
                    progress_callback: (progress: PipelineProgressEvent) => {
                        self.postMessage({ status: 'progress', progress });
                    }
                }) as unknown as TextGenerationPipeline;

            }
            self.postMessage({ status: 'ready' });
        } catch (err) {
            self.postMessage({ status: 'error', error: String(err) });
        }
    } 
    
    if (type === 'generate' && generator) {
        try {
            stoppingCriteria.reset(); 

            const systemPrompt = "You are a concise extraction assistant. You must extract and combine ALL relevant answers from the context. If multiple different items, people, or companies match the question, you MUST include all of them in a list. Provide a direct answer with no introductory filler.";
            const userPrompt = `Context facts:\n${context ? context : ""}\n\nQuestion: ${question ? question : ""}\n\nCombined Answer:`;

            // Apply chat template natively
            const messages = [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt }
            ];

            let pendingText = "";
            let lastFlush = 0;

            const streamer = new TextStreamer(generator.tokenizer, { 
                skip_prompt: true,
                skip_special_tokens: true, 
                callback_function: (text: string) => { 
                    pendingText += text; 
                    const now = performance.now(); 
                    if(now - lastFlush >= 100) { 
                        self.postMessage({ status: `chunk`, text: pendingText});
                        pendingText = "";
                        lastFlush = now;
                    }
                }
            });

            self.postMessage({ status: 'generating' });

            const criteriaList = new StoppingCriteriaList() 
            criteriaList.push(stoppingCriteria);

            const output = await generator(messages, {
                max_new_tokens: 128,
                do_sample: false,
                stopping_criteria: criteriaList,
                streamer
            });

            if (pendingText) { 
                self.postMessage({status: 'chunk', text: pendingText});
            }

            const results = output as PipelineOutput | PipelineOutput[];
            const firstResult = Array.isArray(results) ? results[0] : results;
            const finalText = firstResult?.generated_text?.at(-1)?.content ?? "";
            
            self.postMessage({ status: 'complete', text: finalText });
            
        } catch (err) {
            self.postMessage({ status: 'error', error: String(err) });
        }
    }
});