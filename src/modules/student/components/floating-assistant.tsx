"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useLocale } from "../i18n/provider";
import { Icon } from "./icon";
import styles from "../student.module.css";

const diameter = 72;
const edge = 12;

function clamp(value: number, lower: number, upper: number) {
  return Math.max(lower, Math.min(value, upper));
}

function bounded(x: number, y: number) {
  const bottom = window.innerWidth < 768 ? 82 : edge;
  return {
    x: clamp(x, edge, window.innerWidth - diameter - edge),
    y: clamp(y, edge, window.innerHeight - diameter - bottom),
  };
}

export function FloatingAssistant({ href }: { href: string }) {
  const { t } = useLocale();
  const [position, setPosition] = useState<{ x: number; y: number } | null>(
    null,
  );
  const drag = useRef<{
    pointerId: number;
    x: number;
    y: number;
    left: number;
    top: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    function keepInView() {
      setPosition((current) =>
        current ? bounded(current.x, current.y) : null,
      );
    }
    window.addEventListener("resize", keepInView);
    return () => window.removeEventListener("resize", keepInView);
  }, []);

  function start(event: PointerEvent<HTMLAnchorElement>) {
    if (event.button !== 0) return;
    suppressClick.current = false;
    const box = event.currentTarget.getBoundingClientRect();
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: box.left,
      top: box.top,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLAnchorElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.moved && Math.hypot(dx, dy) < 6) return;
    current.moved = true;
    setPosition(bounded(current.left + dx, current.top + dy));
  }

  function finish(event: PointerEvent<HTMLAnchorElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    suppressClick.current = current.moved;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }

  return (
    <Link
      href={href}
      aria-label={t("assistant.entry")}
      className={styles.floatingAssistant}
      style={position ? { left: position.x, top: position.y } : undefined}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={finish}
      onClick={(event) => {
        if (suppressClick.current && event.detail !== 0) event.preventDefault();
        suppressClick.current = false;
      }}
    >
      <Icon name="spark" size={27} />
      <span aria-hidden="true">{t("assistant.ball")}</span>
    </Link>
  );
}
