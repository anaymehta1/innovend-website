import { useEffect, useState } from 'react';

/**
 * Which page section the visitor is reading, for the nav highlight.
 *
 * The old version used an IntersectionObserver with a 30% visibility threshold inside a
 * band about 40% of the screen tall. Tall sections (Services, Machines) can never be 30%
 * visible inside that band, so the highlight stayed stuck on Home or About.
 * This version simply asks: which section's top edge has most recently scrolled past a
 * line just under the fixed nav? At the very bottom of the page the last section wins.
 */
export function useScrollSpy(ids, { enabled = true, offset = 120 } = {}) {
  const [active, setActive] = useState(ids[0] || '');
  const key = ids.join('|');

  useEffect(() => {
    if (!enabled) return undefined;
    const list = key.split('|');
    let frame = 0;
    const measure = () => {
      frame = 0;
      const line = offset + window.innerHeight * 0.2;
      let current = list[0];
      for (const id of list) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom && window.scrollY > 0) {
        const last = [...list].reverse().find((id) => document.getElementById(id));
        if (last) current = last;
      }
      setActive(current);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(measure); };
    measure();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [key, enabled, offset]);

  return enabled ? active : '';
}

export function usePrefersReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return undefined;
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}
