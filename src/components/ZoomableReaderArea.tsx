import {
  forwardRef,
  ReactNode,
  RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';

export interface ZoomableReaderAreaHandle {
  reset: (preserveCenter?: boolean) => void;
  setScale: (nextScale: number) => void;
}

interface ZoomableReaderAreaProps {
  children: ReactNode;
  mode: 'vertical' | 'horizontal';
  scrollContainerRef?: RefObject<HTMLElement | null>;
  minScale?: number;
  maxScale?: number;
  onScaleChange?: (scale: number) => void;
  onSingleTap?: (target: HTMLElement) => void;
  className?: string;
}

interface GestureTransform {
  scale: number;
  x: number;
  y: number;
}

const DOUBLE_TAP_MAX_DELAY_MS = 280;
const DOUBLE_TAP_MAX_MOVE_PX = 24;
const DOUBLE_TAP_ZOOM_SCALE = 2;
const SINGLE_TAP_MAX_MOVE_PX = 12;
const SNAP_TO_ONE_THRESHOLD = 1.04;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function getTouchDistance(t1: Touch, t2: Touch) {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

function getTouchMidpoint(t1: Touch, t2: Touch) {
  return {
    x: (t1.clientX + t2.clientX) / 2,
    y: (t1.clientY + t2.clientY) / 2,
  };
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('[data-zoom-passthrough]')) return false;
  return Boolean(target.closest('button, a, select, input, textarea, [data-no-zoom]'));
}

function findAnchorElementAtY(content: HTMLElement, clientY: number): HTMLElement {
  const candidates = Array.from(
    content.querySelectorAll<HTMLElement>('img, [data-page-item], canvas'),
  );
  let best: HTMLElement | null = null;
  let bestDist = Infinity;

  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.height < 20) continue;
    if (rect.top <= clientY && rect.bottom >= clientY) {
      return el;
    }
    const dist = Math.min(Math.abs(rect.top - clientY), Math.abs(rect.bottom - clientY));
    if (dist < bestDist) {
      bestDist = dist;
      best = el;
    }
  }
  return best || content;
}

export const ZoomableReaderArea = forwardRef<ZoomableReaderAreaHandle, ZoomableReaderAreaProps>(
  function ZoomableReaderArea(
    {
      children,
      mode,
      scrollContainerRef,
      minScale = 1,
      maxScale = 3,
      onScaleChange,
      onSingleTap,
      className = '',
    },
    ref,
  ) {
    const outerRef = useRef<HTMLDivElement | null>(null);
    const contentRef = useRef<HTMLDivElement | null>(null);

    // For vertical mode: committedScale drives real layout width (native scroll works
    // for ALL pages, momentum fling, IntersectionObserver, and exact page anchoring).
    // For horizontal mode: transformRef drives smooth GPU transform zoom & pan.
    const committedScaleRef = useRef(1);
    const transformRef = useRef<GestureTransform>({ scale: 1, x: 0, y: 0 });
    const lastReportedScaleRef = useRef(1);

    const pinchStateRef = useRef<{
      active: boolean;
      startDist: number;
      startScale: number;
      startMidX: number;
      startMidY: number;
      contentX: number;
      contentY: number;
      previewScale: number;
      lastMidX: number;
      lastMidY: number;
    }>({
      active: false,
      startDist: 0,
      startScale: 1,
      startMidX: 0,
      startMidY: 0,
      contentX: 0,
      contentY: 0,
      previewScale: 1,
      lastMidX: 0,
      lastMidY: 0,
    });

    const panStateRef = useRef<{
      active: boolean;
      startTouchX: number;
      startTouchY: number;
      startX: number;
      startY: number;
      moved: boolean;
    }>({
      active: false,
      startTouchX: 0,
      startTouchY: 0,
      startX: 0,
      startY: 0,
      moved: false,
    });

    const lastTapRef = useRef<{ time: number; x: number; y: number }>({
      time: 0,
      x: 0,
      y: 0,
    });
    const lastTouchGestureAtRef = useRef(0);
    const singleTapTimerRef = useRef<number | null>(null);
    const settleTimerRef = useRef<number | null>(null);

    const getViewportBounds = useCallback(() => {
      const scroller = scrollContainerRef?.current;
      if (scroller) {
        const rect = scroller.getBoundingClientRect();
        return {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height,
        };
      }
      return {
        top: 0,
        bottom: window.innerHeight,
        left: 0,
        right: window.innerWidth,
        width: window.innerWidth,
        height: window.innerHeight,
      };
    }, [scrollContainerRef]);

    const getScrollPos = useCallback(() => {
      const scroller = scrollContainerRef?.current;
      if (scroller) {
        return { x: scroller.scrollLeft, y: scroller.scrollTop };
      }
      return { x: window.scrollX, y: window.scrollY };
    }, [scrollContainerRef]);

    const setScrollPos = useCallback(
      (x: number, y: number) => {
        const targetX = Math.max(0, x);
        const targetY = Math.max(0, y);
        const scroller = scrollContainerRef?.current;
        if (scroller) {
          scroller.scrollTo({ left: targetX, top: targetY, behavior: 'instant' });
        } else {
          window.scrollTo({ left: targetX, top: targetY, behavior: 'instant' });
        }
      },
      [scrollContainerRef],
    );

    const reportScale = useCallback(
      (scale: number) => {
        if (!onScaleChange) return;
        const rounded = Math.round(scale * 100) / 100;
        if (Math.abs(rounded - lastReportedScaleRef.current) >= 0.01) {
          lastReportedScaleRef.current = rounded;
          onScaleChange(rounded);
        }
      },
      [onScaleChange],
    );

    // Clear any temporary GPU transform preview
    const clearPreviewTransform = useCallback(() => {
      const content = contentRef.current;
      if (!content) return;
      content.style.transition = '';
      content.style.transform = '';
      content.style.transformOrigin = '';
      content.style.willChange = '';
    }, []);

    // Commit a real layout width scale in vertical mode while anchoring the EXACT
    // page element under (anchorClientX, anchorClientY).
    const commitVerticalScale = useCallback(
      (
        rawScale: number,
        anchorClientX: number,
        anchorClientY: number,
        preservePosition = true,
      ) => {
        const content = contentRef.current;
        const outer = outerRef.current;
        if (!content || !outer) return;

        const finalScale =
          rawScale <= SNAP_TO_ONE_THRESHOLD ? 1 : clamp(rawScale, minScale, maxScale);

        // Measure the exact visible page element BEFORE clearing preview or changing width
        let anchorEl: HTMLElement | null = null;
        let fx = 0.5;
        let fy = 0.5;

        if (preservePosition) {
          anchorEl = findAnchorElementAtY(content, anchorClientY);
          const beforeRect = anchorEl.getBoundingClientRect();
          if (beforeRect.height > 0) {
            fy = (anchorClientY - beforeRect.top) / beforeRect.height;
          }
          if (beforeRect.width > 0) {
            fx = (anchorClientX - beforeRect.left) / beforeRect.width;
          }
        }

        const beforeScroll = getScrollPos();

        // Remove any temporary pinch transform and apply real DOM width synchronously
        clearPreviewTransform();
        committedScaleRef.current = finalScale;
        transformRef.current = { scale: finalScale, x: 0, y: 0 };

        if (finalScale <= 1.001) {
          content.style.width = '';
          content.style.maxWidth = '';
          content.style.margin = '';
          outer.style.touchAction = 'pan-y';
        } else {
          content.style.width = `${(finalScale * 100).toFixed(2)}%`;
          content.style.maxWidth = 'none';
          content.style.margin = '0';
          // Let browser handle native X & Y scrolling with real momentum!
          outer.style.touchAction = 'auto';
        }

        // Synchronously force layout and snap scroll right back to the exact same line
        if (preservePosition && anchorEl) {
          const alignToAnchor = () => {
            if (!anchorEl || !document.body.contains(anchorEl)) return;
            const curScroll = getScrollPos();
            const afterRect = anchorEl.getBoundingClientRect();
            const deltaY = afterRect.top + fy * afterRect.height - anchorClientY;
            const nextY = curScroll.y + deltaY;
            const nextX =
              finalScale <= 1.001
                ? 0
                : curScroll.x + (afterRect.left + fx * afterRect.width - anchorClientX);
            setScrollPos(nextX, nextY);
          };

          alignToAnchor();
          // Also re-align on the next frame in case React changed wrapper padding/max-width
          window.requestAnimationFrame(alignToAnchor);
        } else if (finalScale <= 1.001) {
          setScrollPos(0, beforeScroll.y);
        }

        reportScale(finalScale);
      },
      [clearPreviewTransform, getScrollPos, maxScale, minScale, reportScale, setScrollPos],
    );

    // Horizontal mode GPU transform helper (single page)
    const applyHorizontalTransform = useCallback(
      (next: GestureTransform, animate = false, report = true) => {
        const content = contentRef.current;
        const outer = outerRef.current;
        transformRef.current = next;
        committedScaleRef.current = next.scale;

        if (settleTimerRef.current) {
          window.clearTimeout(settleTimerRef.current);
          settleTimerRef.current = null;
        }

        if (content) {
          if (next.scale <= 1.001 && Math.abs(next.x) < 0.5 && Math.abs(next.y) < 0.5) {
            clearPreviewTransform();
          } else {
            content.style.transition = animate
              ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
              : 'none';
            content.style.transformOrigin = '0 0';
            content.style.willChange = 'transform';
            content.style.transform = `translate3d(${next.x.toFixed(2)}px, ${next.y.toFixed(2)}px, 0) scale(${next.scale.toFixed(4)})`;

            if (animate) {
              settleTimerRef.current = window.setTimeout(() => {
                const el = contentRef.current;
                const cur = transformRef.current;
                if (el && cur.scale > 1.001) {
                  el.style.transition = '';
                  el.style.willChange = '';
                  el.style.transform = `translate(${cur.x.toFixed(2)}px, ${cur.y.toFixed(2)}px) scale(${cur.scale.toFixed(4)})`;
                }
                settleTimerRef.current = null;
              }, 220);
            }
          }
        }

        if (outer) {
          outer.style.touchAction = next.scale > 1.01 ? 'none' : 'pan-y';
        }

        if (report) {
          reportScale(next.scale);
        }
      },
      [clearPreviewTransform, reportScale],
    );

    const clampHorizontalPan = useCallback(
      (rawX: number, rawY: number, scale: number): { x: number; y: number } => {
        const outer = outerRef.current;
        if (!outer || scale <= 1.001) return { x: 0, y: 0 };

        const outerRect = outer.getBoundingClientRect();
        const contentW = outer.offsetWidth;
        const contentH = outer.offsetHeight;
        const scaledW = contentW * scale;
        const scaledH = contentH * scale;
        const vp = getViewportBounds();

        let x = rawX;
        if (scaledW <= vp.width) {
          x = (contentW - scaledW) / 2;
        } else {
          x = clamp(rawX, vp.right - outerRect.left - scaledW, vp.left - outerRect.left);
        }

        let y = rawY;
        if (scaledH <= vp.height) {
          y = vp.top + (vp.height - scaledH) / 2 - outerRect.top;
        } else {
          const minY = vp.bottom - outerRect.top - scaledH;
          const maxY = vp.top - outerRect.top;
          y = minY <= maxY ? clamp(rawY, minY, maxY) : (contentH - scaledH) / 2;
        }

        return { x, y };
      },
      [getViewportBounds],
    );

    const reset = useCallback(
      (preserveCenter = true) => {
        if (mode === 'vertical') {
          const vp = getViewportBounds();
          commitVerticalScale(1, vp.left + vp.width / 2, vp.top + vp.height / 2, preserveCenter);
          return;
        }
        applyHorizontalTransform({ scale: 1, x: 0, y: 0 }, true, true);
      },
      [applyHorizontalTransform, commitVerticalScale, getViewportBounds, mode],
    );

    const zoomToPoint = useCallback(
      (targetScale: number, clientX: number, clientY: number, animate = true) => {
        if (mode === 'vertical') {
          commitVerticalScale(targetScale, clientX, clientY, true);
          return;
        }

        const outer = outerRef.current;
        if (!outer) return;

        const nextScale = clamp(targetScale, minScale, maxScale);
        if (nextScale <= SNAP_TO_ONE_THRESHOLD) {
          reset(true);
          return;
        }

        const current = transformRef.current;
        const outerRect = outer.getBoundingClientRect();
        const contentX = (clientX - outerRect.left - current.x) / current.scale;
        const contentY = (clientY - outerRect.top - current.y) / current.scale;

        const rawX = clientX - outerRect.left - contentX * nextScale;
        const rawY = clientY - outerRect.top - contentY * nextScale;
        const clamped = clampHorizontalPan(rawX, rawY, nextScale);

        applyHorizontalTransform({ scale: nextScale, x: clamped.x, y: clamped.y }, animate, true);
      },
      [
        applyHorizontalTransform,
        clampHorizontalPan,
        commitVerticalScale,
        maxScale,
        minScale,
        mode,
        reset,
      ],
    );

    const setScale = useCallback(
      (nextScale: number) => {
        const vp = getViewportBounds();
        zoomToPoint(nextScale, vp.left + vp.width / 2, vp.top + vp.height / 2, true);
      },
      [getViewportBounds, zoomToPoint],
    );

    useImperativeHandle(ref, () => ({ reset, setScale }), [reset, setScale]);

    // Clear pending timers on unmount
    useEffect(() => {
      return () => {
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
        }
        if (settleTimerRef.current) {
          window.clearTimeout(settleTimerRef.current);
        }
      };
    }, []);

    // Non-passive touch handlers for smooth 2-finger pinch-to-zoom.
    // In vertical mode, 1-finger scrolling stays 100% NATIVE even while zoomed in!
    useEffect(() => {
      const outer = outerRef.current;
      const content = contentRef.current;
      if (!outer || !content) return;

      const handleTouchStart = (e: TouchEvent) => {
        if (isInteractiveTarget(e.target)) return;

        if (e.touches.length === 2) {
          e.preventDefault();
          if (singleTapTimerRef.current) {
            window.clearTimeout(singleTapTimerRef.current);
            singleTapTimerRef.current = null;
          }

          const t1 = e.touches[0];
          const t2 = e.touches[1];
          const mid = getTouchMidpoint(t1, t2);
          const outerRect = outer.getBoundingClientRect();
          const current = transformRef.current;

          pinchStateRef.current = {
            active: true,
            startDist: Math.max(10, getTouchDistance(t1, t2)),
            startScale: mode === 'vertical' ? committedScaleRef.current : current.scale,
            startMidX: mid.x,
            startMidY: mid.y,
            contentX: (mid.x - outerRect.left - current.x) / Math.max(1, current.scale),
            contentY: (mid.y - outerRect.top - current.y) / Math.max(1, current.scale),
            previewScale: mode === 'vertical' ? committedScaleRef.current : current.scale,
            lastMidX: mid.x,
            lastMidY: mid.y,
          };
          panStateRef.current.active = false;
          lastTouchGestureAtRef.current = Date.now();
          return;
        }

        if (e.touches.length === 1) {
          const touch = e.touches[0];
          const current = transformRef.current;
          panStateRef.current = {
            active: true,
            startTouchX: touch.clientX,
            startTouchY: touch.clientY,
            startX: current.x,
            startY: current.y,
            moved: false,
          };
        }
      };

      const handleTouchMove = (e: TouchEvent) => {
        if (isInteractiveTarget(e.target) && !pinchStateRef.current.active) return;

        if (e.touches.length === 2 && pinchStateRef.current.active) {
          e.preventDefault();
          const t1 = e.touches[0];
          const t2 = e.touches[1];
          const dist = Math.max(10, getTouchDistance(t1, t2));
          const mid = getTouchMidpoint(t1, t2);

          const rawScale =
            pinchStateRef.current.startScale * (dist / pinchStateRef.current.startDist);
          const nextScale = clamp(rawScale, minScale, maxScale);

          pinchStateRef.current.previewScale = nextScale;
          pinchStateRef.current.lastMidX = mid.x;
          pinchStateRef.current.lastMidY = mid.y;

          if (mode === 'vertical') {
            // Smooth GPU preview relative to the committed DOM width scale
            const ratio = nextScale / Math.max(1, committedScaleRef.current);
            const contentRect = content.getBoundingClientRect();
            const originX = pinchStateRef.current.startMidX - contentRect.left;
            const originY = pinchStateRef.current.startMidY - contentRect.top;
            const dx = mid.x - pinchStateRef.current.startMidX;
            const dy = mid.y - pinchStateRef.current.startMidY;

            // Keep origin stable from the first preview frame
            if (!content.style.transformOrigin) {
              content.style.transformOrigin = `${originX.toFixed(1)}px ${originY.toFixed(1)}px`;
            }
            content.style.transition = 'none';
            content.style.willChange = 'transform';
            content.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${ratio.toFixed(4)})`;
            reportScale(nextScale);
          } else {
            const outerRect = outer.getBoundingClientRect();
            const rawX = mid.x - outerRect.left - pinchStateRef.current.contentX * nextScale;
            const rawY = mid.y - outerRect.top - pinchStateRef.current.contentY * nextScale;
            const clamped = clampHorizontalPan(rawX, rawY, nextScale);
            applyHorizontalTransform({ scale: nextScale, x: clamped.x, y: clamped.y }, false, true);
          }

          lastTouchGestureAtRef.current = Date.now();
          return;
        }

        if (e.touches.length === 1 && panStateRef.current.active) {
          const touch = e.touches[0];
          const dx = touch.clientX - panStateRef.current.startTouchX;
          const dy = touch.clientY - panStateRef.current.startTouchY;

          if (Math.hypot(dx, dy) > SINGLE_TAP_MAX_MOVE_PX) {
            panStateRef.current.moved = true;
          }

          // Only intercept 1-finger pan in horizontal mode; vertical mode uses native scroll!
          if (mode === 'horizontal' && transformRef.current.scale > 1.01) {
            e.preventDefault();
            const clamped = clampHorizontalPan(
              panStateRef.current.startX + dx,
              panStateRef.current.startY + dy,
              transformRef.current.scale,
            );
            applyHorizontalTransform(
              { scale: transformRef.current.scale, x: clamped.x, y: clamped.y },
              false,
              false,
            );
            lastTouchGestureAtRef.current = Date.now();
          }
        }
      };

      const handleTouchEnd = (e: TouchEvent) => {
        if (pinchStateRef.current.active && e.touches.length < 2) {
          const { previewScale, lastMidX, lastMidY } = pinchStateRef.current;
          pinchStateRef.current.active = false;
          lastTouchGestureAtRef.current = Date.now();

          if (mode === 'vertical') {
            commitVerticalScale(previewScale, lastMidX, lastMidY, true);
            panStateRef.current.active = false;
            return;
          }

          if (transformRef.current.scale <= SNAP_TO_ONE_THRESHOLD) {
            reset(true);
          } else {
            const clamped = clampHorizontalPan(
              transformRef.current.x,
              transformRef.current.y,
              transformRef.current.scale,
            );
            applyHorizontalTransform(
              { scale: transformRef.current.scale, x: clamped.x, y: clamped.y },
              true,
              true,
            );
          }

          if (e.touches.length === 1 && transformRef.current.scale > 1.01) {
            const remaining = e.touches[0];
            panStateRef.current = {
              active: true,
              startTouchX: remaining.clientX,
              startTouchY: remaining.clientY,
              startX: transformRef.current.x,
              startY: transformRef.current.y,
              moved: true,
            };
          } else {
            panStateRef.current.active = false;
          }
          return;
        }

        if (e.touches.length === 0 && panStateRef.current.active) {
          const wasMoved = panStateRef.current.moved;
          panStateRef.current.active = false;

          if (wasMoved || Date.now() - lastTouchGestureAtRef.current < 260) {
            if (mode === 'horizontal' && wasMoved && transformRef.current.scale > 1.01) {
              lastTouchGestureAtRef.current = Date.now();
              const clamped = clampHorizontalPan(
                transformRef.current.x,
                transformRef.current.y,
                transformRef.current.scale,
              );
              applyHorizontalTransform(
                { scale: transformRef.current.scale, x: clamped.x, y: clamped.y },
                true,
                false,
              );
            }
            return;
          }

          const changedTouch = e.changedTouches[0];
          if (!changedTouch || isInteractiveTarget(e.target)) return;

          const now = Date.now();
          const prevTap = lastTapRef.current;
          const distFromPrevTap = Math.hypot(
            changedTouch.clientX - prevTap.x,
            changedTouch.clientY - prevTap.y,
          );

          if (
            now - prevTap.time < DOUBLE_TAP_MAX_DELAY_MS &&
            distFromPrevTap < DOUBLE_TAP_MAX_MOVE_PX
          ) {
            if (singleTapTimerRef.current) {
              window.clearTimeout(singleTapTimerRef.current);
              singleTapTimerRef.current = null;
            }
            lastTapRef.current = { time: 0, x: 0, y: 0 };
            lastTouchGestureAtRef.current = now;

            const currentScale =
              mode === 'vertical' ? committedScaleRef.current : transformRef.current.scale;
            if (currentScale > SNAP_TO_ONE_THRESHOLD) {
              zoomToPoint(1, changedTouch.clientX, changedTouch.clientY, true);
            } else {
              zoomToPoint(DOUBLE_TAP_ZOOM_SCALE, changedTouch.clientX, changedTouch.clientY, true);
            }
            return;
          }

          lastTapRef.current = { time: now, x: changedTouch.clientX, y: changedTouch.clientY };

          if (onSingleTap && e.target instanceof HTMLElement) {
            const tapTarget = e.target;
            if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
            singleTapTimerRef.current = window.setTimeout(() => {
              singleTapTimerRef.current = null;
              if (Date.now() - lastTouchGestureAtRef.current > 240) {
                onSingleTap(tapTarget);
              }
            }, DOUBLE_TAP_MAX_DELAY_MS);
          }
        }
      };

      const handleTouchCancel = () => {
        if (pinchStateRef.current.active && mode === 'vertical') {
          const { previewScale, lastMidX, lastMidY } = pinchStateRef.current;
          pinchStateRef.current.active = false;
          commitVerticalScale(previewScale, lastMidX, lastMidY, true);
        } else {
          pinchStateRef.current.active = false;
        }
        panStateRef.current.active = false;
      };

      outer.addEventListener('touchstart', handleTouchStart, { passive: false });
      outer.addEventListener('touchmove', handleTouchMove, { passive: false });
      outer.addEventListener('touchend', handleTouchEnd, { passive: true });
      outer.addEventListener('touchcancel', handleTouchCancel, { passive: true });

      return () => {
        outer.removeEventListener('touchstart', handleTouchStart);
        outer.removeEventListener('touchmove', handleTouchMove);
        outer.removeEventListener('touchend', handleTouchEnd);
        outer.removeEventListener('touchcancel', handleTouchCancel);
      };
    }, [
      applyHorizontalTransform,
      clampHorizontalPan,
      commitVerticalScale,
      maxScale,
      minScale,
      mode,
      onSingleTap,
      reportScale,
      reset,
      zoomToPoint,
    ]);

    const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (!onSingleTap) return;
      if (Date.now() - lastTouchGestureAtRef.current < 420) return;
      if (isInteractiveTarget(e.target)) return;
      if (e.target instanceof HTMLElement) {
        onSingleTap(e.target);
      }
    };

    const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (Date.now() - lastTouchGestureAtRef.current < 420) return;
      if (isInteractiveTarget(e.target)) return;
      const currentScale =
        mode === 'vertical' ? committedScaleRef.current : transformRef.current.scale;
      if (currentScale > SNAP_TO_ONE_THRESHOLD) {
        zoomToPoint(1, e.clientX, e.clientY, true);
      } else {
        zoomToPoint(DOUBLE_TAP_ZOOM_SCALE, e.clientX, e.clientY, true);
      }
    };

    return (
      <div
        ref={outerRef}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        className={`relative w-full ${className}`}
        style={{ touchAction: 'pan-y' }}
      >
        <div ref={contentRef} className="w-full">
          {children}
        </div>
      </div>
    );
  },
);
