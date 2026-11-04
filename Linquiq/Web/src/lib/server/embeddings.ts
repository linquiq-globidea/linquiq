import { pipeline, env, FeatureExtractionPipeline } from "@huggingface/transformers"; 

// don't load local disk cache models 
env.allowLocalModels = false;

export class EmbeddingsPipeline{ 

    static task = "feature-extraction" as const;
    static model = "Xenova/all-MiniLM-L6-v2";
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
    static async generateVector(text) { 
        try { 
            const embedder = await this.getInstance(); 
            const output = await embedder(text, { pooling: 'mean', normalize: true });

            return Array.from(output.data);

        } catch (error) { 
            console.error("Error generating vector:", error);
            return null;
        }
    }

}