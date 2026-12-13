import React, { useEffect, useState } from 'react';
import { usePrefersReducedMotion } from '../hooks/useScrollSpy';

const HERO_WORDS = ['Business', 'Gym', 'Pool', 'Salon', 'Hotel', 'Office', 'Clubhouse', 'Laundromat', 'School'];

/**
 * The cycling last word of the hero headline ("...for Your Gym").
 * Screen readers get the plain sentence from the heading's sr-only text, so this is aria-hidden.
 * It pauses while the tab is hidden and stays on the first word for people who turn off motion.
 */
export default function RotatingWord({ words = HERO_WORDS, interval = 2200, className = '' }) {
  const reduced = usePrefersReducedMotion();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (reduced || words.length < 2) return undefined;
    let timer = null;
    const start = () => { if (!timer) timer = setInterval(() => setIndex((i) => (i + 1) % words.length), interval); };
    const stop = () => { clearInterval(timer); timer = null; };
    const onVisibility = () => (document.hidden ? stop() : start());
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => { stop(); document.removeEventListener('visibilitychange', onVisibility); };
  }, [reduced, words.length, interval]);

  return (
    // The gradient classes go on the animated span itself: Chrome does not paint a parent's
    // background-clip:text through a child that is transformed or blurred.
    <span className="inline-block whitespace-nowrap" aria-hidden="true" data-testid="rotating-word">
      <span key={index} className={`inline-block ${reduced ? '' : 'animate-word-in'} ${className}`}>{words[index]}</span>
    </span>
  );
}
