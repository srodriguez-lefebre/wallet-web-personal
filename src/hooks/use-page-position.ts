import { useLayoutEffect, useRef } from "react";

/** In-memory only. A wallet lock unmounts the shell and discards every saved offset. */
export function usePagePosition(key: string) {
  const offsets = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof document === "undefined" ||
      typeof ResizeObserver === "undefined"
    )
      return;
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    const saved = offsets.current;
    const target = saved.get(key) ?? 0;
    let restoring = true;
    const finish = () => {
      restoring = false;
      observer.disconnect();
    };
    const observer = new ResizeObserver(() => {
      if (!restoring) return;
      if (document.documentElement.scrollHeight >= target + window.innerHeight) {
        window.scrollTo(0, target);
        finish();
      }
    });
    const remember = () => {
      if (!restoring) saved.set(key, window.scrollY);
    };
    if (window.scrollY !== target) window.scrollTo(0, target);
    if (window.scrollY === target) finish();
    else observer.observe(document.body);
    const timeout = window.setTimeout(finish, 4000);
    window.addEventListener("scroll", remember, { passive: true });
    window.addEventListener("wheel", finish, { passive: true });
    window.addEventListener("touchstart", finish, { passive: true });
    return () => {
      window.removeEventListener("scroll", remember);
      window.removeEventListener("wheel", finish);
      window.removeEventListener("touchstart", finish);
      window.clearTimeout(timeout);
      finish();
      window.history.scrollRestoration = previous;
      const first = saved.keys().next().value;
      if (first !== undefined && saved.size > 60) saved.delete(first);
    };
  }, [key]);
}
