import { pipeline, env, TextGenerationPipeline } from '@huggingface/transformers';

env.allowLocalModels = false;

let generator: TextGenerationPipeline | null = null;

self.addEventListener('message', async (e) => {
    const { type, context, question } = e.data;

    if (type === 'load') {
        try {
            self.postMessage({ status: 'init', message: 'Downloading local LLM weights...' });
            
            /**  
             * Text generation pipeline with the SmolLM2-1.7B-Instruct model
             * 4-bit quantization to fit in typical browser memory
            */ 
            generator = await pipeline('text-generation', 'HuggingFaceTB/SmolLM2-1.7B-Instruct', {
                dtype: 'q4',
                progress_callback: (progress: any) => {
                    self.postMessage({ status: 'progress', progress });
                }
            }) as TextGenerationPipeline;

            self.postMessage({ status: 'ready' });
        } catch (err) {
            self.postMessage({ status: 'error', error: String(err) });
        }
    } 
    
    if (type === 'generate' && generator) {
        try {
            const systemPrompt = "You are a factual knowledge assistant. Answer the question directly using ONLY the provided sources and graph relationships. Reference sources using [Source X].";
            const userPrompt = `Context:\n${context}\n\nQuestion: ${question}`;

            // Apply chat template natively
            const messages = [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt }
            ];

            const streamer = new (class {
                put(chunk: any) {
                    // Send text chunks as they generate
                    self.postMessage({ status: 'chunk', text: chunk });
                }
                end() {}
            })();

            self.postMessage({ status: 'generating' });

            const output = await generator(messages, {
                max_new_tokens: 200,
                temperature: 0.1,
                streamer: streamer as any
            });

            const finalText = Array.isArray(output) ? (output[0] as any).generated_text.at(-1).content : "";
            self.postMessage({ status: 'complete', text: finalText });
            
        } catch (err) {
            self.postMessage({ status: 'error', error: String(err) });
        }
    }
});