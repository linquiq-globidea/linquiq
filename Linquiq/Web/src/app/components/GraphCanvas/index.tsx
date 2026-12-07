"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import dynamic from "next/dynamic";
import { getFileType, getDisplayFileName } from "@/lib/client/getFileType";
import { useFileStore, type File } from "../State Manager/appManager";

type ClusterSummary = {
  clusterId: string;
  centroidName: string;
  clusterType: string;
  createdAt: string;
  memberCount: number;
  memberIds: string[];
  typeBreakdown: { type: string; count: number }[];
};

type ClusterDataResponse = {
  clusters: ClusterSummary[];
  unlinkedCount: number;
  unlinkedMembers: { id: string; name: string; type: string }[];
};

export type GraphNode = {
  id: string;
  name: string;
  type: string;
  description?: string | null;
  file_id?: string | null;
  createdAt: string;
  creator_email: string;
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
};

export type GraphLink = {
  id: string;
  source: string | GraphNode;
  target: string | GraphNode;
  relationship: string;
};

interface ForceGraphMethodsRef {
  centerAt: (x?: number, y?: number, durationMs?: number) => void;
  zoom: (factor?: number, durationMs?: number) => void;
}

type ForceGraphProps = {
  ref?: React.RefObject<ForceGraphMethodsRef | null>;
  graphData: { nodes: GraphNode[]; links: GraphLink[] };
  nodeLabel?: (node: GraphNode) => string;
  nodeColor?: (node: GraphNode) => string;
  nodeRelSize?: number;
  nodeCanvasObjectMode?:
    | "replace"
    | "before"
    | "after"
    | ((node: GraphNode) => "replace" | "before" | "after");
  nodeCanvasObject?: (
    node: GraphNode,
    ctx: CanvasRenderingContext2D,
    globalScale: number
  ) => void;
  linkColor?: (link: GraphLink) => string;
  linkWidth?: (link: GraphLink) => number;
  linkCanvasObjectMode?:
    | "replace"
    | "before"
    | "after"
    | ((link: GraphLink) => "replace" | "before" | "after");
  linkCanvasObject?: (
    link: GraphLink,
    ctx: CanvasRenderingContext2D,
    globalScale: number
  ) => void;
  onNodeClick?: (node: GraphNode) => void;
  onNodeRightClick?: (node: GraphNode) => void;
  onLinkClick?: (link: GraphLink) => void;
  onLinkRightClick?: (link: GraphLink) => void;
  onNodeHover?: (node: GraphNode | null) => void;
  cooldownTicks?: number;
};

const ForceGraph2D = dynamic(() => import("react-force-graph-2d"), {
  ssr: false,
}) as React.ComponentType<ForceGraphProps>;

const COLOR_MAP: Record<string, string> = {
  Linq: "#d7827e",
  Document: "#ea9d34",
  Note: "#2a9d8f",
  Recording: "#286983",
  Image: "#56949f",
  Unknown: "#9ca3af",
};

const RELATIONSHIP_PRESETS = [
  "RELATED_TO",
  "CONTAINS",
  "TRANSCRIPT_OF",
  "REFERENCES",
  "FOLLOW_UP",
  "KNOWS",
];

function getEndpointId(endpoint: string | GraphNode): string {
  return typeof endpoint === "object" && endpoint !== null ? endpoint.id : endpoint;
}

export const GraphCanvas = () => {
  const fgRef = useRef<ForceGraphMethodsRef | null>(null);
  const hoverTimerRef = useRef<NodeJS.Timeout | null>(null);

  const [graphData, setGraphData] = useState<{ nodes: GraphNode[]; links: GraphLink[] }>({
    nodes: [],
    links: [],
  });
  const [selectedTypes, setSelectedTypes] = useState<Set<string>>(
    new Set(["Linq", "Document", "Note", "Recording", "Image"])
  );
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [focusedNode, setFocusedNode] = useState<GraphNode | null>(null);
  const [activeNeighbors, setActiveNeighbors] = useState<{
    hop1: Set<string>;
    hop2: Set<string>;
  }>({ hop1: new Set(), hop2: new Set() });

  // Edge / Relationship editing state
  const [selectedLink, setSelectedLink] = useState<GraphLink | null>(null);
  const [relationshipDraft, setRelationshipDraft] = useState<string>("");
  const [newTargetNodeId, setNewTargetNodeId] = useState<string>("");
  const [newRelationshipType, setNewRelationshipType] = useState<string>("RELATED_TO");
  const [savingEdge, setSavingEdge] = useState(false);

  const [clustersData, setClustersData] = useState<ClusterDataResponse | null>(null);
  const [showClusterPanel, setShowClusterPanel] = useState(false);
  const [activeClusterId, setActiveClusterId] = useState<string | null>(null);

  const SetPreviewedFile = useFileStore((state) => state.SetPreviewedFile);
  const SetLayoutState = useFileStore((state) => state.SetLayoutState);
  const UpdateFiles = useFileStore((state) => state.UpdateFiles);
  const filesMap = useFileStore((state) => state.files);
  const graphFocusNodeId = useFileStore((state) => state.graphFocusNodeId);
  const SetGraphFocusNodeId = useFileStore((state) => state.SetGraphFocusNodeId);
  const storeSearchQuery = useFileStore((state) => state.searchQuery);
  const storeSearchResults = useFileStore((state) => state.searchResults);

  const loadClusters = useCallback(async () => {
    try {
      const res = await fetch("/api/graph?clusters=true");
      const json = await res.json();
      if (json.data) {
        setClustersData({
          clusters: Array.isArray(json.data.clusters) ? json.data.clusters : [],
          unlinkedCount: Number(json.data.unlinkedCount ?? 0),
          unlinkedMembers: Array.isArray(json.data.unlinkedMembers)
            ? json.data.unlinkedMembers
            : [],
        });
      }
    } catch (err) {
      console.error("Failed to load graph clusters:", err);
    }
  }, []);

  const loadGraph = useCallback(async () => {
    try {
      const res = await fetch("/api/graph");
      const json = await res.json();
      if (json.data) {
        setGraphData(json.data);
      }
    } catch (err) {
      console.error("Failed to load graph:", err);
    }
  }, []);

  useEffect(() => {
    loadGraph();
    loadClusters();
  }, [loadGraph, loadClusters]);

  const nodeMap = useMemo(() => {
    const map = new Map<string, GraphNode>();
    graphData.nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [graphData.nodes]);

  const filteredData = useMemo(() => {
    const visibleNodes = graphData.nodes.filter((n) =>
      selectedTypes.has(getFileType(n.type))
    );
    const visibleNodeIds = new Set(visibleNodes.map((n) => n.id));

    const visibleLinks = graphData.links.filter((l) => {
      const s = getEndpointId(l.source);
      const t = getEndpointId(l.target);
      return visibleNodeIds.has(s) && visibleNodeIds.has(t);
    });

    return { nodes: visibleNodes, links: visibleLinks };
  }, [graphData, selectedTypes]);

  const computeHops = useCallback(
    (nodeId: string, linksSource: GraphLink[] = filteredData.links) => {
      const hop1 = new Set<string>();
      const hop2 = new Set<string>();

      linksSource.forEach((link) => {
        const s = getEndpointId(link.source);
        const t = getEndpointId(link.target);
        if (s === nodeId) hop1.add(t);
        if (t === nodeId) hop1.add(s);
      });

      linksSource.forEach((link) => {
        const s = getEndpointId(link.source);
        const t = getEndpointId(link.target);
        if (hop1.has(s) && t !== nodeId && !hop1.has(t)) hop2.add(t);
        if (hop1.has(t) && s !== nodeId && !hop1.has(s)) hop2.add(s);
      });

      return { hop1, hop2 };
    },
    [filteredData.links]
  );

  const activeSearchTerm = storeSearchQuery.trim().toLowerCase();
  const isSearchActive = activeSearchTerm.length > 0;

  const matchedNodeIds = useMemo(() => {
    if (!isSearchActive) return new Set<string>();
    const matches = new Set<string>();

    if (Array.isArray(storeSearchResults)) {
      for (const r of storeSearchResults) {
        if (r?.file?.id) matches.add(r.file.id);
      }
    }

    for (const n of filteredData.nodes) {
      const display = (getDisplayFileName(n.name, n.type) || "").toLowerCase();
      const rawName = (n.name || "").toLowerCase();
      const category = getFileType(n.type).toLowerCase();
      const desc = (n.description || "").toLowerCase();
      if (
        display.includes(activeSearchTerm) ||
        rawName.includes(activeSearchTerm) ||
        category.includes(activeSearchTerm) ||
        desc.includes(activeSearchTerm)
      ) {
        matches.add(n.id);
      }
    }

    return matches;
  }, [isSearchActive, storeSearchResults, filteredData.nodes, activeSearchTerm]);

  // Keep matched nodes, their full cluster members, and 1-2 hop subgraph neighbors visible
  const searchSubgraphIds = useMemo(() => {
    if (matchedNodeIds.size === 0) return new Set<string>();
    const visible = new Set<string>(matchedNodeIds);

    if (clustersData?.clusters) {
      for (const cluster of clustersData.clusters) {
        if (cluster.memberIds.some((id) => matchedNodeIds.has(id))) {
          cluster.memberIds.forEach((id) => visible.add(id));
        }
      }
    }

    for (const matchId of matchedNodeIds) {
      const { hop1, hop2 } = computeHops(matchId, filteredData.links);
      hop1.forEach((id) => visible.add(id));
      hop2.forEach((id) => visible.add(id));
    }

    return visible;
  }, [matchedNodeIds, clustersData, computeHops, filteredData.links]);

  const matchedNodes = useMemo(
    () => filteredData.nodes.filter((n) => matchedNodeIds.has(n.id)),
    [filteredData.nodes, matchedNodeIds]
  );

  // Automatically select node, highlight its cluster, and center camera when opened from List/Preview
  useEffect(() => {
    if (!graphFocusNodeId || graphData.nodes.length === 0) return;

    const targetNode = graphData.nodes.find((n) => n.id === graphFocusNodeId);
    if (!targetNode) {
      SetGraphFocusNodeId(null);
      return;
    }

    const category = getFileType(targetNode.type);
    setSelectedTypes((prev) => {
      if (prev.has(category)) return prev;
      const next = new Set(prev);
      next.add(category);
      return next;
    });

    setFocusedNode(targetNode);
    setSelectedLink(null);
    setActiveNeighbors(computeHops(targetNode.id, graphData.links));

    if (clustersData?.clusters) {
      const parentCluster = clustersData.clusters.find((c) =>
        c.memberIds.includes(targetNode.id)
      );
      if (parentCluster) {
        setActiveClusterId(parentCluster.clusterId);
        setShowClusterPanel(true);
      } else {
        setActiveClusterId(null);
      }
    }

    const timer = setTimeout(() => {
      const liveNode =
        filteredData.nodes.find((n) => n.id === targetNode.id) || targetNode;
      if (fgRef.current && typeof liveNode.x === "number" && typeof liveNode.y === "number") {
        fgRef.current.centerAt(liveNode.x, liveNode.y, 800);
        fgRef.current.zoom(2.5, 800);
      }
      SetGraphFocusNodeId(null);
    }, 250);

    return () => clearTimeout(timer);
  }, [
    graphFocusNodeId,
    graphData.nodes,
    graphData.links,
    filteredData.nodes,
    clustersData,
    computeHops,
    SetGraphFocusNodeId,
  ]);

  const openNodePreview = useCallback(
  (node: GraphNode) => {
    SetPreviewedFile({
      id: node.id,
      creator_id: "",
      name: node.name,
      type: node.type,
      description: node.description ?? null,
      file_id: node.file_id ?? null,
      createdAt: node.createdAt,
      creator_email: node.creator_email,
    } as File);
    SetLayoutState(1);
  },
  [SetPreviewedFile, SetLayoutState]
);

  const handleNodeClick = (node: GraphNode) => {
  setSelectedLink(null);
  openNodePreview(node);

  if (focusedNode?.id === node.id) {
    setFocusedNode(null);
    setActiveNeighbors({ hop1: new Set(), hop2: new Set() });
    return;
  }
  setFocusedNode(node);
  setActiveNeighbors(computeHops(node.id));

  if (clustersData?.clusters) {
    const parentCluster = clustersData.clusters.find((c) =>
      c.memberIds.includes(node.id)
    );
    setActiveClusterId(parentCluster ? parentCluster.clusterId : null);
  }

  fgRef.current?.centerAt(node.x, node.y, 800);
  fgRef.current?.zoom(2.5, 800);
};

const handleNodeHover = (node: GraphNode | null) => {
  if (hoverTimerRef.current) {
    clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = null;
  }

  if (node) {
    hoverTimerRef.current = setTimeout(() => {
      openNodePreview(node);
    }, 1000);
  }
};

  const handleFocusSearchMatch = (node: GraphNode) => {
    setSelectedLink(null);
    setFocusedNode(node);
    setActiveNeighbors(computeHops(node.id));
    if (clustersData?.clusters) {
      const parentCluster = clustersData.clusters.find((c) =>
        c.memberIds.includes(node.id)
      );
      setActiveClusterId(parentCluster ? parentCluster.clusterId : null);
    }
    if (typeof node.x === "number" && typeof node.y === "number") {
      fgRef.current?.centerAt(node.x, node.y, 750);
      fgRef.current?.zoom(2.4, 750);
    }
  };

  const handleLinkClick = (link: GraphLink) => {
    setSelectedLink(link);
    setRelationshipDraft(link.relationship || "RELATED_TO");
  };

  const handleFocusCluster = (cluster: ClusterSummary) => {
    setActiveClusterId(cluster.clusterId);
    setSelectedLink(null);
    const centroidNode = graphData.nodes.find((n) => n.id === cluster.clusterId);

    if (centroidNode && fgRef.current) {
      fgRef.current.centerAt(centroidNode.x, centroidNode.y, 800);
      fgRef.current.zoom(2.2, 800);
      setFocusedNode(centroidNode);
      setActiveNeighbors(computeHops(centroidNode.id));
    }
  };

  const handleRenameNode = async (node: GraphNode) => {
    const newName = window.prompt("Rename Node:", node.name);
    if (!newName || newName.trim() === "" || newName === node.name) return;
    const trimmed = newName.trim();

    const res = await fetch("/api/graph", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "node", id: node.id, name: trimmed }),
    });

    if (res.ok) {
      const existing = filesMap.get(node.id);
      if (existing) {
        UpdateFiles([{ ...existing, name: trimmed }]);
      }
      await loadGraph();
      await loadClusters();
    }
  };

  const handleUpdateEdgeRelationship = async (edgeId: string, newRel: string) => {
    const cleanRel = newRel.trim();
    if (!cleanRel) return;
    setSavingEdge(true);
    try {
      const res = await fetch("/api/graph", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "edge",
          id: edgeId,
          relationship: cleanRel,
        }),
      });
      if (res.ok) {
        setGraphData((prev) => ({
          ...prev,
          links: prev.links.map((l) =>
            l.id === edgeId ? { ...l, relationship: cleanRel } : l
          ),
        }));
        if (selectedLink?.id === edgeId) {
          setSelectedLink((prev) =>
            prev ? { ...prev, relationship: cleanRel } : null
          );
        }
      }
    } finally {
      setSavingEdge(false);
    }
  };

  const handleCreateEdge = async () => {
    if (!focusedNode || !newTargetNodeId || newTargetNodeId === focusedNode.id) return;
    const cleanRel = newRelationshipType.trim() || "RELATED_TO";
    setSavingEdge(true);
    try {
      const res = await fetch("/api/graph", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from_id: focusedNode.id,
          to_id: newTargetNodeId,
          relationship: cleanRel,
        }),
      });
      if (res.ok) {
        setNewTargetNodeId("");
        await loadGraph();
        await loadClusters();
        setActiveNeighbors(computeHops(focusedNode.id));
      }
    } finally {
      setSavingEdge(false);
    }
  };

  const handleDeleteEdge = async (link: GraphLink) => {
    await fetch("/api/graph", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ edge_id: link.id }),
    });
    if (selectedLink?.id === link.id) {
      setSelectedLink(null);
    }
    await loadGraph();
    await loadClusters();
  };

  const focusedNodeLinks = useMemo(() => {
    if (!focusedNode) return [];
    return filteredData.links.filter((l) => {
      const s = getEndpointId(l.source);
      const t = getEndpointId(l.target);
      return s === focusedNode.id || t === focusedNode.id;
    });
  }, [focusedNode, filteredData.links]);

  const focusedNodeCluster = useMemo(() => {
    if (!focusedNode || !clustersData?.clusters) return null;
    return (
      clustersData.clusters.find((c) => c.memberIds.includes(focusedNode.id)) ??
      null
    );
  }, [focusedNode, clustersData]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", background: "#1f242f" }}>
      {/* Media Type Filter + Graph Search Bar */}
      <div
        style={{
          position: "absolute",
          top: "1rem",
          left: "1rem",
          zIndex: 10,
          display: "flex",
          flexDirection: "column",
          gap: "0.45rem",
          maxWidth: "calc(100% - 22rem)",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "0.5rem",
            background: "rgba(42, 46, 62, 0.88)",
            padding: "0.5rem 0.75rem",
            borderRadius: "8px",
            backdropFilter: "blur(6px)",
          }}
        >
          {Object.keys(COLOR_MAP)
            .filter((t) => t !== "Unknown")
            .map((category) => {
              const active = selectedTypes.has(category);
              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => {
                    const next = new Set(selectedTypes);
                    if (active) next.delete(category);
                    else next.add(category);
                    setSelectedTypes(next);
                  }}
                  style={{
                    border: `1px solid ${COLOR_MAP[category]}`,
                    background: active ? COLOR_MAP[category] : "transparent",
                    color: active ? "#111" : "#fff",
                    borderRadius: "4px",
                    padding: "0.25rem 0.5rem",
                    cursor: "pointer",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                  }}
                >
                  {category}
                </button>
              );
            })}

          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search graph..."
            aria-label="Search graph"
            style={{
              background: "rgba(17, 24, 39, 0.75)",
              color: "#fff",
              border: "1px solid rgba(255, 255, 255, 0.2)",
              borderRadius: "4px",
              padding: "0.25rem 0.5rem",
              fontSize: "0.75rem",
              width: "160px",
              outline: "none",
            }}
          />

          {isSearchActive && (
            <span style={{ fontSize: "0.72rem", color: "#fbbf24", fontWeight: 600 }}>
              {matchedNodes.length} match{matchedNodes.length === 1 ? "" : "es"}
            </span>
          )}
        </div>

        {isSearchActive && (
          <div
            style={{
              background: "rgba(31, 36, 47, 0.95)",
              border: "1px solid rgba(255, 255, 255, 0.14)",
              borderRadius: "8px",
              padding: "0.4rem 0.5rem",
              maxHeight: "180px",
              overflowY: "auto",
              width: "260px",
              boxShadow: "0 8px 24px rgba(0, 0, 0, 0.4)",
            }}
          >
            {matchedNodes.length === 0 ? (
              <div style={{ fontSize: "0.73rem", color: "#9ca3af", padding: "0.25rem 0.4rem" }}>
                No matching nodes in graph.
              </div>
            ) : (
              matchedNodes.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => handleFocusSearchMatch(node)}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.4rem",
                    background: "transparent",
                    border: "none",
                    borderRadius: "4px",
                    padding: "0.3rem 0.45rem",
                    color: "#fbbf24",
                    fontSize: "0.74rem",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      fontWeight: 600,
                    }}
                  >
                    {getDisplayFileName(node.name, node.type) || "Untitled"}
                  </span>
                  <span style={{ fontSize: "0.66rem", color: "#9ca3af", flexShrink: 0 }}>
                    {getFileType(node.type)}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Cluster Observer Panel (Top-Right) */}
      <div
        style={{
          position: "absolute",
          top: "1rem",
          right: "1rem",
          zIndex: 10,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
        }}
      >
        <button
          type="button"
          onClick={() => setShowClusterPanel((prev) => !prev)}
          style={{
            background: "var(--accent-color)",
            color: "var(--foreground)",
            border: "1px solid var(--bundle-color-2)",
            borderRadius: "6px",
            padding: "0.35rem 0.75rem",
            fontSize: "0.8rem",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          {showClusterPanel ? "Close Cluster Observer" : "Observe Clusters (AQL)"}
        </button>

        {showClusterPanel && clustersData && (
          <div
            style={{
              marginTop: "0.5rem",
              width: "280px",
              maxHeight: "70vh",
              overflowY: "auto",
              background: "rgba(31, 36, 47, 0.95)",
              border: "1px solid rgba(255, 255, 255, 0.12)",
              borderRadius: "8px",
              padding: "0.75rem",
              boxShadow: "0 8px 32px rgba(0, 0, 0, 0.4)",
              backdropFilter: "blur(8px)",
            }}
          >
            <div style={{ fontSize: "0.85rem", fontWeight: 700, marginBottom: "0.5rem", color: "#fff" }}>
              Observed Graph Clusters ({clustersData.clusters?.length ?? 0})
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              {(clustersData.clusters ?? []).map((c) => {
                const isSelected = activeClusterId === c.clusterId;
                return (
                  <div
                    key={c.clusterId}
                    onClick={() => handleFocusCluster(c)}
                    style={{
                      padding: "0.5rem",
                      borderRadius: "6px",
                      border: isSelected
                        ? "1px solid var(--bundle-color-2)"
                        : "1px solid rgba(255,255,255,0.08)",
                      background: isSelected
                        ? "rgba(215, 130, 126, 0.15)"
                        : "rgba(255,255,255,0.03)",
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: "0.8rem", color: "#fff" }}>
                      {c.centroidName}
                    </div>
                    <div style={{ fontSize: "0.7rem", color: "#9ca3af", marginTop: "0.2rem" }}>
                      {c.memberCount} linked elements
                    </div>
                    <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", marginTop: "0.3rem" }}>
                      {c.typeBreakdown.map((t) => (
                        <span
                          key={t.type}
                          style={{
                            fontSize: "0.65rem",
                            background: "rgba(255,255,255,0.1)",
                            padding: "0.1rem 0.3rem",
                            borderRadius: "3px",
                            color: "#d3d3d3",
                          }}
                        >
                          {t.type}: {t.count}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}

              {clustersData.unlinkedCount > 0 && (
                <div
                  style={{
                    padding: "0.5rem",
                    borderRadius: "6px",
                    background: "rgba(255,255,255,0.02)",
                    border: "1px dashed rgba(255,255,255,0.15)",
                    fontSize: "0.75rem",
                    color: "#9ca3af",
                  }}
                >
                  <strong>Unlinked Files:</strong> {clustersData.unlinkedCount} items
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Relationship & Node Inspector Panel (Bottom-Left) */}
      {(selectedLink || focusedNode) && (
        <div
          style={{
            position: "absolute",
            bottom: "1rem",
            left: "1rem",
            zIndex: 10,
            width: "340px",
            maxHeight: "62vh",
            overflowY: "auto",
            background: "rgba(31, 36, 47, 0.96)",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            borderRadius: "8px",
            padding: "0.85rem",
            boxShadow: "0 12px 36px rgba(0, 0, 0, 0.45)",
            backdropFilter: "blur(8px)",
            display: "flex",
            flexDirection: "column",
            gap: "0.65rem",
          }}
        >
          {selectedLink ? (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontWeight: 700, fontSize: "0.85rem", color: "#fff" }}>
                  Edit Edge Relationship
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedLink(null)}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#9ca3af",
                    cursor: "pointer",
                    fontSize: "0.85rem",
                  }}
                >
                  ✕
                </button>
              </div>

              <div style={{ fontSize: "0.75rem", color: "#d3d3d3", lineHeight: 1.4 }}>
                <strong>
                  {getDisplayFileName(
                    nodeMap.get(getEndpointId(selectedLink.source))?.name,
                    nodeMap.get(getEndpointId(selectedLink.source))?.type
                  ) || "Source"}
                </strong>{" "}
                →{" "}
                <strong>
                  {getDisplayFileName(
                    nodeMap.get(getEndpointId(selectedLink.target))?.name,
                    nodeMap.get(getEndpointId(selectedLink.target))?.type
                  ) || "Target"}
                </strong>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.3rem" }}>
                {RELATIONSHIP_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRelationshipDraft(preset)}
                    style={{
                      fontSize: "0.68rem",
                      padding: "0.2rem 0.45rem",
                      borderRadius: "4px",
                      border:
                        relationshipDraft === preset
                          ? "1px solid var(--bundle-color-2)"
                          : "1px solid rgba(255,255,255,0.15)",
                      background:
                        relationshipDraft === preset
                          ? "rgba(215, 130, 126, 0.22)"
                          : "rgba(255,255,255,0.05)",
                      color: "#fff",
                      cursor: "pointer",
                    }}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div style={{ display: "flex", gap: "0.4rem" }}>
                <input
                  type="text"
                  value={relationshipDraft}
                  maxLength={60}
                  onChange={(e) => setRelationshipDraft(e.target.value)}
                  placeholder="Relationship label..."
                  style={{
                    flex: 1,
                    padding: "0.35rem 0.5rem",
                    fontSize: "0.78rem",
                    borderRadius: "4px",
                    border: "1px solid rgba(255,255,255,0.2)",
                    background: "rgba(0,0,0,0.3)",
                    color: "#fff",
                    outline: "none",
                  }}
                />
                <button
                  type="button"
                  disabled={savingEdge || !relationshipDraft.trim()}
                  onClick={() =>
                    handleUpdateEdgeRelationship(selectedLink.id, relationshipDraft)
                  }
                  style={{
                    background: "var(--bundle-color-2)",
                    color: "#fff",
                    border: "none",
                    borderRadius: "4px",
                    padding: "0.35rem 0.65rem",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Save
                </button>
              </div>

              <button
                type="button"
                onClick={() => handleDeleteEdge(selectedLink)}
                style={{
                  background: "transparent",
                  color: "var(--delete-color-2)",
                  border: "1px solid var(--delete-color-2)",
                  borderRadius: "4px",
                  padding: "0.3rem 0.5rem",
                  fontSize: "0.73rem",
                  cursor: "pointer",
                  alignSelf: "flex-start",
                }}
              >
                Delete Relationship Edge
              </button>
            </>
          ) : (
            focusedNode && (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: "0.85rem",
                        color: "#fff",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {getDisplayFileName(focusedNode.name, focusedNode.type)}
                    </div>
                    <div style={{ fontSize: "0.7rem", color: "#9ca3af" }}>
                      {focusedNodeCluster
                        ? `Cluster: ${focusedNodeCluster.centroidName} (${focusedNodeCluster.memberCount} items)`
                        : "Unclustered entry"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFocusedNode(null);
                      setActiveNeighbors({ hop1: new Set(), hop2: new Set() });
                    }}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "#9ca3af",
                      cursor: "pointer",
                      fontSize: "0.85rem",
                    }}
                  >
                    ✕
                  </button>
                </div>

                {/* Existing Relationships List */}
                <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "#d3d3d3" }}>
                  Relationships ({focusedNodeLinks.length})
                </div>

                {focusedNodeLinks.length === 0 ? (
                  <div style={{ fontSize: "0.72rem", color: "#9ca3af" }}>
                    No relationships yet. Add one below or click any edge to edit.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                    {focusedNodeLinks.map((link) => {
                      const sId = getEndpointId(link.source);
                      const tId = getEndpointId(link.target);
                      const otherId = sId === focusedNode.id ? tId : sId;
                      const otherNode = nodeMap.get(otherId);
                      const otherName =
                        getDisplayFileName(otherNode?.name, otherNode?.type) || otherId;

                      return (
                        <div
                          key={link.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "0.4rem",
                            padding: "0.4rem 0.5rem",
                            background: "rgba(255,255,255,0.04)",
                            borderRadius: "6px",
                            border: "1px solid rgba(255,255,255,0.08)",
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                fontSize: "0.74rem",
                                color: "#fff",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {otherName}
                            </div>
                            <div style={{ fontSize: "0.66rem", color: "var(--bundle-color-2)" }}>
                              {link.relationship || "RELATED_TO"}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleLinkClick(link)}
                            style={{
                              background: "rgba(255,255,255,0.08)",
                              color: "#fff",
                              border: "1px solid rgba(255,255,255,0.16)",
                              borderRadius: "4px",
                              padding: "0.2rem 0.45rem",
                              fontSize: "0.68rem",
                              cursor: "pointer",
                            }}
                          >
                            Edit
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Add New Relationship to Focused Node */}
                <div
                  style={{
                    marginTop: "0.25rem",
                    paddingTop: "0.5rem",
                    borderTop: "1px solid rgba(255,255,255,0.1)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.4rem",
                  }}
                >
                  <div style={{ fontSize: "0.73rem", fontWeight: 600, color: "#d3d3d3" }}>
                    + Link to Entry
                  </div>
                  <select
                    value={newTargetNodeId}
                    onChange={(e) => setNewTargetNodeId(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "0.35rem",
                      fontSize: "0.74rem",
                      borderRadius: "4px",
                      background: "rgba(0,0,0,0.35)",
                      color: "#fff",
                      border: "1px solid rgba(255,255,255,0.18)",
                    }}
                  >
                    <option value="">Select target entry...</option>
                    {graphData.nodes
                      .filter((n) => n.id !== focusedNode.id)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {getDisplayFileName(n.name, n.type)} ({getFileType(n.type)})
                        </option>
                      ))}
                  </select>
                  <div style={{ display: "flex", gap: "0.4rem" }}>
                    <input
                      type="text"
                      list="relationship-presets"
                      value={newRelationshipType}
                      maxLength={60}
                      onChange={(e) => setNewRelationshipType(e.target.value)}
                      placeholder="Relationship (e.g. RELATED_TO)"
                      style={{
                        flex: 1,
                        padding: "0.35rem 0.5rem",
                        fontSize: "0.74rem",
                        borderRadius: "4px",
                        background: "rgba(0,0,0,0.35)",
                        color: "#fff",
                        border: "1px solid rgba(255,255,255,0.18)",
                      }}
                    />
                    <datalist id="relationship-presets">
                      {RELATIONSHIP_PRESETS.map((p) => (
                        <option key={p} value={p} />
                      ))}
                    </datalist>
                    <button
                      type="button"
                      disabled={savingEdge || !newTargetNodeId}
                      onClick={handleCreateEdge}
                      style={{
                        background: "var(--bundle-color-2)",
                        color: "#fff",
                        border: "none",
                        borderRadius: "4px",
                        padding: "0.35rem 0.65rem",
                        fontSize: "0.74rem",
                        fontWeight: 600,
                        cursor: "pointer",
                        opacity: !newTargetNodeId ? 0.5 : 1,
                      }}
                    >
                      Link
                    </button>
                  </div>
                </div>
              </>
            )
          )}
        </div>
      )}

      {/* 2D Force Direction Simulation Canvas */}
      <ForceGraph2D
        ref={fgRef}
        graphData={filteredData}
        nodeLabel={(n: GraphNode) =>
          `${getDisplayFileName(n.name, n.type) || "Untitled"} (${getFileType(n.type)})`
        }
        nodeColor={(node: GraphNode) => {
          const cat = getFileType(node.type);
          const baseColor = COLOR_MAP[cat] || COLOR_MAP.Unknown;

          if (isSearchActive) {
            if (matchedNodeIds.has(node.id)) return "#38bdf8";
            if (searchSubgraphIds.has(node.id)) return baseColor;
            return "rgba(255,255,255,0.1)";
          }

          if (!focusedNode) return baseColor;
          if (node.id === focusedNode.id) return "#ffffff";
          if (activeNeighbors.hop1.has(node.id) || activeNeighbors.hop2.has(node.id))
            return baseColor;
          return "rgba(255,255,255,0.12)";
        }}
        nodeRelSize={7}
        nodeCanvasObjectMode="after"
        nodeCanvasObject={(
          node: GraphNode,
          ctx: CanvasRenderingContext2D,
          globalScale: number
        ) => {
          const label = getDisplayFileName(node.name, node.type) || "Untitled";
          const scale = typeof globalScale === "number" && globalScale > 0 ? globalScale : 1;
          const isMatched = matchedNodeIds.has(node.id);
          const fontSize = Math.max((isMatched ? 14 : 12) / scale, 3.5);

          ctx.save();
          ctx.font = `${isMatched ? "700 " : ""}${fontSize}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";

          const isDimmed = isSearchActive
            ? !searchSubgraphIds.has(node.id)
            : Boolean(
                focusedNode &&
                  node.id !== focusedNode.id &&
                  !activeNeighbors.hop1.has(node.id)
              );

          ctx.fillStyle = isMatched
            ? "#38bdf8"
            : isDimmed
              ? "rgba(255,255,255,0.18)"
              : "#ffffff";
          ctx.fillText(label, node.x ?? 0, (node.y ?? 0) + (7 + 2 / scale));
          ctx.restore();
        }}
        linkColor={(link: GraphLink) => {
          if (selectedLink?.id === link.id) return "#fbbf24";
          const s = getEndpointId(link.source);
          const t = getEndpointId(link.target);

          if (isSearchActive) {
            if (matchedNodeIds.has(s) || matchedNodeIds.has(t)) return "#fbbf24";
            if (searchSubgraphIds.has(s) && searchSubgraphIds.has(t)) {
              return "rgba(215, 130, 126, 0.85)";
            }
            return "rgba(255, 255, 255, 0.06)";
          }

          if (!focusedNode) return "rgba(215, 130, 126, 0.75)";
          if (s === focusedNode.id || t === focusedNode.id) return "#d7827e";
          return "rgba(255, 255, 255, 0.08)";
        }}
        linkWidth={(link: GraphLink) => {
          if (selectedLink?.id === link.id) return 3.5;
          const s = getEndpointId(link.source);
          const t = getEndpointId(link.target);
          if (isSearchActive && (matchedNodeIds.has(s) || matchedNodeIds.has(t))) {
            return 3;
          }
          return focusedNode && (s === focusedNode.id || t === focusedNode.id) ? 3 : 2;
        }}
        linkCanvasObjectMode={() => "after"}
        linkCanvasObject={(
          link: GraphLink,
          ctx: CanvasRenderingContext2D,
          globalScale: number
        ) => {
          const sNode = typeof link.source === "object" ? link.source : null;
          const tNode = typeof link.target === "object" ? link.target : null;
          if (
            !sNode ||
            !tNode ||
            sNode.x == null ||
            tNode.x == null ||
            sNode.y == null ||
            tNode.y == null
          ) {
            return;
          }

          const isSelectedEdge = selectedLink?.id === link.id;
          const isConnectedToFocused =
            focusedNode &&
            (sNode.id === focusedNode.id || tNode.id === focusedNode.id);
          const isConnectedToMatch =
            isSearchActive &&
            (matchedNodeIds.has(sNode.id) || matchedNodeIds.has(tNode.id));

          if (!isSelectedEdge && !isConnectedToFocused && !isConnectedToMatch) return;

          const label = link.relationship || "CONTAINS";
          const midX = (sNode.x + tNode.x) / 2;
          const midY = (sNode.y + tNode.y) / 2;
          const scale = typeof globalScale === "number" && globalScale > 0 ? globalScale : 1;
          const fontSize = Math.max(10 / scale, 3);

          ctx.save();
          ctx.font = `600 ${fontSize}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = isSelectedEdge || isConnectedToMatch ? "#fbbf24" : "#fcefef";
          ctx.fillText(label, midX, midY);
          ctx.restore();
        }}
        onNodeClick={handleNodeClick}
        onNodeRightClick={handleRenameNode}
        onLinkClick={handleLinkClick}
        onLinkRightClick={handleDeleteEdge}
        onNodeHover={handleNodeHover}
        cooldownTicks={120}
      />
    </div>
  );
};