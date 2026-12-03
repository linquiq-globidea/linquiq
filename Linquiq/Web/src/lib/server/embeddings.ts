import { pipeline, env, FeatureExtractionPipeline } from "@huggingface/transformers"; 

if (env && process.env.VERCEL) {
  env.cacheDir = "/tmp";
}
// don't load local disk cache models 
env.allowLocalModels = false;

export class EmbeddingsPipeline{ 

    static task = "feature-extraction" as const;
    static model = "Xenova/bge-small-en-v1.5";
    static instance: Promise<FeatureExtractionPipeline> | null = null;

    static async getInstance() {
        if (this.instance === null) {
            this.instance = pipeline(this.task, this.model).catch((error) => { 
                this.instance = null;
                throw error;
            })
        }
        return this.instance;
    }

    // Create vector array from text 
    static async generateVector(text: string, isQuestion: boolean = false) { 
        try { 
            const embedder = await this.getInstance(); 

            // Check if query should use symmetric or asymmetric
            const input = isQuestion ? `Represent this sentence for searching relevant passages: ${text}` : text;

            const output = await embedder(input, { pooling: 'mean', normalize: true });

            return Array.from(output.data);

        } catch (error) { 
            console.error("Error generating vector:", error);
            return null;
        }
    }

}