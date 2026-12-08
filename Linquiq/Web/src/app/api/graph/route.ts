import { NextRequest, NextResponse } from "next/server";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { aql } from "arangojs";
import { db } from "@/db";
import { COLLECTIONS } from "@/db/schema";

interface GraphNodeItem {
  id: string;
  name: string;
  type: string;
  description: string | null;
  file_id: string | null;
  createdAt: string;
  creator_email: string;
}

interface RawEdgeItem {
  id: string;
  from: string;
  to: string;
  relationship: string;
}

export async function GET(request: NextRequest) {
  const userId = await getAuthedUserId(request);
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const rootKey = searchParams.get("rootKey");
  const maxDepth = Math.min(Number(searchParams.get("depth") || 2), 2);
  const fetchClusters = searchParams.get("clusters") === "true";

  const entriesCol = db.collection(COLLECTIONS.ENTRIES);
  const linksCol = db.collection(COLLECTIONS.LINKS);

  try {
    // 1. Cluster Observation Mode
    if (fetchClusters) {
      const clusterCursor = await db.query(aql`
        LET linqRoots = (
          FOR e IN ${entriesCol}
            FILTER e.owner_id == ${userId} AND LOWER(e.type) IN ["linq", "link", "bundle"]
            LET connected = (
              FOR v, edge, path IN 1..2 ANY e._id ${linksCol}
                FILTER v != null
                  AND IS_SAME_COLLECTION(${entriesCol}, v)
                  AND v.owner_id == ${userId}
                RETURN DISTINCT {
                  id: v._key,
                  name: v.name,
                  type: v.type
                }
            )
            RETURN {
              clusterId: e._key,
              centroidName: e.name,
              clusterType: "linq_bundle",
              createdAt: e.createdAt,
              memberCount: LENGTH(connected) + 1,
              memberIds: APPEND(connected[*].id, [e._key]),
              typeBreakdown: (
                FOR item IN APPEND(connected, [{ type: e.type }])
                  COLLECT mediaType = item.type WITH COUNT INTO total
                  RETURN { type: mediaType, count: total }
              )
            }
        )

        LET linkedNodeIds = FLATTEN(linqRoots[*].memberIds)

        LET orphans = (
          FOR e IN ${entriesCol}
            FILTER e.owner_id == ${userId} AND e._key NOT IN linkedNodeIds
            RETURN {
              id: e._key,
              name: e.name,
              type: e.type
            }
        )

        RETURN {
          clusters: linqRoots,
          unlinkedCount: LENGTH(orphans),
          unlinkedMembers: orphans
        }
      `);

      const clusterData = await clusterCursor.next();
      return NextResponse.json(
        {
          data: {
            clusters: clusterData?.clusters ?? [],
            unlinkedCount: clusterData?.unlinkedCount ?? 0,
            unlinkedMembers: clusterData?.unlinkedMembers ?? [],
          },
        },
        { status: 200 }
      );
    }

    // 2. 1-2 Hops Traversal Mode 
    if (rootKey) {
      const startVertex = `${COLLECTIONS.ENTRIES}/${rootKey}`;
      const traversalCursor = await db.query(aql`
        LET root = DOCUMENT(${startVertex})
        LET paths = (
          FOR v, e, p IN 1..${maxDepth} ANY ${startVertex} ${linksCol}
            FILTER v.owner_id == ${userId}
            RETURN {
              vertex: {
                id: v._key,
                name: v.name,
                type: v.type,
                creator_email: v.creator_email,
                createdAt: v.createdAt,
                file_id: v.file_id
              },
              edge: {
                id: e._key,
                from: e.from_id,
                to: e.to_id,
                relationship: e.relationship || "CONTAINS"
              },
              hop: LENGTH(p.edges)
            }
        )
        RETURN {
          root: {
            id: root._key,
            name: root.name,
            type: root.type,
            creator_email: root.creator_email,
            createdAt: root.createdAt,
            file_id: root.file_id
          },
          neighbors: paths
        }
      `);

      const result = await traversalCursor.next();
      return NextResponse.json({ data: result }, { status: 200 });
    }

    // 3. Full Graph Visualization Query
    const nodesCursor = await db.query<GraphNodeItem>(aql`
        FOR e IN ${entriesCol}
          FILTER e.owner_id == ${userId}
          RETURN {
            id: e._key,
            name: e.name,
            type: e.type,
            description: e.description,
            file_id: e.file_id,
            createdAt: e.createdAt,
            creator_email: e.creator_email
          }
    `);
    const nodes: GraphNodeItem[] = await nodesCursor.all();

    if (nodes.length === 0) {
      return NextResponse.json({ data: { nodes: [], links: [] } }, { status: 200 });
    }

    // Every node in entries has an _id equal to "entries/" + node.id
    const userVertexIds = nodes.map((n: GraphNodeItem) => `entries/${n.id}`);

    // Query links connecting any two of the user's nodes
    const edgesCursor = await db.query<RawEdgeItem>(aql`
        FOR l IN ${linksCol}
          FILTER (l._from IN ${userVertexIds} AND l._to IN ${userVertexIds})
              OR (l.owner_id == ${userId})
          RETURN {
            id: l._key,
            from: l._from,
            to: l._to,
            relationship: l.relationship || "CONTAINS"
        }
    `);
    const rawLinks: RawEdgeItem[] = await edgesCursor.all();

    // Map _from and _to to bare UUID strings matching node.id
    const links = rawLinks.map((l: RawEdgeItem) => ({
      id: l.id,
      source: String(l.from).replace("entries/", ""),
      target: String(l.to).replace("entries/", ""),
      relationship: l.relationship,
    }));

    return NextResponse.json({ data: { nodes, links } }, { status: 200 });
  } catch (error) {
    console.error("GET /api/graph error:", error);
    return NextResponse.json(
      { message: "Graph query failed", error: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const userId = await getAuthedUserId(request);
  if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  const { from_id, to_id, relationship = "RELATED_TO" } = await request.json();
  if (!from_id || !to_id || from_id === to_id) {
    return NextResponse.json({ message: "Valid distinct from_id and to_id are required" }, { status: 400 });
  }

  const cleanRel = String(relationship || "RELATED_TO").trim().slice(0, 60) || "RELATED_TO";
  const entriesCol = db.collection(COLLECTIONS.ENTRIES);
  const linksCol = db.collection(COLLECTIONS.LINKS);
  const fromVertex = `${COLLECTIONS.ENTRIES}/${from_id}`;
  const toVertex = `${COLLECTIONS.ENTRIES}/${to_id}`;

  // Verifies both endpoints belong to the authenticated user
  const ownCursor = await db.query<number>(aql`
    FOR e IN ${entriesCol}
      FILTER e._key IN [${from_id}, ${to_id}] AND e.owner_id == ${userId}
      COLLECT WITH COUNT INTO c
      RETURN c
  `);
  const ownedCount = (await ownCursor.next()) ?? 0;
  if (ownedCount < 2) {
    return NextResponse.json({ message: "Forbidden" }, { status: 403 });
  }

  // Upserts if an edge already exists in either direction, otherwise insert
  const cursor = await db.query(aql`
    LET existing = FIRST(
      FOR l IN ${linksCol}
        FILTER (l._from == ${fromVertex} AND l._to == ${toVertex})
            OR (l._from == ${toVertex} AND l._to == ${fromVertex})
        LIMIT 1
        RETURN l
    )
    UPSERT { _key: existing._key }
    INSERT {
      _from: ${fromVertex},
      _to: ${toVertex},
      from_id: ${from_id},
      to_id: ${to_id},
      owner_id: ${userId},
      relationship: ${cleanRel},
      createdAt: DATE_ISO8601(DATE_NOW())
    }
    UPDATE {
      relationship: ${cleanRel}
    } IN ${linksCol}
    RETURN NEW
  `);

  const created = await cursor.next();
  return NextResponse.json({ okay: true, edge: created }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const userId = await getAuthedUserId(request);
  if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  const { type, id, name, relationship } = await request.json();

  if (type === "node") {
    const cleanName = String(name ?? "").trim().slice(0, 80);
    if (!cleanName) {
      return NextResponse.json({ message: "Valid node name is required" }, { status: 400 });
    }
    const entriesCol = db.collection(COLLECTIONS.ENTRIES);
    await db.query(aql`
      FOR e IN ${entriesCol}
        FILTER (e._key == ${id} OR e.id == ${id}) AND e.owner_id == ${userId}
        UPDATE e WITH { name: ${cleanName} } IN ${entriesCol}
    `);
  } else if (type === "edge") {
    const cleanRel = String(relationship ?? "").trim().slice(0, 60);
    if (!cleanRel) {
      return NextResponse.json({ message: "Valid relationship label is required" }, { status: 400 });
    }
    const linksCol = db.collection(COLLECTIONS.LINKS);
    await db.query(aql`
      FOR l IN ${linksCol}
        FILTER l._key == ${id} OR l.id == ${id}
        LET fromDoc = DOCUMENT(l._from)
        LET toDoc = DOCUMENT(l._to)
        FILTER l.owner_id == ${userId} OR fromDoc.owner_id == ${userId} OR toDoc.owner_id == ${userId}
        UPDATE l WITH { relationship: ${cleanRel} } IN ${linksCol}
    `);
  }

  return NextResponse.json({ okay: true }, { status: 200 });
}

export async function DELETE(request: NextRequest) {
  const userId = await getAuthedUserId(request);
  if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  const { edge_id } = await request.json();
  const linksCol = db.collection(COLLECTIONS.LINKS);

  await db.query(aql`
    FOR l IN ${linksCol}
      FILTER l._key == ${edge_id} OR l.id == ${edge_id}
      LET fromDoc = DOCUMENT(l._from)
      LET toDoc = DOCUMENT(l._to)
      FILTER l.owner_id == ${userId} OR fromDoc.owner_id == ${userId} OR toDoc.owner_id == ${userId}
      REMOVE l IN ${linksCol}
  `);

  return NextResponse.json({ okay: true }, { status: 200 });
}