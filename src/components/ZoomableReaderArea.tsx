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

export const ZoomableReaderArea = forwardRef<ZoomableReaderAreaHandle, ZoomableReaderAreaProps>(
  function ZoomableReaderArea(
    {
      children,
      mode,
      scrollContainerRef,
      minScale = 1,
      maxScale = 4,
      onScaleChange,
      onSingleTap,
      className = '',
    },
    ref,
  ) {
    const outerRef = useRef<HTMLDivElement | null>(null);
    const contentRef = useRef<HTMLDivElement | null>(null);

    const transformRef = useRef<GestureTransform>({ scale: 1, x: 0, y: 0 });
    const lastReportedScaleRef = useRef(1);

    const pinchStateRef = useRef<{
      active: boolean;
      startDist: number;
      startScale: number;
      contentX: number;
      contentY: number;
    }>({
      active: false,
      startDist: 0,
      startScale: 1,
      contentX: 0,
      contentY: 0,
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
    const savedContentCenterYRef = useRef<number | null>(null);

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

    const settleTimerRef = useRef<number | null>(null);

    const applyTransform = useCallback(
      (next: GestureTransform, animate = false, report = true) => {
        const content = contentRef.current;
        const outer = outerRef.current;
        transformRef.current = next;

        if (settleTimerRef.current) {
          window.clearTimeout(settleTimerRef.current);
          settleTimerRef.current = null;
        }

        if (content) {
          if (next.scale <= 1.001 && Math.abs(next.x) < 0.5 && Math.abs(next.y) < 0.5) {
            content.style.transition = '';
            content.style.transform = '';
            content.style.transformOrigin = '';
            content.style.willChange = '';
          } else {
            content.style.transition = animate ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
            content.style.transformOrigin = '0 0';
            content.style.willChange = 'transform';
            content.style.transform = `translate3d(${next.x.toFixed(2)}px, ${next.y.toFixed(2)}px, 0) scale(${next.scale.toFixed(4)})`;

            // Once zoom settles, clear will-change so browsers re-rasterize high-res text sharply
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
          // Allow native vertical scroll at 1x, capture pan when zoomed in.
          outer.style.touchAction = next.scale > 1.01 ? 'none' : 'pan-y';
        }

        if (report && onScaleChange) {
          const rounded = Math.round(next.scale * 100) / 100;
          if (Math.abs(rounded - lastReportedScaleRef.current) >= 0.01) {
            lastReportedScaleRef.current = rounded;
            onScaleChange(rounded);
          }
        }
      },
      [onScaleChange],
    );

    const recordViewportCenterY = useCallback(
      (state: GestureTransform) => {
        const outer = outerRef.current;
        if (!outer || mode !== 'vertical') return;
        const outerRect = outer.getBoundingClientRect();
        const vp = getViewportBounds();
        const vpCenterY = vp.top + vp.height / 2;
        const safeScale = Math.max(1, state.scale);
        savedContentCenterYRef.current = (vpCenterY - outerRect.top - state.y) / safeScale;
      },
      [getViewportBounds, mode],
    );

    const clampPan = useCallback(
      (rawX: number, rawY: number, scale: number, allowVerticalOffsetAtOne = false): { x: number; y: number } => {
        const outer = outerRef.current;
        if (!outer) return { x: 0, y: 0 };
        const safeScale = Math.max(1, scale);

        if (safeScale <= 1.001 && !allowVerticalOffsetAtOne) {
          return { x: 0, y: 0 };
        }

        const outerRect = outer.getBoundingClientRect();
        const contentW = outer.offsetWidth;
        const contentH = outer.offsetHeight;
        const scaledW = contentW * safeScale;
        const scaledH = contentH * safeScale;
        const vp = getViewportBounds();

        // Horizontal clamp: keep scaled content covering the container width
        let x = rawX;
        if (scaledW <= vp.width) {
          x = (contentW - scaledW) / 2;
        } else {
          const minX = vp.right - outerRect.left - scaledW;
          const maxX = vp.left - outerRect.left;
          x = clamp(rawX, minX, maxX);
        }

        // Vertical clamp: keep scaled content covering the viewport
        let y = rawY;
        if (mode === 'horizontal' && scaledH <= vp.height) {
          const targetTop = vp.top + (vp.height - scaledH) / 2;
          y = targetTop - outerRect.top;
        } else {
          const minY = vp.bottom - outerRect.top - scaledH;
          const maxY = vp.top - outerRect.top;
          if (minY <= maxY) {
            y = clamp(rawY, minY, maxY);
          } else {
            y = (contentH - scaledH) / 2;
          }
        }

        return { x, y };
      },
      [getViewportBounds, mode],
    );

    const reset = useCallback(
      (preserveCenter = true) => {
        const outer = outerRef.current;
        const current = transformRef.current;

        if (preserveCenter && mode === 'vertical' && outer) {
          const outerRect = outer.getBoundingClientRect();
          const vp = getViewportBounds();
          const vpCenterY = vp.top + vp.height / 2;

          // Use the saved content-space Y center so even if the user pinched down to
          // <= 1.00x after scrolling from page 5 to page 10, we stay right on page 10.
          const hasTransformOffset = current.scale > 1.001 || Math.abs(current.y) > 0.5;
          const contentCenterY = hasTransformOffset
            ? (vpCenterY - outerRect.top - current.y) / Math.max(1, current.scale)
            : savedContentCenterYRef.current;

          savedContentCenterYRef.current = null;

          if (contentCenterY !== null) {
            const deltaScroll = contentCenterY - (vpCenterY - outerRect.top);
            applyTransform({ scale: 1, x: 0, y: 0 }, false, true);

            if (Math.abs(deltaScroll) > 1) {
              const scroller = scrollContainerRef?.current;
              if (scroller) {
                scroller.scrollTo({
                  top: Math.max(0, scroller.scrollTop + deltaScroll),
                  behavior: 'instant',
                });
              } else {
                window.scrollTo({
                  top: Math.max(0, window.scrollY + deltaScroll),
                  behavior: 'instant',
                });
              }
            }
            return;
          }
        }

        savedContentCenterYRef.current = null;
        applyTransform({ scale: 1, x: 0, y: 0 }, true, true);
      },
      [applyTransform, getViewportBounds, mode, scrollContainerRef],
    );

    const zoomToPoint = useCallback(
      (targetScale: number, clientX: number, clientY: number, animate = true) => {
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
        const clamped = clampPan(rawX, rawY, nextScale);
        const nextState = { scale: nextScale, x: clamped.x, y: clamped.y };

        recordViewportCenterY(nextState);
        applyTransform(nextState, animate, true);
      },
      [applyTransform, clampPan, maxScale, minScale, recordViewportCenterY, reset],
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

    // Non-passive touch handlers for reliable 2-finger pinch-to-zoom & zoomed pan
    useEffect(() => {
      const outer = outerRef.current;
      if (!outer) return;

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
            startScale: current.scale,
            contentX: (mid.x - outerRect.left - current.x) / current.scale,
            contentY: (mid.y - outerRect.top - current.y) / current.scale,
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
          const outerRect = outer.getBoundingClientRect();

          const rawScale = pinchStateRef.current.startScale * (dist / pinchStateRef.current.startDist);
          const nextScale = clamp(rawScale, minScale, maxScale);

          const rawX = mid.x - outerRect.left - pinchStateRef.current.contentX * nextScale;
          const rawY = mid.y - outerRect.top - pinchStateRef.current.contentY * nextScale;
          // Preserve vertical offset even if pinching hits 1.0x so the current page stays anchored
          const clamped = clampPan(rawX, rawY, nextScale, true);
          const nextState = { scale: nextScale, x: clamped.x, y: clamped.y };

          recordViewportCenterY(nextState);
          applyTransform(nextState, false, true);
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

          const current = transformRef.current;
          if (current.scale > 1.01) {
            e.preventDefault();
            const clamped = clampPan(
              panStateRef.current.startX + dx,
              panStateRef.current.startY + dy,
              current.scale,
            );
            const nextState = { scale: current.scale, x: clamped.x, y: clamped.y };
            recordViewportCenterY(nextState);
            applyTransform(nextState, false, false);
            lastTouchGestureAtRef.current = Date.now();
          }
        }
      };

      const handleTouchEnd = (e: TouchEvent) => {
        if (pinchStateRef.current.active && e.touches.length < 2) {
          pinchStateRef.current.active = false;
          lastTouchGestureAtRef.current = Date.now();

          if (transformRef.current.scale <= SNAP_TO_ONE_THRESHOLD) {
            reset(true);
          } else {
            const clamped = clampPan(
              transformRef.current.x,
              transformRef.current.y,
              transformRef.current.scale,
            );
            applyTransform(
              { scale: transformRef.current.scale, x: clamped.x, y: clamped.y },
              true,
              true,
            );
          }

          // Seamlessly allow continuing a 1-finger pan right after lifting one finger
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
            if (wasMoved && transformRef.current.scale > 1.01) {
              lastTouchGestureAtRef.current = Date.now();
              const clamped = clampPan(
                transformRef.current.x,
                transformRef.current.y,
                transformRef.current.scale,
              );
              applyTransform(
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

          if (now - prevTap.time < DOUBLE_TAP_MAX_DELAY_MS && distFromPrevTap < DOUBLE_TAP_MAX_MOVE_PX) {
            // Double tap: toggle zoom at tap coordinates
            if (singleTapTimerRef.current) {
              window.clearTimeout(singleTapTimerRef.current);
              singleTapTimerRef.current = null;
            }
            lastTapRef.current = { time: 0, x: 0, y: 0 };
            lastTouchGestureAtRef.current = now;

            if (transformRef.current.scale > SNAP_TO_ONE_THRESHOLD) {
              reset(true);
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
        pinchStateRef.current.active = false;
        panStateRef.current.active = false;
        if (transformRef.current.scale <= SNAP_TO_ONE_THRESHOLD) {
          reset(true);
        }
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
    }, [applyTransform, clampPan, maxScale, minScale, onSingleTap, recordViewportCenterY, reset, zoomToPoint]);

    // Desktop mouse click handler (touch taps are handled inside handleTouchEnd to distinguish double-tap)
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
      if (transformRef.current.scale > SNAP_TO_ONE_THRESHOLD) {
        reset(true);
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
