import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileSearch,
  FlaskConical,
  Maximize2,
  Pause,
  Play,
  Plus,
  Minus,
  RotateCcw,
  Tag,
  Upload,
} from 'lucide-react';
import { getFriendlyCategoryName } from '../engine/dependencyParser';
import { getLabelColor, stepForceLayout } from '../engine/graphModel';
import type { GraphEdge, GraphNode, TransactionDiff } from '../engine/types';

interface GraphCanvasProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedNodeId: number | null;
  highlightedNodeIds: number[];
  highlightedEdgeIds: number[];
  hiddenLabels: Set<string>;
  transactionDiff: TransactionDiff;
  inTransaction: boolean;
  darkMode: boolean;
  highlightNote?: string | null;
  onSelectNode: (nodeId: number | null) => void;
  onPositionsUpdated?: (nodes: GraphNode[]) => void;
  onClearHighlight?: () => void;
  onAddFirstNode?: () => void;
  onImportProjectFile?: (rawText: string, fileName: string) => { error: string | null };
  onLoadRealisticSample?: () => void;
  onPlayGuide?: () => void;
  hasCompletedGuide?: boolean;
}

function getFriendlyGlyph(label: string): string {
  switch (label) {
    case 'YourApp':
      return 'APP';
    case 'StrictLicense':
      return 'RISK';
    case 'ReviewLicense':
      return 'REV';
    case 'UnlistedLicense':
      return 'CHK';
    case 'SafeLibrary':
      return 'LIB';
    default:
      return label.slice(0, 3).toUpperCase();
  }
}

export const GraphCanvas: React.FC<GraphCanvasProps> = ({
  nodes,
  edges,
  selectedNodeId,
  highlightedNodeIds,
  highlightedEdgeIds,
  hiddenLabels,
  transactionDiff,
  inTransaction,
  darkMode,
  highlightNote,
  onSelectNode,
  onPositionsUpdated,
  onClearHighlight,
  onAddFirstNode,
  onImportProjectFile,
  onLoadRealisticSample,
  onPlayGuide,
  hasCompletedGuide,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const emptyFileInputRef = useRef<HTMLInputElement | null>(null);

  const [physicsEnabled, setPhysicsEnabled] = useState(true);
  const [showAllEdgeLabels, setShowAllEdgeLabels] = useState(false);
  const [hoveredNodeName, setHoveredNodeName] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [emptyUploadError, setEmptyUploadError] = useState<string | null>(null);

  const simNodesRef = useRef<GraphNode[]>([]);
  const edgesRef = useRef<GraphEdge[]>([]);
  const cameraRef = useRef({ x: 0, y: 0, scale: 0.85 });
  const dragStateRef = useRef<{
    type: 'none' | 'pan' | 'node';
    nodeId: number | null;
    startX: number;
    startY: number;
    camStartX: number;
    camStartY: number;
    moved: boolean;
  }>({
    type: 'none',
    nodeId: null,
    startX: 0,
    startY: 0,
    camStartX: 0,
    camStartY: 0,
    moved: false,
  });
  const hoveredIdRef = useRef<number | null>(null);
  const settleStepsRemainingRef = useRef(50);
  const drawFnRef = useRef<(() => void) | null>(null);

  const propsRef = useRef({
    selectedNodeId,
    highlightedNodeIds,
    highlightedEdgeIds,
    hiddenLabels,
    transactionDiff,
    darkMode,
    physicsEnabled,
    showAllEdgeLabels,
    onSelectNode,
    onPositionsUpdated,
  });
  propsRef.current = {
    selectedNodeId,
    highlightedNodeIds,
    highlightedEdgeIds,
    hiddenLabels,
    transactionDiff,
    darkMode,
    physicsEnabled,
    showAllEdgeLabels,
    onSelectNode,
    onPositionsUpdated,
  };

  const fitView = useCallback(() => {
    const visible = simNodesRef.current.filter(
      (n) => !propsRef.current.hiddenLabels.has(n.primaryLabel)
    );
    const canvas = canvasRef.current;
    if (!canvas || visible.length === 0) {
      cameraRef.current = { x: 0, y: 0, scale: 0.85 };
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of visible) {
      minX = Math.min(minX, n.x);
      maxX = Math.max(maxX, n.x);
      minY = Math.min(minY, n.y);
      maxY = Math.max(maxY, n.y);
    }
    const width = canvas.clientWidth || 880;
    const height = canvas.clientHeight || 540;
    const spanX = Math.max(260, maxX - minX + 210);
    const spanY = Math.max(220, maxY - minY + 170);
    const scale = Math.max(0.42, Math.min(1.12, Math.min(width / spanX, height / spanY)));
    cameraRef.current = {
      x: -(minX + maxX) / 2,
      y: -(minY + maxY) / 2,
      scale,
    };
    drawFnRef.current?.();
  }, []);

  useEffect(() => {
    const existingById = new Map(simNodesRef.current.map((n) => [n.internalId, n]));
    simNodesRef.current = nodes.map((n) => {
      const prev = existingById.get(n.internalId);
      if (prev) {
        return { ...n, x: prev.x, y: prev.y, vx: prev.vx, vy: prev.vy, pinned: prev.pinned };
      }
      return { ...n };
    });
    edgesRef.current = edges;
    settleStepsRemainingRef.current = 40;
    fitView();
  }, [nodes, edges, fitView]);

  useEffect(() => {
    drawFnRef.current?.();
  }, [
    selectedNodeId,
    highlightedNodeIds,
    highlightedEdgeIds,
    hiddenLabels,
    transactionDiff,
    darkMode,
    showAllEdgeLabels,
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const screenToWorld = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left - rect.width / 2;
      const sy = clientY - rect.top - rect.height / 2;
      const cam = cameraRef.current;
      return {
        x: sx / cam.scale - cam.x,
        y: sy / cam.scale - cam.y,
      };
    };

    const findNodeAt = (worldX: number, worldY: number): GraphNode | null => {
      const hidden = propsRef.current.hiddenLabels;
      for (let i = simNodesRef.current.length - 1; i >= 0; i--) {
        const node = simNodesRef.current[i];
        if (hidden.has(node.primaryLabel)) continue;
        const dx = worldX - node.x;
        const dy = worldY - node.y;
        if (dx * dx + dy * dy <= 28 * 28) {
          return node;
        }
      }
      return null;
    };

    const drawFrame = (now = performance.now()) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = container.clientWidth || 880;
      const height = container.clientHeight || 540;
      if (
        canvas.width !== Math.floor(width * dpr) ||
        canvas.height !== Math.floor(height * dpr)
      ) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const {
        selectedNodeId: selId,
        highlightedNodeIds: hiNodesArr,
        highlightedEdgeIds: hiEdgesArr,
        hiddenLabels: hidden,
        transactionDiff: diff,
        darkMode: isDark,
        showAllEdgeLabels: showAllEdges,
      } = propsRef.current;

      const visibleNodes = simNodesRef.current.filter((n) => !hidden.has(n.primaryLabel));
      const visibleNodeMap = new Map(visibleNodes.map((n) => [n.internalId, n]));
      const visibleEdges = edgesRef.current.filter(
        (e) => visibleNodeMap.has(e.sourceId) && visibleNodeMap.has(e.targetId)
      );

      const hiNodes = new Set(hiNodesArr);
      const hiEdges = new Set(hiEdgesArr);
      const hasHighlight = hiNodes.size > 0 || hiEdges.size > 0;
      const addedNodes = new Set(diff.addedNodeIds);
      const addedEdges = new Set(diff.addedEdgeIds);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const cam = cameraRef.current;
      ctx.translate(width / 2, height / 2);
      ctx.scale(cam.scale, cam.scale);
      ctx.translate(cam.x, cam.y);

      const pulsePhase = (now * 0.00058) % 1;

      // Track parallel/bidirectional edge pairs so they curve cleanly apart
      const pairCounts = new Map<string, number>();
      const pairIndex = new Map<number, { idx: number; total: number }>();
      for (const e of visibleEdges) {
        const key =
          e.sourceId < e.targetId
            ? `${e.sourceId}:${e.targetId}`
            : `${e.targetId}:${e.sourceId}`;
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
      }
      const pairSeen = new Map<string, number>();
      for (const e of visibleEdges) {
        const key =
          e.sourceId < e.targetId
            ? `${e.sourceId}:${e.targetId}`
            : `${e.targetId}:${e.sourceId}`;
        const idx = pairSeen.get(key) ?? 0;
        pairSeen.set(key, idx + 1);
        pairIndex.set(e.internalId, { idx, total: pairCounts.get(key) ?? 1 });
      }

      for (const edge of visibleEdges) {
        const src = visibleNodeMap.get(edge.sourceId);
        const dst = visibleNodeMap.get(edge.targetId);
        if (!src || !dst) continue;

        const isHighlighted = hiEdges.has(edge.internalId);
        const isStaged = addedEdges.has(edge.internalId);
        const isFocusAdj =
          (selId !== null && (src.internalId === selId || dst.internalId === selId)) ||
          (hoveredIdRef.current !== null &&
            (src.internalId === hoveredIdRef.current ||
              dst.internalId === hoveredIdRef.current));
        const dimmed = hasHighlight && !isHighlighted && !isStaged;

        const dx = dst.x - src.x;
        const dy = dst.y - src.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;
        const nx = -uy;
        const ny = ux;

        const pairMeta = pairIndex.get(edge.internalId) ?? { idx: 0, total: 1 };
        const curveOffset =
          pairMeta.total > 1
            ? (pairMeta.idx - (pairMeta.total - 1) / 2) * 34 * (src.internalId < dst.internalId ? 1 : -1)
            : 0;

        const x1 = src.x + ux * 24;
        const y1 = src.y + uy * 24;
        const x2 = dst.x - ux * 28;
        const y2 = dst.y - uy * 28;
        const cx = (x1 + x2) / 2 + nx * curveOffset;
        const cy = (y1 + y2) / 2 + ny * curveOffset;

        ctx.save();
        ctx.beginPath();
        if (isStaged) {
          ctx.setLineDash([6, 4]);
          ctx.strokeStyle = '#D97706';
          ctx.lineWidth = 2.4;
        } else if (isHighlighted) {
          ctx.strokeStyle = isDark ? '#E1D4C2' : '#6E473B';
          ctx.lineWidth = 2.6;
          ctx.shadowColor = isDark ? 'rgba(225, 212, 194, 0.42)' : 'rgba(110, 71, 59, 0.28)';
          ctx.shadowBlur = 9;
        } else if (isFocusAdj) {
          ctx.strokeStyle = isDark ? '#E1D4C2' : '#4A3628';
          ctx.lineWidth = 1.9;
        } else {
          ctx.strokeStyle = isDark
            ? dimmed
              ? 'rgba(167, 141, 120, 0.14)'
              : 'rgba(190, 181, 169, 0.36)'
            : dimmed
            ? 'rgba(110, 90, 76, 0.18)'
            : 'rgba(74, 54, 40, 0.32)';
          ctx.lineWidth = 1.25;
        }
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(cx, cy, x2, y2);
        ctx.stroke();

        // Arrowhead aligned with quadratic curve tangent at t = 1
        const tx = x2 - cx;
        const ty = y2 - cy;
        const angle = Math.atan2(ty || dy, tx || dx);
        const arrowSize = isHighlighted || isStaged ? 8.5 : 6;
        ctx.shadowBlur = 0;
        ctx.setLineDash([]);
        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(
          x2 - arrowSize * Math.cos(angle - Math.PI / 6),
          y2 - arrowSize * Math.sin(angle - Math.PI / 6)
        );
        ctx.lineTo(
          x2 - arrowSize * Math.cos(angle + Math.PI / 6),
          y2 - arrowSize * Math.sin(angle + Math.PI / 6)
        );
        ctx.closePath();
        ctx.fill();

        // Luminous traveling comet pulse along highlighted / staged paths
        if (isHighlighted || isStaged) {
          const t = pulsePhase;
          const inv = 1 - t;
          const px = inv * inv * x1 + 2 * inv * t * cx + t * t * x2;
          const py = inv * inv * y1 + 2 * inv * t * cy + t * t * y2;

          ctx.beginPath();
          ctx.fillStyle = isStaged
            ? 'rgba(245, 158, 11, 0.26)'
            : isDark
            ? 'rgba(225, 212, 194, 0.32)'
            : 'rgba(110, 71, 59, 0.24)';
          ctx.arc(px, py, 7.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.beginPath();
          ctx.fillStyle = isStaged ? '#F59E0B' : isDark ? '#F4E6D2' : '#6E473B';
          ctx.arc(px, py, 3.6, 0, Math.PI * 2);
          ctx.fill();
        }

        const shouldDrawLabel = isHighlighted || isStaged || isFocusAdj || showAllEdges;
        if (shouldDrawLabel && (!dimmed || isHighlighted || isStaged)) {
          const midX = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
          const midY = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
          const edgeDisplay = edge.type === 'DEPENDS_ON' ? 'uses' : edge.type.toLowerCase().replace(/_/g, ' ');
          ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
          const textW = ctx.measureText(edgeDisplay).width;
          ctx.fillStyle = isDark ? 'rgba(22, 14, 7, 0.92)' : 'rgba(251, 246, 238, 0.96)';
          ctx.beginPath();
          ctx.roundRect(midX - textW / 2 - 5, midY - 7.5, textW + 10, 15, 4);
          ctx.fill();
          ctx.fillStyle = isStaged
            ? '#D97706'
            : isHighlighted
            ? isDark
              ? '#F4E6D2'
              : '#6E473B'
            : isDark
            ? '#E1D4C2'
            : '#4A3628';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(edgeDisplay, midX, midY);
        }

        ctx.restore();
      }

      for (const node of visibleNodes) {
        const palette = getLabelColor(node.primaryLabel);
        const isSelected = node.internalId === selId;
        const isHovered = node.internalId === hoveredIdRef.current;
        const isHighlighted = hiNodes.has(node.internalId);
        const isStaged = addedNodes.has(node.internalId);
        const dimmed = hasHighlight && !isHighlighted && !isStaged && !isSelected;

        const radius = isSelected ? 24.5 : isHighlighted || isStaged ? 22.5 : isHovered ? 21 : 19.5;

        ctx.save();
        if (dimmed) {
          ctx.globalAlpha = 0.24;
        }

        // Subtle focus / highlight outer halo
        if (isStaged) {
          ctx.beginPath();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = '#D97706';
          ctx.lineWidth = 2.2;
          ctx.arc(node.x, node.y, radius + 7, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (isSelected || isHighlighted || isHovered) {
          ctx.beginPath();
          ctx.strokeStyle = isSelected
            ? isDark
              ? '#F4E6D2'
              : '#291C0E'
            : isHighlighted
            ? isDark
              ? 'rgba(225, 212, 194, 0.52)'
              : 'rgba(110, 71, 59, 0.34)'
            : isDark
            ? 'rgba(244, 230, 210, 0.24)'
            : 'rgba(41, 28, 14, 0.16)';
          ctx.lineWidth = isSelected ? 2.4 : 4.5;
          ctx.arc(node.x, node.y, radius + (isSelected ? 4.5 : 3.5), 0, Math.PI * 2);
          ctx.stroke();
        }

        // Tactile elevated disc
        ctx.save();
        ctx.shadowColor = isDark
          ? 'rgba(14, 8, 4, 0.68)'
          : isSelected || isHighlighted
          ? 'rgba(41, 28, 14, 0.2)'
          : 'rgba(41, 28, 14, 0.09)';
        ctx.shadowBlur = isSelected || isHighlighted ? 14 : 8;
        ctx.shadowOffsetY = 3;

        ctx.beginPath();
        ctx.fillStyle = isDark ? palette.darkFill : palette.fill;
        ctx.strokeStyle = isStaged
          ? '#D97706'
          : isDark
          ? palette.darkStroke
          : palette.stroke;
        ctx.lineWidth = isHovered || isSelected || isHighlighted ? 2.5 : 1.85;
        ctx.arc(node.x, node.y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // Crisp inner specular rim for studio depth
        ctx.beginPath();
        ctx.strokeStyle = isDark ? 'rgba(244,230,210,0.16)' : 'rgba(255,252,247,0.75)';
        ctx.lineWidth = 1;
        ctx.arc(node.x, node.y, radius - 2, 0, Math.PI * 2);
        ctx.stroke();

        const glyph = getFriendlyGlyph(node.primaryLabel);
        ctx.fillStyle = isDark ? '#F4E6D2' : palette.text;
        ctx.font = '700 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(glyph, node.x, node.y);

        ctx.font = `${isSelected || isHighlighted ? '600' : '500'} 11.5px "Plus Jakarta Sans", sans-serif`;
        const displayName =
          node.name.length > 24 ? `${node.name.slice(0, 22)}…` : node.name;
        const nameW = ctx.measureText(displayName).width;
        const labelY = node.y + radius + 15;

        ctx.fillStyle = isDark ? 'rgba(22, 14, 7, 0.92)' : 'rgba(251, 246, 238, 0.96)';
        ctx.beginPath();
        ctx.roundRect(node.x - nameW / 2 - 5, labelY - 7.5, nameW + 10, 15.5, 4);
        ctx.fill();
        ctx.fillStyle = isDark ? '#F4E6D2' : '#291C0E';
        ctx.fillText(displayName, node.x, labelY);

        if (isStaged) {
          ctx.font = '600 9px "Plus Jakarta Sans", sans-serif';
          ctx.fillStyle = '#D97706';
          ctx.fillText('SAFE TEST', node.x, node.y - radius - 11);
        }

        ctx.restore();
      }

      ctx.restore();
    };

    drawFnRef.current = () => drawFrame(performance.now());

    // Auto-sleeping ~16fps ticker: burns 0% CPU once graph settles & no pulse is active
    const intervalId = window.setInterval(() => {
      const {
        physicsEnabled: runPhysics,
        highlightedEdgeIds: hiEdgesArr,
        transactionDiff: diff,
        hiddenLabels: hidden,
      } = propsRef.current;

      const isDragging = dragStateRef.current.type !== 'none';
      const hasAnimatedEdges = hiEdgesArr.length > 0 || diff.addedEdgeIds.length > 0;
      const shouldStepPhysics =
        runPhysics && (settleStepsRemainingRef.current > 0 || dragStateRef.current.type === 'node');

      if (!shouldStepPhysics && !isDragging && !hasAnimatedEdges) {
        return;
      }

      if (shouldStepPhysics) {
        const visibleNodes = simNodesRef.current.filter((n) => !hidden.has(n.primaryLabel));
        const visibleIds = new Set(visibleNodes.map((n) => n.internalId));
        const visibleEdges = edgesRef.current.filter(
          (e) => visibleIds.has(e.sourceId) && visibleIds.has(e.targetId)
        );
        const kinetic = stepForceLayout(visibleNodes, visibleEdges);
        if (kinetic < 0.08) {
          settleStepsRemainingRef.current = 0;
        } else if (settleStepsRemainingRef.current > 0) {
          settleStepsRemainingRef.current -= 1;
        }
      }

      drawFrame(performance.now());
    }, 64);

    const handlePointerDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      const world = screenToWorld(e.clientX, e.clientY);
      const hit = findNodeAt(world.x, world.y);
      if (hit) {
        hit.pinned = true;
        settleStepsRemainingRef.current = 25;
        dragStateRef.current = {
          type: 'node',
          nodeId: hit.internalId,
          startX: e.clientX,
          startY: e.clientY,
          camStartX: cameraRef.current.x,
          camStartY: cameraRef.current.y,
          moved: false,
        };
      } else {
        dragStateRef.current = {
          type: 'pan',
          nodeId: null,
          startX: e.clientX,
          startY: e.clientY,
          camStartX: cameraRef.current.x,
          camStartY: cameraRef.current.y,
          moved: false,
        };
      }
      drawFrame();
    };

    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (drag.type === 'node' && drag.nodeId !== null) {
        const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
        if (dist > 4) drag.moved = true;
        const world = screenToWorld(e.clientX, e.clientY);
        const node = simNodesRef.current.find((n) => n.internalId === drag.nodeId);
        if (node) {
          node.x = world.x;
          node.y = world.y;
          node.vx = 0;
          node.vy = 0;
        }
        drawFrame();
        return;
      }

      if (drag.type === 'pan') {
        const dx = e.clientX - drag.startX;
        const dy = e.clientY - drag.startY;
        if (Math.hypot(dx, dy) > 4) drag.moved = true;
        cameraRef.current.x = drag.camStartX + dx / cameraRef.current.scale;
        cameraRef.current.y = drag.camStartY + dy / cameraRef.current.scale;
        drawFrame();
        return;
      }

      const world = screenToWorld(e.clientX, e.clientY);
      const hit = findNodeAt(world.x, world.y);
      const nextId = hit ? hit.internalId : null;
      if (nextId !== hoveredIdRef.current) {
        hoveredIdRef.current = nextId;
        canvas.style.cursor = hit ? 'pointer' : 'grab';
        setHoveredNodeName(
          hit ? `${hit.name} · ${getFriendlyCategoryName(hit.primaryLabel)}` : null
        );
        drawFrame();
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (drag.type === 'node' && drag.nodeId !== null) {
        if (!drag.moved) {
          propsRef.current.onSelectNode(drag.nodeId);
        } else {
          propsRef.current.onPositionsUpdated?.(simNodesRef.current);
        }
      } else if (drag.type === 'pan' && !drag.moved) {
        propsRef.current.onSelectNode(null);
      }
      dragStateRef.current.type = 'none';
      dragStateRef.current.nodeId = null;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      drawFrame();
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      cameraRef.current.scale = Math.max(
        0.35,
        Math.min(2.4, cameraRef.current.scale * factor)
      );
      drawFrame();
    };

    let lastObservedWidth = container.clientWidth;
    const resizeObserver = new ResizeObserver(() => {
      const nextWidth = container.clientWidth;
      if (Math.abs(nextWidth - lastObservedWidth) > 80) {
        lastObservedWidth = nextWidth;
        fitView();
      } else {
        drawFrame();
      }
    });
    resizeObserver.observe(container);

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('wheel', handleWheel, { passive: false });

    drawFrame();

    return () => {
      window.clearInterval(intervalId);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, []);

  const zoomBy = (factor: number) => {
    cameraRef.current.scale = Math.max(
      0.35,
      Math.min(2.4, cameraRef.current.scale * factor)
    );
    drawFnRef.current?.();
  };

  return (
    <div
      ref={containerRef}
      data-testid="graph-canvas-container"
      data-node-count={nodes.length}
      data-edge-count={edges.length}
      data-highlighted-count={highlightedNodeIds.length}
      data-in-transaction={inTransaction ? 'true' : 'false'}
      style={{
        backgroundImage: darkMode
          ? 'radial-gradient(rgba(167, 141, 120, 0.24) 1px, transparent 1px)'
          : 'radial-gradient(rgba(110, 71, 59, 0.22) 1px, transparent 1px)',
        backgroundSize: '22px 22px',
      }}
      className="studio-surface relative w-full h-full min-h-[460px] rounded-xl border border-[#CBBBA8] dark:border-[#4A3224] overflow-hidden bg-[#FBF6EE] dark:bg-[#1A1008]"
    >
      <canvas
        ref={canvasRef}
        data-testid="graph-canvas"
        aria-label={`Interactive Relate property graph with ${nodes.length} nodes and ${edges.length} relationships`}
        className="block w-full h-full touch-none"
      />

      {nodes.length === 0 && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={async (e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            const file = e.dataTransfer.files?.[0];
            if (file && onImportProjectFile) {
              setEmptyUploadError(null);
              const text = await file.text();
              const res = onImportProjectFile(text, file.name);
              if (res.error) setEmptyUploadError(res.error);
            }
          }}
          className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none"
        >
          <div
            className={`pointer-events-auto max-w-lg w-full rounded-2xl border border-dashed p-6 sm:p-7 text-center shadow-lg space-y-4 transition-colors ${
              isDraggingFile
                ? 'border-[#6E473B] bg-[#F4E6D2] dark:bg-[#332116]'
                : 'border-[#A78D78] dark:border-[#5C3E2E] bg-[#FBF6EE]/96 dark:bg-[#24170E]/96'
            }`}
          >
            <input
              ref={emptyFileInputRef}
              type="file"
              accept=".json,.txt,.lock,.yaml,.yml"
              aria-label="Choose a project file to scan"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file && onImportProjectFile) {
                  setEmptyUploadError(null);
                  const text = await file.text();
                  const res = onImportProjectFile(text, file.name);
                  if (res.error) setEmptyUploadError(res.error);
                }
                e.target.value = '';
              }}
              className="hidden"
            />
            <div className="mx-auto w-11 h-11 rounded-xl meridian-gradient-primary text-[#F4E6D2] flex items-center justify-center shadow-sm">
              <FileSearch className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-bold text-[#291C0E] dark:text-[#F4E6D2]">
                Drop a project file to see its hidden libraries
              </h2>
              <p className="text-xs sm:text-sm text-[#6E5A4C] dark:text-[#BEB5A9] leading-relaxed">
                Choose an npm, Yarn, or pnpm lockfile, package list, Python requirements file, or
                Rust lockfile from your computer. Everything runs privately inside your browser.
              </p>
            </div>
            {emptyUploadError && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg px-3 py-2">
                {emptyUploadError}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {onImportProjectFile && (
                <button
                  type="button"
                  onClick={() => emptyFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 transition-opacity shadow-sm"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  Choose Project File
                </button>
              )}
              {onLoadRealisticSample && (
                <button
                  type="button"
                  onClick={onLoadRealisticSample}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors"
                >
                  <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
                  Try Sample Storefront
                </button>
              )}
              {onAddFirstNode && (
                <button
                  type="button"
                  onClick={onAddFirstNode}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#F4E6D2]/60 dark:bg-[#2A1B11] hover:bg-[#E1D4C2] dark:hover:bg-[#3D281D] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add Manually
                </button>
              )}
              {onPlayGuide && (
                <button
                  type="button"
                  onClick={onPlayGuide}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-[#6E473B] dark:text-[#E1D4C2] hover:underline"
                >
                  {hasCompletedGuide ? 'Play Guide Again' : 'Watch Guide'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {(highlightNote || highlightedNodeIds.length > 0) && (
        <div className="absolute top-3.5 left-3.5 max-w-md flex items-center gap-3 px-3.5 py-2 rounded-lg bg-[#291C0E]/95 text-[#F4E6D2] backdrop-blur-md border border-[#A78D78]/45 text-xs shadow-md">
          <span className="font-medium leading-snug">
            {highlightNote ||
              `Highlighting ${highlightedNodeIds.length} connected items and ${highlightedEdgeIds.length} links`}
          </span>
          {onClearHighlight && (
            <button
              type="button"
              onClick={onClearHighlight}
              className="text-[#E1D4C2] hover:text-white hover:underline font-semibold whitespace-nowrap shrink-0"
            >
              Clear
            </button>
          )}
        </div>
      )}

      <div className="absolute bottom-3.5 left-3.5 px-3 py-1.5 rounded-lg bg-[#FBF6EE]/95 dark:bg-[#24170E]/95 backdrop-blur-md border border-[#CBBBA8] dark:border-[#4A3224] text-xs text-[#4A3628] dark:text-[#E1D4C2] pointer-events-none">
        {hoveredNodeName ? (
          <span className="font-semibold text-[#291C0E] dark:text-[#F4E6D2]">{hoveredNodeName}</span>
        ) : (
          <span>Drag circles to arrange · Scroll to zoom · Click any library to inspect</span>
        )}
      </div>

      <div className="absolute bottom-3.5 right-3.5 flex items-center gap-0.5 p-1 rounded-lg bg-[#FBF6EE]/95 dark:bg-[#24170E]/95 backdrop-blur-md border border-[#CBBBA8] dark:border-[#4A3224] shadow-sm">
        <button
          type="button"
          onClick={() => zoomBy(1.18)}
          aria-label="Zoom in graph"
          title="Zoom in"
          className="p-2 rounded-md text-[#4A3628] dark:text-[#E1D4C2] hover:bg-[#E1D4C2]/70 dark:hover:bg-[#3B251B] transition-colors"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => zoomBy(0.84)}
          aria-label="Zoom out graph"
          title="Zoom out"
          className="p-2 rounded-md text-[#4A3628] dark:text-[#E1D4C2] hover:bg-[#E1D4C2]/70 dark:hover:bg-[#3B251B] transition-colors"
        >
          <Minus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={fitView}
          aria-label="Fit graph to view"
          title="Fit to view"
          className="p-2 rounded-md text-[#4A3628] dark:text-[#E1D4C2] hover:bg-[#E1D4C2]/70 dark:hover:bg-[#3B251B] transition-colors"
        >
          <Maximize2 className="w-4 h-4" aria-hidden="true" />
        </button>
        <span aria-hidden="true" className="w-px h-4 bg-[#D8C9B8] dark:bg-[#4A3224] mx-0.5" />
        <button
          type="button"
          onClick={() => setShowAllEdgeLabels((v) => !v)}
          aria-label={showAllEdgeLabels ? 'Show contextual relationship labels only' : 'Show all relationship labels'}
          aria-pressed={showAllEdgeLabels}
          title={showAllEdgeLabels ? 'Contextual edge labels' : 'Show all edge labels'}
          className={`p-2 rounded-md transition-colors ${
            showAllEdgeLabels
              ? 'bg-[#E1D4C2] dark:bg-[#4A2E22] text-[#6E473B] dark:text-[#F4E6D2]'
              : 'text-[#4A3628] dark:text-[#E1D4C2] hover:bg-[#E1D4C2]/70 dark:hover:bg-[#3B251B]'
          }`}
        >
          <Tag className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => {
            setPhysicsEnabled((v) => {
              const next = !v;
              if (next) settleStepsRemainingRef.current = 40;
              return next;
            });
          }}
          aria-label={physicsEnabled ? 'Pause force layout' : 'Resume force layout'}
          aria-pressed={physicsEnabled}
          title={physicsEnabled ? 'Pause layout physics' : 'Resume layout physics'}
          className="p-2 rounded-md text-[#4A3628] dark:text-[#E1D4C2] hover:bg-[#E1D4C2]/70 dark:hover:bg-[#3B251B] transition-colors"
        >
          {physicsEnabled ? (
            <Pause className="w-4 h-4" aria-hidden="true" />
          ) : (
            <Play className="w-4 h-4" aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            for (const n of simNodesRef.current) n.pinned = false;
            settleStepsRemainingRef.current = 50;
            fitView();
          }}
          aria-label="Unpin and recenter nodes"
          title="Unpin all nodes"
          className="p-2 rounded-md text-[#4A3628] dark:text-[#E1D4C2] hover:bg-[#E1D4C2]/70 dark:hover:bg-[#3B251B] transition-colors"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
