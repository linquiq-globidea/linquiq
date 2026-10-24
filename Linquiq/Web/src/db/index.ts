import { Database } from 'arangojs';

const db = new Database({
  url: process.env.ARANGO_URL || 'http://localhost:8530',
  databaseName: '_system',
  auth: {
    username: 'root',
    password: process.env.ARANGO_ROOT_PASSWORD || '1234',
  },
});

export default db;
export { db };