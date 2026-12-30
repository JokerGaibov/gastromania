"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

// Круглая бронзовая кнопка «Наверх» в правом нижнем углу. Подключена один
// раз в app/layout.tsx, поэтому работает на всех публичных страницах; в
// админке (/admin) не показывается. Переиспользуется и вручную:
// <BackToTop threshold={300} />.
//
// Как она не мешает остальному:
//  - Появляется после прокрутки на `threshold` пикселей (по умолчанию 500)
//    и прячется при возврате наверх.
//  - Элементы, закреплённые у нижнего края (корзина доставки CartBar,
//    круглая кнопка звонка на мобильном), помечены атрибутом
//    data-bottom-float. Кнопка читает их положение и поднимается над ними,
//    поэтому не перекрывает корзину и кнопку звонка.
//  - z-30: ниже мобильного меню (z-40), корзины и шапки (z-50), так что
//    поверх открытого меню не лежит.
//  - Пока в фокусе поле ввода (на телефоне открыта клавиатура), скрыта,
//    чтобы не закрывать форму.
//  - Отступ учитывает safe-area iPhone (env(safe-area-inset-*)).
//  - При prefers-reduced-motion прокрутка мгновенная, анимации появления нет.
const GAP = 12; // зазор над другими нижними элементами, px

type Props = {
  /** Через сколько пикселей прокрутки показывать кнопку. */
  threshold?: number;
};

function isTextField(el: Element | null) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el as HTMLElement).isContentEditable;
}

export default function BackToTop({ threshold = 500 }: Props) {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [typing, setTyping] = useState(false);
  const [lift, setLift] = useState(0);
  const frame = useRef(0);

  // Высота, на которую нужно поднять кнопку над закреплёнными снизу элементами.
  const measure = useCallback(() => {
    frame.current = 0;
    let needed = 0;
    document.querySelectorAll<HTMLElement>("[data-bottom-float]").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const fromBottom = window.innerHeight - r.top;
      if (fromBottom > needed) needed = fromBottom;
    });
    setLift(needed > 0 ? Math.ceil(needed + GAP) : 0);
    setVisible(window.scrollY > threshold);
  }, [threshold]);

  useEffect(() => {
    const schedule = () => {
      if (!frame.current) frame.current = requestAnimationFrame(measure);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // Корзина и кнопка звонка появляются/исчезают без прокрутки.
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    const onFocusIn = (e: FocusEvent) => setTyping(isTextField(e.target as Element));
    const onFocusOut = () => setTyping(false);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      if (frame.current) cancelAnimationFrame(frame.current);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      mo.disconnect();
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, [measure, pathname]);

  if (pathname?.startsWith("/admin")) return null;

  const shown = visible && !typing;

  const goTop = () => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
    (document.activeElement as HTMLElement | null)?.blur?.();
  };

  return (
    <button
      type="button"
      onClick={goTop}
      aria-label="Наверх"
      aria-hidden={!shown}
      tabIndex={shown ? 0 : -1}
      style={{
        bottom: `calc(env(safe-area-inset-bottom, 0px) + 1.5rem + ${lift}px)`,
        right: "calc(env(safe-area-inset-right, 0px) + 1.5rem)",
      }}
      className={`fixed z-30 flex h-12 w-12 items-center justify-center rounded-full bg-[#8C7355] text-[#0A0A0A] shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition-[opacity,transform,background-color,bottom] duration-300 hover:bg-[#9d8262] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5F0E8] motion-reduce:transition-none ${
        shown ? "opacity-100 translate-y-0" : "pointer-events-none opacity-0 translate-y-3"
      }`}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 19V5M5 12l7-7 7 7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
