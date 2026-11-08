"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import dynamic from "next/dynamic";
import { getFileType } from "@/lib/client/getFileType";
import { useFileStore, type File } from "../State Manager/appManager";

// AQL Cluster summary management and observation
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

// ForceGraph2D requires dynamic import without SSR
const ForceGraph2D = dynamic(() => import("react-force-graph-2d"), {ssr: false,}) as any;

type GraphNode = {
  id: string;
  name: string;
  type: string;
  description?: string;
  file_id?: string;
  createdAt: string;
  creator_email: string;
  x?: number;
  y?: number;
};

type GraphLink = {
  id: string;
  source: string | GraphNode;
  target: string | GraphNode;
  relationship: string;
};

const COLOR_MAP: Record<string, string> = {
  Linq: "#d7827e",
  Document: "#ea9d34",
  Note: "#2a9d8f",
  Recording: "#286983",
  Image: "#56949f",
  Unknown: "#9ca3af",
};

export const GraphCanvas = () => {
  const fgRef = useRef<any>(null);
  const hoverTimerRef = useRef<NodeJS.Timeout | null>(null);

  const [graphData, setGraphData] = useState<{ nodes: GraphNode[]; links: GraphLink[] }>({
    nodes: [],
    links: [],
  });
  const [selectedTypes, setSelectedTypes] = useState<Set<string>>(
    new Set(["Linq", "Document", "Note", "Recording", "Image"])
  );
  const [focusedNode, setFocusedNode] = useState<GraphNode | null>(null);
  const [activeNeighbors, setActiveNeighbors] = useState<{
    hop1: Set<string>;
    hop2: Set<string>;
  }>({ hop1: new Set(), hop2: new Set() });

    // State and fetch logic for clusters
    const [clustersData, setClustersData] = useState<ClusterDataResponse | null>(null);
    const [showClusterPanel, setShowClusterPanel] = useState(false);
    const [activeClusterId, setActiveClusterId] = useState<string | null>(null);
  
    const loadClusters = useCallback(async () => {
        try {
          const res = await fetch("/api/graph?clusters=true");
          const json = await res.json();
          if (json.data) {
            setClustersData({
              clusters: Array.isArray(json.data.clusters) ? json.data.clusters : [],
              unlinkedCount: Number(json.data.unlinkedCount ?? 0),
              unlinkedMembers: Array.isArray(json.data.unlinkedMembers) ? json.data.unlinkedMembers : [],
            });
          }
        } catch (err) {
          console.error("Failed to load graph clusters:", err);
        }
    }, []);

    // Cluster navigation handler
    const handleFocusCluster = (cluster: ClusterSummary) => {
        setActiveClusterId(cluster.clusterId);
        const centroidNode = graphData.nodes.find((n) => n.id === cluster.clusterId);
      
        if (centroidNode && fgRef.current) {
          // Zoom in and center on the cluster's centroid
          fgRef.current.centerAt(centroidNode.x, centroidNode.y, 800);
          fgRef.current.zoom(2.2, 800);
          setFocusedNode(centroidNode);
          setActiveNeighbors(computeHops(centroidNode));
        }
    };

  const SetPreviewedFile = useFileStore((state) => state.SetPreviewedFile);
  const SetLayoutState = useFileStore((state) => state.SetLayoutState);

  // Fetch full graph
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

  // Ability to filter nodes & links based on media type
  const filteredData = useMemo(() => {
    const visibleNodes = graphData.nodes.filter((n) =>
      selectedTypes.has(getFileType(n.type))
    );
    const visibleNodeIds = new Set(visibleNodes.map((n) => n.id));

    const visibleLinks = graphData.links.filter((l) => {
      const s = typeof l.source === "object" ? (l.source as any).id : l.source;
      const t = typeof l.target === "object" ? (l.target as any).id : l.target;
      return visibleNodeIds.has(s) && visibleNodeIds.has(t);
    });

    return { nodes: visibleNodes, links: visibleLinks };
  }, [graphData, selectedTypes]);

  // Traversal. Calculates 1-hop and 2-hop neighbor IDs
  const computeHops = (node: GraphNode) => {
    const hop1 = new Set<string>();
    const hop2 = new Set<string>();

    // 1-hop
    filteredData.links.forEach((link) => {
      const s = typeof link.source === "object" ? (link.source as any).id : link.source;
      const t = typeof link.target === "object" ? (link.target as any).id : link.target;
      if (s === node.id) hop1.add(t);
      if (t === node.id) hop1.add(s);
    });

    // 2-hop
    filteredData.links.forEach((link) => {
      const s = typeof link.source === "object" ? (link.source as any).id : link.source;
      const t = typeof link.target === "object" ? (link.target as any).id : link.target;
      if (hop1.has(s) && t !== node.id && !hop1.has(t)) hop2.add(t);
      if (hop1.has(t) && s !== node.id && !hop1.has(s)) hop2.add(s);
    });

    return { hop1, hop2 };
  };

  const handleNodeClick = (node: any) => {
    if (focusedNode?.id === node.id) {
      setFocusedNode(null);
      setActiveNeighbors({ hop1: new Set(), hop2: new Set() });
      return;
    }
    setFocusedNode(node);
    setActiveNeighbors(computeHops(node));

    // By default, center and zoom camera on selected node
    fgRef.current?.centerAt(node.x, node.y, 800);
    fgRef.current?.zoom(2.5, 800);
  };

  // Hover for 1-second over node for note details
  const handleNodeHover = (node: any) => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }

    if (node) {
      hoverTimerRef.current = setTimeout(() => {
        // Open the preview peek bar in the dashboard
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
      }, 1000); // 1-second threshold
    }
  };

  // Node editing handler
  const handleRenameNode = async (node: GraphNode) => {
    const newName = window.prompt("Rename Node:", node.name);
    if (!newName || newName === node.name) return;

    await fetch("/api/graph", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "node", id: node.id, name: newName }),
    });
    loadGraph();
  };

  // Edge removal handler
  const handleDeleteEdge = async (link: GraphLink) => {
    if (!window.confirm("Remove this link edge?")) return;
    await fetch("/api/graph", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ edge_id: link.id }),
    });
    loadGraph();
  };

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", background: "#1f242f" }}>
      {/* Media Type Filter Bar */}
      <div
        style={{
          position: "absolute",
          top: "1rem",
          left: "1rem",
          zIndex: 10,
          display: "flex",
          gap: "0.5rem",
          background: "rgba(42, 46, 62, 0.85)",
          padding: "0.5rem 0.75rem",
          borderRadius: "8px",  
          backdropFilter: "blur(6px)",
        }}
      >
        {Object.keys(COLOR_MAP).filter((t) => t !== "Unknown").map((category) => {
          const active = selectedTypes.has(category);
          return (
            <button
              key={category}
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
                      border: isSelected ? "1px solid var(--bundle-color-2)" : "1px solid rgba(255,255,255,0.08)",
                      background: isSelected ? "rgba(215, 130, 126, 0.15)" : "rgba(255,255,255,0.03)",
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

        {/* 2D Force Direction Simulation Canvas */}
        <ForceGraph2D
          ref={fgRef}
          graphData={filteredData}
          nodeLabel={(n: any) => `${n.name || "Untitled"} (${getFileType(n.type)})`}
          nodeColor={(node: any) => {
            const cat = getFileType(node.type);
            const baseColor = COLOR_MAP[cat] || COLOR_MAP.Unknown;
            if (!focusedNode) return baseColor;
            if (node.id === focusedNode.id) return "#ffffff";
            if (activeNeighbors.hop1.has(node.id) || activeNeighbors.hop2.has(node.id)) return baseColor;
            return "rgba(255,255,255,0.12)";
          }}
          nodeRelSize={7}
          nodeCanvasObjectMode={() => "after"}
          nodeCanvasObject={(node: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
            const label = node.name || "Untitled";
            // Guard against 0, NaN, or Infinity
            const scale = typeof globalScale === "number" && globalScale > 0 ? globalScale : 1;
            const fontSize = Math.max(12 / scale, 3.5);

            ctx.save();
            ctx.font = `${fontSize}px sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "top";

            const isDimmed = focusedNode && node.id !== focusedNode.id && !activeNeighbors.hop1.has(node.id);
            ctx.fillStyle = isDimmed ? "rgba(255,255,255,0.2)" : "#ffffff";
            ctx.fillText(label, node.x, node.y + (7 + 2 / scale));
            ctx.restore();
          }}
          linkColor={(link: any) => {
            const s = typeof link.source === "object" ? link.source.id : link.source;
            const t = typeof link.target === "object" ? link.target.id : link.target;
            if (!focusedNode) return "rgba(215, 130, 126, 0.75)"; // Clean solid salmon line
            if (s === focusedNode.id || t === focusedNode.id) return "#d7827e";
            return "rgba(255, 255, 255, 0.08)";
          }}
          linkWidth={(link: any) => {
            const s = typeof link.source === "object" ? link.source.id : link.source;
            const t = typeof link.target === "object" ? link.target.id : link.target;
            return focusedNode && (s === focusedNode.id || t === focusedNode.id) ? 3 : 2;
          }}
          onNodeClick={handleNodeClick}
          onNodeRightClick={handleRenameNode}
          onLinkRightClick={handleDeleteEdge}
          onNodeHover={handleNodeHover}
          cooldownTicks={120}
        />
    </div>
  );
};