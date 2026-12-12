"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from "react";

/** A completed hold consumes its following click; dragging/cancellation never activates it. */
export function useLongPress({
  disabled,
  delayMs,
  onHold,
  onClick,
}: {
  disabled: boolean;
  delayMs: number;
  onHold: () => void;
  onClick: () => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const [pressing, setPressing] = useState(false);
  const clearTimer = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
  }, []);
  const cancel = useCallback(() => {
    if (pointer.current) suppressClick.current = true;
    pointer.current = null;
    clearTimer();
    setPressing(false);
  }, [clearTimer]);

  useEffect(() => {
    if (!disabled) return;
    if (pointer.current) suppressClick.current = true;
    pointer.current = null;
    clearTimer();
    let active = true;
    queueMicrotask(() => { if (active) setPressing(false); });
    return () => { active = false; };
  }, [disabled, clearTimer]);
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState !== "visible") cancel();
    };
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimer();
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [cancel, clearTimer]);

  return {
    pressing,
    cancel,
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (disabled || event.button !== 0 || !event.isPrimary || pointer.current)
        return;
      suppressClick.current = false;
      pointer.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      setPressing(true);
      timer.current = setTimeout(() => {
        if (!pointer.current) return;
        suppressClick.current = true;
        timer.current = undefined;
        setPressing(false);
        onHold();
      }, delayMs);
    },
    onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
      const active = pointer.current;
      if (
        active &&
        active.id === event.pointerId &&
        Math.hypot(event.clientX - active.x, event.clientY - active.y) > 10
      )
        cancel();
    },
    onPointerUp: (event: PointerEvent<HTMLButtonElement>) => {
      if (pointer.current?.id !== event.pointerId) return;
      pointer.current = null;
      clearTimer();
      setPressing(false);
    },
    onPointerCancel: cancel,
    onLostPointerCapture: () => {
      if (pointer.current) cancel();
    },
    onBlur: cancel,
    onContextMenu: (event: MouseEvent<HTMLButtonElement>) => {
      if (pointer.current) event.preventDefault();
    },
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (disabled) return;
      if (event.detail > 0 && suppressClick.current) {
        suppressClick.current = false;
        event.preventDefault();
        return;
      }
      suppressClick.current = false;
      onClick();
    },
  };
}
