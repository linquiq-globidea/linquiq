## Getting Started

### Starting the Database

First, you need to set up and run ArangoDB locally using Docker. Ensure your `.env` file contains your ArangoDB connection variables (e.g., `ARANGO_URL`, `ARANGO_DB`, `ARANGO_USER`, `ARANGO_PASSWORD`; Refer to the `.env.example`)

Run your container via Docker Compose: 
```
bash 
docker compose up -d
```

### Clerk!
 Pretty clear steps for this one! 

 [Getting Started with Clerk](https://clerk.com/docs/nextjs/getting-started/quickstart)


### Starting the Web App
First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Key API endpoints


| Endpoint | METHOD | Description | Use |
|---|---|---|---|
| /api/files/  | GET | Get all of a users files  | |
| /api/files/{:file_id} | GET | Returns all information (including a temporary link) to the file and its data | params - file id | 
| /api/files/{:file_id} | PATCH | Updates file metadata (e.g., name) | params - file id, body: {name} |
| /api/files/{:file_id} | DELETE | Deletes a file | params - file id, body: |
| /api/files/connect  | POST | Connects files under a new name 'default = Linq' | {file_ids, name?} as body |
| /api/files/link | POST | Links existing files together | {links: [{files_to, file_from}]} as body | 
| /api/files/link | DELETE | Removes links between files | {links: [{file_to, file_from}]} as body | 
| /api/files/urls | POST | Gets batch presigned URLs for given file IDs | {ids: string[]} as body |
| /api/files/search | GET | searches user files and content | query param |
| /api/files/verify | POST | Checks to see if objects were uploaded to S3, once verified, we create the corresponding files in our DB and send those back to user | {keys, fileNames} as body |

and I think that is it!



### TODO: Fiz error when displaying a linq within a linq (a hyper-linq ;) )

