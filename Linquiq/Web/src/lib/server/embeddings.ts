import { pipeline, env } from "@huggingface/transformers"; 

// don't load local disk cache models 
env.allowLocalModels = false;

export class EmbeddingsPipeline{ 

    static task = "feature-extraction" as const;
    static model = "Xenova/all-MiniLM-L6-v2";
    static instance: Promise<FeatureExtractionPipeline> | null = null;

    static async getInstance() {
        if (this.instance === null) {
            this.instance = pipeline(this.task, this.model);
        }
        return this.instance;
    }

}