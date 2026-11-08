export function isQueryAsymmetric(query: string): boolean {
    const q = query.trim().toLowerCase();
    
    // if has explicit question mark.... 
    if (q.endsWith("?")) return true;

    // if begins with common asymmetric starters..
    const questionStarters = ["who", "what", "where", "when", "why", "how", "can you", "summarize", "tell me", "explain"];
    return questionStarters.some(starter => q.startsWith(starter));
}