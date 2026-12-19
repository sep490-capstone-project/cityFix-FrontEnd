import { useMemo, useState, useId } from 'react';
import { checkStepReadiness } from '../services';

export interface WorkflowDagStep {
  id?: string;
  stepId?: string;
  ticketStepId?: string;
  templateStepId?: string;
  stepName?: string;
  name?: string;
  status?: string;
  orderIndex?: number;
  assigneeId?: string;
  assigneeName?: string;
  dependsOnStepIds?: string[];
  [key: string]: any;
}

interface WorkflowDagGraphProps {
  steps: WorkflowDagStep[];
  currentUserId?: string;
  showAssignee?: boolean;
  getStepTitle?: (step: WorkflowDagStep, index: number) => string;
  onStepClick?: (step: WorkflowDagStep, index: number) => void;
}

interface DagNode {
  index: number;
  step: WorkflowDagStep;
  stepNumber: number;
  title: string;
  assigneeName: string;
  isMyStep: boolean;
  isDone: boolean;
  isInProgress: boolean;
  canDoNow: boolean;
  hasDependencies: boolean;
  parentIndices: number[];
  parentNumbers: number[];
  col: number;
  row: number;
  x: number;
  y: number;
}

interface DagEdge {
  id: string;
  fromIdx: number;
  toIdx: number;
  status: 'done' | 'active' | 'waiting';
  path: string;
}

function defaultStepTitle(step: WorkflowDagStep, index: number): string {
  return (
    step.stepName ||
    step.name ||
    step.title ||
    step.step?.stepName ||
    step.step?.name ||
    `Bước ${index + 1}`
  ).trim();
}

export default function WorkflowDagGraph({
  steps,
  currentUserId,
  showAssignee = false,
  getStepTitle = defaultStepTitle,
  onStepClick,
}: WorkflowDagGraphProps) {
  const uid = useId().replace(/:/g, '');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const layout = useMemo(() => {
    if (!Array.isArray(steps) || steps.length === 0) {
      return { nodes: [] as DagNode[], edges: [] as DagEdge[], width: 0, height: 0, nodeW: 200, nodeH: 56 };
    }

    // 1. Map mọi dạng ID bước về index trong mảng steps
    const idToIdx = new Map<string, number>();
    steps.forEach((st, idx) => {
      const candidates = [
        st.id,
        st.stepId,
        st.ticketStepId,
        st.templateStepId,
        st.step?.id,
        st.step?.stepId,
      ];
      candidates.forEach((cid) => {
        const clean = typeof cid === 'string' ? cid.trim() : '';
        if (clean && !idToIdx.has(clean)) {
          idToIdx.set(clean, idx);
        }
      });
    });

    // 2. Giải danh sách parent index thực tế theo dependsOnStepIds
    const parentMap: number[][] = steps.map((st, idx) => {
      const rawDeps = Array.isArray(st.dependsOnStepIds) ? st.dependsOnStepIds : [];
      const seen = new Set<number>();
      const resolved: number[] = [];
      rawDeps.forEach((depId) => {
        const clean = typeof depId === 'string' ? depId.trim() : '';
        if (!clean) return;
        const pIdx = idToIdx.get(clean);
        if (pIdx !== undefined && pIdx !== idx && !seen.has(pIdx)) {
          seen.add(pIdx);
          resolved.push(pIdx);
        }
      });
      return resolved.sort((a, b) => a - b);
    });

    // 3. Tính cột (layer topo dài nhất) kèm chống vòng lặp
    const depthMemo = new Map<number, number>();
    const getDepth = (idx: number, stack: Set<number>): number => {
      if (depthMemo.has(idx)) return depthMemo.get(idx)!;
      if (stack.has(idx)) return 0;
      const parents = parentMap[idx];
      if (!parents || parents.length === 0) {
        depthMemo.set(idx, 0);
        return 0;
      }
      stack.add(idx);
      let maxParent = 0;
      for (const p of parents) {
        const d = getDepth(p, stack) + 1;
        if (d > maxParent) maxParent = d;
      }
      stack.delete(idx);
      depthMemo.set(idx, maxParent);
      return maxParent;
    };

    const depths = steps.map((_, idx) => getDepth(idx, new Set()));
    const maxCol = Math.max(0, ...depths);

    // 4. Gom các bước theo từng cột (giữ nguyên thứ tự hiển thị tự nhiên trong mỗi cột)
    const columns: number[][] = Array.from({ length: maxCol + 1 }, () => []);
    depths.forEach((col, idx) => {
      columns[col].push(idx);
    });

    // Kiểm tra có cạnh nhảy vượt cột (colDiff > 1) không để chừa thêm không gian uốn cong phía trên
    let hasSkipEdge = false;
    parentMap.forEach((parents, toIdx) => {
      parents.forEach((fromIdx) => {
        if (depths[toIdx] - depths[fromIdx] > 1) {
          hasSkipEdge = true;
        }
      });
    });

    const NODE_W = showAssignee ? 212 : 196;
    const NODE_H = showAssignee ? 66 : 54;
    const COL_GAP = 56;
    const ROW_GAP = 14;
    const PAD_X = 10;
    const PAD_TOP = hasSkipEdge ? 26 : 10;
    const PAD_BOTTOM = 10;

    const maxRowsInAnyCol = Math.max(1, ...columns.map((c) => c.length));
    const maxColHeight = maxRowsInAnyCol * NODE_H + (maxRowsInAnyCol - 1) * ROW_GAP;

    const nodePositions = new Map<number, { col: number; row: number; x: number; y: number }>();
    columns.forEach((colItems, colIdx) => {
      const colHeight = colItems.length * NODE_H + Math.max(0, colItems.length - 1) * ROW_GAP;
      const startY = PAD_TOP + (maxColHeight - colHeight) / 2;
      const x = PAD_X + colIdx * (NODE_W + COL_GAP);
      colItems.forEach((stepIdx, rowIdx) => {
        const y = startY + rowIdx * (NODE_H + ROW_GAP);
        nodePositions.set(stepIdx, { col: colIdx, row: rowIdx, x, y });
      });
    });

    const hasZeroOrderIndex = steps.some((s) => s.orderIndex === 0);
    const resolveStepNumber = (st: WorkflowDagStep, idx: number): number => {
      if (typeof st.orderIndex === 'number' && Number.isFinite(st.orderIndex)) {
        return hasZeroOrderIndex ? st.orderIndex + 1 : Math.max(1, st.orderIndex);
      }
      return idx + 1;
    };

    const nodes: DagNode[] = steps.map((st, idx) => {
      const pos = nodePositions.get(idx)!;
      const readiness = checkStepReadiness(st, steps);
      const stUpper = String(st.status || 'PENDING').trim().toUpperCase();
      const isDone = stUpper === 'COMPLETED' || stUpper === 'RESOLVED';
      const isInProgress = stUpper === 'IN_PROGRESS';
      const stepNumber = resolveStepNumber(st, idx);
      const isMyStep = Boolean(
        currentUserId &&
          st.assigneeId &&
          String(st.assigneeId).trim() === String(currentUserId).trim()
      );
      const parents = parentMap[idx];
      const parentNumbers = parents.map((pIdx) => {
        const pSt = steps[pIdx];
        return resolveStepNumber(pSt, pIdx);
      });

      return {
        index: idx,
        step: st,
        stepNumber,
        title: getStepTitle(st, idx),
        assigneeName: readiness.assigneeName,
        isMyStep,
        isDone,
        isInProgress,
        canDoNow: readiness.canDoNow,
        hasDependencies: parents.length > 0,
        parentIndices: parents,
        parentNumbers,
        col: pos.col,
        row: pos.row,
        x: pos.x,
        y: pos.y,
      };
    });

    // 5. Tạo danh sách mũi tên SVG nối chính xác từ parent -> child
    const edges: DagEdge[] = [];
    let skipCounter = 0;

    nodes.forEach((child) => {
      child.parentIndices.forEach((pIdx) => {
        const parent = nodes[pIdx];
        if (!parent) return;

        const x1 = parent.x + NODE_W;
        const y1 = parent.y + NODE_H / 2;
        const x2 = child.x - 5; // chừa 5px cho đầu mũi tên chạm sát viền thẻ
        const y2 = child.y + NODE_H / 2;

        const colDiff = child.col - parent.col;
        let path: string;

        if (colDiff === 1) {
          const cx = (x1 + x2) / 2;
          path = `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
        } else {
          // Nhảy vượt cột: uốn vòng nhẹ phía trên để không đè lên các thẻ ở cột giữa
          const laneY = Math.max(6, PAD_TOP - 10 - (skipCounter % 3) * 6);
          skipCounter += 1;
          path = `M ${x1} ${y1} C ${x1 + 26} ${y1}, ${x1 + 22} ${laneY}, ${(x1 + x2) / 2} ${laneY} C ${x2 - 22} ${laneY}, ${x2 - 26} ${y2}, ${x2} ${y2}`;
        }

        const status: DagEdge['status'] = parent.isDone
          ? 'done'
          : parent.isInProgress
          ? 'active'
          : 'waiting';

        edges.push({
          id: `${parent.index}->${child.index}`,
          fromIdx: parent.index,
          toIdx: child.index,
          status,
          path,
        });
      });
    });

    const width = PAD_X * 2 + (maxCol + 1) * NODE_W + maxCol * COL_GAP;
    const height = PAD_TOP + maxColHeight + PAD_BOTTOM;

    return { nodes, edges, width, height, nodeW: NODE_W, nodeH: NODE_H };
  }, [steps, currentUserId, showAssignee, getStepTitle]);

  const relatedEdgeIds = useMemo(() => {
    if (hoveredIdx === null) return null;
    const set = new Set<string>();
    layout.edges.forEach((e) => {
      if (e.fromIdx === hoveredIdx || e.toIdx === hoveredIdx) {
        set.add(e.id);
      }
    });
    return set;
  }, [hoveredIdx, layout.edges]);

  const relatedNodeIndices = useMemo(() => {
    if (hoveredIdx === null) return null;
    const set = new Set<number>([hoveredIdx]);
    layout.edges.forEach((e) => {
      if (e.fromIdx === hoveredIdx) set.add(e.toIdx);
      if (e.toIdx === hoveredIdx) set.add(e.fromIdx);
    });
    return set;
  }, [hoveredIdx, layout.edges]);

  if (layout.nodes.length === 0) return null;

  return (
    <div className="overflow-x-auto scrollbar-thin pb-1">
      <div
        className="relative select-none"
        style={{
          width: `${layout.width}px`,
          height: `${layout.height}px`,
          minWidth: `${layout.width}px`,
        }}
      >
        {/* Lớp SVG vẽ mũi tên phụ thuộc chính xác */}
        <svg
          width={layout.width}
          height={layout.height}
          className="absolute inset-0 pointer-events-none overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <marker
              id={`${uid}-arrow-done`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#10b981" />
            </marker>
            <marker
              id={`${uid}-arrow-active`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#f97316" />
            </marker>
            <marker
              id={`${uid}-arrow-waiting`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#94a3b8" />
            </marker>
          </defs>

          {layout.edges.map((edge) => {
            const isRelated = relatedEdgeIds ? relatedEdgeIds.has(edge.id) : true;
            const stroke =
              edge.status === 'done'
                ? '#10b981'
                : edge.status === 'active'
                ? '#f97316'
                : '#94a3b8';
            const markerId =
              edge.status === 'done'
                ? `${uid}-arrow-done`
                : edge.status === 'active'
                ? `${uid}-arrow-active`
                : `${uid}-arrow-waiting`;

            return (
              <path
                key={edge.id}
                d={edge.path}
                fill="none"
                stroke={stroke}
                strokeWidth={hoveredIdx !== null && isRelated ? 2.4 : 1.75}
                strokeDasharray={edge.status === 'waiting' ? '4 3' : undefined}
                strokeLinecap="round"
                markerEnd={`url(#${markerId})`}
                opacity={isRelated ? 0.95 : 0.22}
                className="transition-opacity duration-150"
              />
            );
          })}
        </svg>

        {/* Lớp các thẻ bước (Nodes) */}
        {layout.nodes.map((node) => {
          const isRelated = relatedNodeIndices ? relatedNodeIndices.has(node.index) : true;
          const isHovered = hoveredIdx === node.index;
          const statusLabel = node.isDone
            ? 'Xong'
            : node.isInProgress
            ? 'Đang làm'
            : node.canDoNow
            ? 'Làm ngay'
            : 'Chờ bước trước';

          const cardTone = node.isDone
            ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950'
            : node.isInProgress || node.canDoNow
            ? 'bg-orange-50/90 border-orange-300 text-orange-950 ring-1 ring-orange-200/80'
            : 'bg-white border-slate-200 text-slate-600';

          const badgeTone = node.isDone
            ? 'bg-emerald-600 text-white'
            : node.isInProgress || node.canDoNow
            ? 'bg-orange-600 text-white'
            : 'bg-slate-400 text-white';

          const pillTone = node.isDone
            ? 'bg-white text-emerald-700 border border-emerald-200'
            : node.isInProgress || node.canDoNow
            ? 'bg-white text-orange-700 border border-orange-200'
            : 'bg-slate-50 text-slate-500 border border-slate-200';

          const tooltipParts = [
            `Bước ${node.stepNumber}: ${node.title}`,
            `Trạng thái: ${statusLabel}`,
            node.assigneeName ? `Phụ trách: ${node.assigneeName}` : '',
            node.parentNumbers.length > 0
              ? `Phụ thuộc: ${node.parentNumbers.map((n) => `Bước ${n}`).join(', ')}`
              : 'Bước độc lập (không phụ thuộc bước trước)',
          ].filter(Boolean);

          return (
            <div
              key={node.step.id || node.step.stepId || node.index}
              onMouseEnter={() => setHoveredIdx(node.index)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => onStepClick?.(node.step, node.index)}
              title={tooltipParts.join('\n')}
              style={{
                left: `${node.x}px`,
                top: `${node.y}px`,
                width: `${layout.nodeW}px`,
                height: `${layout.nodeH}px`,
              }}
              className={`absolute rounded-xl border px-2.5 py-2 flex flex-col justify-center gap-1 shadow-2xs transition-all duration-150 ${cardTone} ${
                onStepClick ? 'cursor-pointer' : 'cursor-default'
              } ${isHovered ? 'shadow-md scale-[1.02] z-10' : ''} ${
                !isRelated ? 'opacity-40' : 'opacity-100'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <span
                    className={`w-4 h-4 rounded-full text-[9.5px] font-bold flex items-center justify-center flex-shrink-0 ${badgeTone}`}
                  >
                    {node.isDone ? '✓' : node.stepNumber}
                  </span>
                  <span className="text-[11px] font-bold truncate leading-tight">
                    {node.title}
                  </span>
                </div>
                {node.isMyStep && (
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 flex-shrink-0">
                    Bạn
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <span className={`text-[9.5px] font-semibold px-1.5 py-0.2 rounded-md flex-shrink-0 ${pillTone}`}>
                  {statusLabel}
                </span>
                {showAssignee ? (
                  <span className="text-[10px] text-slate-500 truncate">
                    {node.assigneeName || 'Chưa phân công'}
                  </span>
                ) : node.parentNumbers.length > 0 ? (
                  <span className="text-[9.5px] text-slate-400 font-medium truncate">
                    Sau {node.parentNumbers.map((n) => `B${n}`).join(', ')}
                  </span>
                ) : (
                  <span className="text-[9.5px] text-slate-400 font-medium truncate">
                    Khởi đầu
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
