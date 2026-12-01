import React, { useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Square,
  Circle,
  ArrowUpRight,
  Pencil,
  Type,
  Move,
  Undo2,
  RotateCcw,
  Upload,
  Check,
  Loader2,
  X,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type DrawTool = 'move' | 'rect' | 'circle' | 'arrow' | 'freehand' | 'text';

interface ShapeAnnotation {
  tool: DrawTool;
  color: string;
  lineWidth: number;
  dashed?: boolean;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  points?: { x: number; y: number }[];
  text?: string;
}

interface PhotoAnnotationDialogProps {
  open: boolean;
  files: File[];
  onClose: () => void;
  onUploadFiles: (finalFiles: File[]) => Promise<void> | void;
  uploading?: boolean;
}

const COLOR_OPTIONS = [
  { label: 'Kırmızı', value: '#ef4444' },
  { label: 'Sarı', value: '#eab308' },
  { label: 'Mavi', value: '#3b82f6' },
  { label: 'Yeşil', value: '#22c55e' },
];

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  lineWidth: number,
  dashed?: boolean,
  scale = 1
) {
  const headLen = Math.max(12, lineWidth * 4);
  const angle = Math.atan2(y2 - y1, x2 - x1);

  ctx.save();
  if (dashed) {
    ctx.setLineDash([10 * scale, 7 * scale]);
  }
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLen * Math.cos(angle - Math.PI / 6),
    y2 - headLen * Math.sin(angle - Math.PI / 6)
  );
  ctx.lineTo(
    x2 - headLen * Math.cos(angle + Math.PI / 6),
    y2 - headLen * Math.sin(angle + Math.PI / 6)
  );
  ctx.closePath();
  ctx.fill();
}

function renderAnnotationShape(
  ctx: CanvasRenderingContext2D,
  shape: ShapeAnnotation,
  scaleX = 1,
  scaleY = 1
) {
  ctx.save();
  const scale = Math.max(scaleX, scaleY);
  ctx.strokeStyle = shape.color;
  ctx.fillStyle = shape.color;
  ctx.lineWidth = shape.lineWidth * scale;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (shape.dashed && shape.tool !== 'arrow' && shape.tool !== 'text') {
    ctx.setLineDash([10 * scale, 7 * scale]);
  }

  const sx = shape.startX * scaleX;
  const sy = shape.startY * scaleY;
  const ex = shape.endX * scaleX;
  const ey = shape.endY * scaleY;

  if (shape.tool === 'rect') {
    ctx.strokeRect(sx, sy, ex - sx, ey - sy);
  } else if (shape.tool === 'circle') {
    const cx = (sx + ex) / 2;
    const cy = (sy + ey) / 2;
    const rx = Math.abs(ex - sx) / 2;
    const ry = Math.abs(ey - sy) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(rx, 1), Math.max(ry, 1), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (shape.tool === 'arrow') {
    drawArrow(ctx, sx, sy, ex, ey, ctx.lineWidth, shape.dashed, scale);
  } else if (shape.tool === 'freehand' && shape.points && shape.points.length > 1) {
    ctx.beginPath();
    ctx.moveTo(shape.points[0].x * scaleX, shape.points[0].y * scaleY);
    for (let i = 1; i < shape.points.length; i++) {
      ctx.lineTo(shape.points[i].x * scaleX, shape.points[i].y * scaleY);
    }
    ctx.stroke();
  } else if (shape.tool === 'text' && shape.text) {
    const fontSize = Math.round((14 + shape.lineWidth * 2.5) * Math.max(scaleX, scaleY));
    ctx.font = `700 ${fontSize}px Segoe UI, Arial, sans-serif`;
    ctx.textBaseline = 'top';
    const paddingX = Math.round(6 * scaleX);
    const paddingY = Math.round(3 * scaleY);
    const metrics = ctx.measureText(shape.text);
    const boxW = metrics.width + paddingX * 2;
    const boxH = fontSize * 1.25 + paddingY * 2;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(sx - paddingX, sy - paddingY, boxW, boxH);
    ctx.fillStyle = shape.color === '#ef4444' ? '#fca5a5' : shape.color;
    ctx.fillText(shape.text, sx, sy);
  }

  ctx.restore();
}

function pointToSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hitTestShape(
  shape: ShapeAnnotation,
  x: number,
  y: number,
  ctx: CanvasRenderingContext2D | null
): boolean {
  const pad = 12;
  if (shape.tool === 'text' && shape.text) {
    const fontSize = Math.round(14 + shape.lineWidth * 2.5);
    let boxW = shape.text.length * fontSize * 0.6;
    if (ctx) {
      ctx.save();
      ctx.font = `700 ${fontSize}px Segoe UI, Arial, sans-serif`;
      boxW = ctx.measureText(shape.text).width + 12;
      ctx.restore();
    }
    const boxH = fontSize * 1.25 + 6;
    return (
      x >= shape.startX - 8 &&
      x <= shape.startX + boxW + 8 &&
      y >= shape.startY - 6 &&
      y <= shape.startY + boxH + 6
    );
  }
  if (shape.tool === 'rect') {
    const minX = Math.min(shape.startX, shape.endX) - pad;
    const maxX = Math.max(shape.startX, shape.endX) + pad;
    const minY = Math.min(shape.startY, shape.endY) - pad;
    const maxY = Math.max(shape.startY, shape.endY) + pad;
    return x >= minX && x <= maxX && y >= minY && y <= maxY;
  }
  if (shape.tool === 'circle') {
    const cx = (shape.startX + shape.endX) / 2;
    const cy = (shape.startY + shape.endY) / 2;
    const rx = Math.max(Math.abs(shape.endX - shape.startX) / 2 + pad, 14);
    const ry = Math.max(Math.abs(shape.endY - shape.startY) / 2 + pad, 14);
    return ((x - cx) * (x - cx)) / (rx * rx) + ((y - cy) * (y - cy)) / (ry * ry) <= 1;
  }
  if (shape.tool === 'arrow') {
    return pointToSegmentDist(x, y, shape.startX, shape.startY, shape.endX, shape.endY) <= pad;
  }
  if (shape.tool === 'freehand' && shape.points && shape.points.length > 0) {
    for (let i = 0; i < shape.points.length; i++) {
      const p1 = shape.points[i];
      if (i === 0) {
        if (Math.hypot(x - p1.x, y - p1.y) <= pad) return true;
      } else {
        const p0 = shape.points[i - 1];
        if (pointToSegmentDist(x, y, p0.x, p0.y, p1.x, p1.y) <= pad) return true;
      }
    }
  }
  return false;
}

function translateShape(shape: ShapeAnnotation, dx: number, dy: number): ShapeAnnotation {
  return {
    ...shape,
    startX: shape.startX + dx,
    startY: shape.startY + dy,
    endX: shape.endX + dx,
    endY: shape.endY + dy,
    points: shape.points ? shape.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) : undefined,
  };
}

export const PhotoAnnotationDialog: React.FC<PhotoAnnotationDialogProps> = ({
  open,
  files,
  onClose,
  onUploadFiles,
  uploading = false,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [tool, setTool] = useState<DrawTool>('rect');
  const [color, setColor] = useState('#ef4444');
  const [lineWidth, setLineWidth] = useState(4);
  const [isDashed, setIsDashed] = useState(false);
  const [annotationsByIdx, setAnnotationsByIdx] = useState<Record<number, ShapeAnnotation[]>>({});
  const [draftShape, setDraftShape] = useState<ShapeAnnotation | null>(null);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [pendingTextPoint, setPendingTextPoint] = useState<{ x: number; y: number } | null>(null);
  const [textInputVal, setTextInputVal] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImgRef = useRef<HTMLImageElement | null>(null);
  const isDrawingRef = useRef(false);
  const dragStateRef = useRef<{ index: number; lastX: number; lastY: number } | null>(null);

  useEffect(() => {
    if (!open || files.length === 0) {
      setPreviewUrls([]);
      setAnnotationsByIdx({});
      setDraftShape(null);
      setActiveIndex(0);
      return;
    }
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviewUrls(urls);
    setAnnotationsByIdx({});
    setDraftShape(null);
    setActiveIndex(0);
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [open, files]);

  const redrawCanvas = (img: HTMLImageElement, shapes: ShapeAnnotation[], currentDraft: ShapeAnnotation | null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    for (const s of shapes) {
      renderAnnotationShape(ctx, s, 1, 1);
    }
    if (currentDraft) {
      renderAnnotationShape(ctx, currentDraft, 1, 1);
    }
  };

  useEffect(() => {
    const url = previewUrls[activeIndex];
    if (!url || !open) return;

    const img = new Image();
    img.onload = () => {
      loadedImgRef.current = img;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const maxW = 780;
      const maxH = 440;
      const ratio = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
      canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
      redrawCanvas(img, annotationsByIdx[activeIndex] || [], null);
    };
    img.src = url;
  }, [previewUrls, activeIndex, open]);

  useEffect(() => {
    const img = loadedImgRef.current;
    if (!img) return;
    redrawCanvas(img, annotationsByIdx[activeIndex] || [], draftShape);
  }, [annotationsByIdx, draftShape, activeIndex]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (uploading || exporting) return;
    const pt = getCanvasPoint(e);
    if (tool === 'move') {
      const canvas = canvasRef.current;
      const ctx = canvas ? canvas.getContext('2d') : null;
      const list = annotationsByIdx[activeIndex] || [];
      for (let i = list.length - 1; i >= 0; i--) {
        if (hitTestShape(list[i], pt.x, pt.y, ctx)) {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragStateRef.current = { index: i, lastX: pt.x, lastY: pt.y };
          return;
        }
      }
      return;
    }
    if (tool === 'text') {
      setPendingTextPoint(pt);
      setTextInputVal('');
      return;
    }
    setPendingTextPoint(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    setDraftShape({
      tool,
      color,
      lineWidth,
      dashed: isDashed,
      startX: pt.x,
      startY: pt.y,
      endX: pt.x,
      endY: pt.y,
      points: tool === 'freehand' ? [pt] : undefined,
    });
  };

  const commitTextAnnotation = () => {
    if (!pendingTextPoint || !textInputVal.trim()) {
      setPendingTextPoint(null);
      setTextInputVal('');
      return;
    }
    const newTextShape: ShapeAnnotation = {
      tool: 'text',
      color,
      lineWidth,
      startX: pendingTextPoint.x,
      startY: pendingTextPoint.y,
      endX: pendingTextPoint.x,
      endY: pendingTextPoint.y,
      text: textInputVal.trim(),
    };
    setAnnotationsByIdx((prev) => ({
      ...prev,
      [activeIndex]: [...(prev[activeIndex] || []), newTextShape],
    }));
    setPendingTextPoint(null);
    setTextInputVal('');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current) {
      const pt = getCanvasPoint(e);
      const { index, lastX, lastY } = dragStateRef.current;
      const dx = pt.x - lastX;
      const dy = pt.y - lastY;
      dragStateRef.current.lastX = pt.x;
      dragStateRef.current.lastY = pt.y;
      setAnnotationsByIdx((prev) => {
        const list = prev[activeIndex] || [];
        if (!list[index]) return prev;
        const nextList = [...list];
        nextList[index] = translateShape(nextList[index], dx, dy);
        return { ...prev, [activeIndex]: nextList };
      });
      return;
    }
    if (!isDrawingRef.current || !draftShape) return;
    const pt = getCanvasPoint(e);
    setDraftShape((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        endX: pt.x,
        endY: pt.y,
        points: prev.tool === 'freehand' ? [...(prev.points || []), pt] : undefined,
      };
    });
  };

  const finishDrawing = () => {
    if (dragStateRef.current) {
      dragStateRef.current = null;
      return;
    }
    if (!isDrawingRef.current || !draftShape) return;
    isDrawingRef.current = false;
    const dx = Math.abs(draftShape.endX - draftShape.startX);
    const dy = Math.abs(draftShape.endY - draftShape.startY);
    const hasMovement =
      draftShape.tool === 'freehand'
        ? (draftShape.points?.length || 0) > 2
        : dx > 4 || dy > 4;

    if (hasMovement) {
      setAnnotationsByIdx((prev) => ({
        ...prev,
        [activeIndex]: [...(prev[activeIndex] || []), draftShape],
      }));
    }
    setDraftShape(null);
  };

  const handleUndo = () => {
    setAnnotationsByIdx((prev) => {
      const list = prev[activeIndex] || [];
      if (list.length === 0) return prev;
      return { ...prev, [activeIndex]: list.slice(0, -1) };
    });
  };

  const handleClear = () => {
    setAnnotationsByIdx((prev) => ({ ...prev, [activeIndex]: [] }));
  };

  const handleUploadDirect = async () => {
    await onUploadFiles(files);
  };

  const handleUploadAnnotated = async () => {
    setExporting(true);
    try {
      const resultFiles: File[] = [];
      for (let i = 0; i < files.length; i++) {
        const origFile = files[i];
        const shapes = annotationsByIdx[i] || [];
        if (shapes.length === 0) {
          resultFiles.push(origFile);
          continue;
        }

        const url = previewUrls[i];
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = reject;
          im.src = url;
        });

        // Calculate preview canvas size that was used for coordinates
        const maxW = 780;
        const maxH = 440;
        const ratio = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
        const previewW = Math.max(1, Math.round(img.naturalWidth * ratio));
        const previewH = Math.max(1, Math.round(img.naturalHeight * ratio));

        const offscreen = document.createElement('canvas');
        offscreen.width = img.naturalWidth;
        offscreen.height = img.naturalHeight;
        const octx = offscreen.getContext('2d');
        if (!octx) {
          resultFiles.push(origFile);
          continue;
        }
        octx.drawImage(img, 0, 0, offscreen.width, offscreen.height);

        const scaleX = offscreen.width / previewW;
        const scaleY = offscreen.height / previewH;
        for (const s of shapes) {
          renderAnnotationShape(octx, s, scaleX, scaleY);
        }

        const blob = await new Promise<Blob | null>((resolve) =>
          offscreen.toBlob((b) => resolve(b), 'image/png', 0.95)
        );
        if (blob) {
          const baseName = origFile.name.replace(/\.[^.]+$/, '');
          resultFiles.push(new File([blob], `${baseName}_isaretli.png`, { type: 'image/png' }));
        } else {
          resultFiles.push(origFile);
        }
      }
      await onUploadFiles(resultFiles);
    } finally {
      setExporting(false);
    }
  };

  const currentShapes = annotationsByIdx[activeIndex] || [];
  const totalAnnotatedCount = Object.values(annotationsByIdx).filter((arr) => arr.length > 0).length;
  const busy = uploading || exporting;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-[860px] max-h-[92vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-5 pt-4 pb-3 border-b border-border shrink-0">
          <DialogTitle className="text-base">Fotoğraf İşaretleme &amp; Yükleme</DialogTitle>
          <DialogDescription className="text-xs">
            İsterseniz fotoğraf üzerine kare, daire, ok veya serbest çizim ekleyip yükleyin; isterseniz hiç düzenlemeden <strong>Direkt Yükle</strong> butonuna basın.
          </DialogDescription>
        </DialogHeader>

        {/* Toolbar */}
        <div className="px-5 py-2.5 bg-muted/30 border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1 flex-wrap">
            <Button
              type="button"
              size="sm"
              variant={tool === 'move' ? 'default' : 'outline'}
              onClick={() => setTool('move')}
              className="h-7 px-2.5 text-xs gap-1"
              title="Eklediğiniz şekil veya metni sürükleyip taşıyın"
            >
              <Move className="w-3.5 h-3.5" /> Taşı
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tool === 'rect' ? 'default' : 'outline'}
              onClick={() => setTool('rect')}
              className="h-7 px-2.5 text-xs gap-1"
            >
              <Square className="w-3.5 h-3.5" /> Kare
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tool === 'circle' ? 'default' : 'outline'}
              onClick={() => setTool('circle')}
              className="h-7 px-2.5 text-xs gap-1"
            >
              <Circle className="w-3.5 h-3.5" /> Daire
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tool === 'arrow' ? 'default' : 'outline'}
              onClick={() => setTool('arrow')}
              className="h-7 px-2.5 text-xs gap-1"
            >
              <ArrowUpRight className="w-3.5 h-3.5" /> Ok
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tool === 'freehand' ? 'default' : 'outline'}
              onClick={() => setTool('freehand')}
              className="h-7 px-2.5 text-xs gap-1"
            >
              <Pencil className="w-3.5 h-3.5" /> Kalem
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tool === 'text' ? 'default' : 'outline'}
              onClick={() => setTool('text')}
              className="h-7 px-2.5 text-xs gap-1"
            >
              <Type className="w-3.5 h-3.5" /> Metin
            </Button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 border-r border-border pr-2">
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  title={c.label}
                  onClick={() => setColor(c.value)}
                  className={cn(
                    'w-5 h-5 rounded-full border-2 transition-transform',
                    color === c.value ? 'border-foreground scale-110' : 'border-transparent opacity-75 hover:opacity-100'
                  )}
                  style={{ backgroundColor: c.value }}
                />
              ))}
            </div>

            <select
              value={lineWidth}
              onChange={(e) => setLineWidth(Number(e.target.value))}
              className="h-7 rounded-md border border-input bg-background px-2 text-xs"
              title="Çizgi Kalınlığı"
            >
              <option value={2}>İnce</option>
              <option value={4}>Orta</option>
              <option value={7}>Kalın</option>
            </select>

            <Button
              type="button"
              size="sm"
              variant={isDashed ? 'default' : 'outline'}
              onClick={() => setIsDashed((prev) => !prev)}
              className="h-7 px-2.5 text-xs gap-1.5"
              title="Düz veya kesikli çizgi stili"
            >
              <span className={cn('inline-block w-4 border-t-2 border-current', isDashed ? 'border-dashed' : 'border-solid')} />
              {isDashed ? 'Kesikli' : 'Düz'}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleUndo}
              disabled={currentShapes.length === 0 || busy}
              className="h-7 px-2 text-xs gap-1"
            >
              <Undo2 className="w-3.5 h-3.5" /> Geri Al
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleClear}
              disabled={currentShapes.length === 0 || busy}
              className="h-7 px-2 text-xs gap-1 text-muted-foreground"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Temizle
            </Button>
          </div>
        </div>

        {/* Text Input Bar when Metin tool is active */}
        {tool === 'text' && (
          <div className="px-5 py-2 bg-primary/5 border-b border-border flex flex-wrap items-center gap-2 shrink-0">
            {pendingTextPoint ? (
              <>
                <span className="text-xs font-medium text-foreground">Resim Üzerine Metin:</span>
                <Input
                  autoFocus
                  value={textInputVal}
                  onChange={(e) => setTextInputVal(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitTextAnnotation();
                    } else if (e.key === 'Escape') {
                      setPendingTextPoint(null);
                    }
                  }}
                  placeholder="Notunuzu yazıp Enter'a basın..."
                  className="h-7 text-xs flex-1 min-w-[200px]"
                />
                <Button type="button" size="sm" onClick={commitTextAnnotation} className="h-7 text-xs px-3">
                  Ekle
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setPendingTextPoint(null)}
                  className="h-7 w-7 p-0"
                >
                  <X className="w-3.5 h-3.5" />
                </Button>
              </>
            ) : (
              <span className="text-xs text-muted-foreground">
                Metin eklemek için fotoğraf üzerinde istediğiniz noktaya tıklayın.
              </span>
            )}
          </div>
        )}

        {/* Canvas Stage */}
        <div className="flex-1 overflow-auto p-4 bg-muted/10 flex flex-col items-center justify-center gap-3 min-h-[280px]">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrawing}
            onPointerCancel={finishDrawing}
            className={cn(
              'max-w-full max-h-[440px] rounded-md border border-border shadow-sm bg-black/5 touch-none',
              tool === 'move' ? 'cursor-move' : tool === 'text' ? 'cursor-text' : 'cursor-crosshair'
            )}
          />

          {files.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1">
              {previewUrls.map((url, idx) => {
                const count = (annotationsByIdx[idx] || []).length;
                return (
                  <button
                    key={url}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className={cn(
                      'relative w-14 h-14 rounded-md overflow-hidden border-2 shrink-0 transition-all',
                      activeIndex === idx ? 'border-primary ring-2 ring-primary/30' : 'border-border opacity-75 hover:opacity-100'
                    )}
                  >
                    <img src={url} alt={`Foto ${idx + 1}`} className="w-full h-full object-cover" />
                    {count > 0 && (
                      <Badge className="absolute bottom-0.5 right-0.5 px-1 py-0 h-4 text-[9px]">
                        {count}
                      </Badge>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter className="mx-0 mb-0 rounded-none px-5 py-3.5 bg-muted/30 border-t border-border shrink-0 flex-wrap gap-2 sm:justify-between">
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            Vazgeç
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleUploadDirect}
              disabled={busy}
              className="gap-1.5"
            >
              {uploading && totalAnnotatedCount === 0 ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              Direkt Yükle ({files.length})
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleUploadAnnotated}
              disabled={busy}
              className="gap-1.5"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              {totalAnnotatedCount > 0 ? `Düzenlenmişleri Yükle (${totalAnnotatedCount} işaretli)` : 'Düzenle & Yükle'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
