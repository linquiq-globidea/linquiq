import { Database } from "arangojs";

export const db = new Database({
  url: process.env.ARANGO_URL || "http://localhost:8530",
  auth: { 
    username: process.env.ARANGO_USER || "root", 
    password: process.env.ARANGO_PASSWORD || "1234" 
  },
  agentOptions: {
    pipelining: 0, 
  },
});