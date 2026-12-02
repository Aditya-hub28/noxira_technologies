import { useEffect } from 'react';

/*
 * One-screen-per-section fit for the homepage on desktop.
 *
 * Every `.home-one-screen > section` is at least 100vh and centres its content
 * (see fit-sections.css). When a section's natural content height is larger
 * than the current viewport, this hook scales that section down with the CSS
 * `zoom` property until it fits exactly one screen, and re-fits whenever the
 * viewport changes - so browser zoom in/out (which changes the CSS viewport)
 * always keeps every section intact on one screen.
 *
 * Sections that already fit are left untouched (zoom stays 1). A floor keeps
 * text from shrinking past readability; below it the section simply scrolls.
 */

const MIN_DESKTOP_WIDTH = 1024;
const MIN_ZOOM = 0.7;
const FIT_MARGIN = 0.985; // tiny breathing room so borders never clip

function refitSections() {
  if (window.innerWidth < MIN_DESKTOP_WIDTH) return;
  if (typeof document.body.style.zoom === 'undefined') return; // very old engines: keep natural layout

  const sections = Array.from(document.querySelectorAll('.home-one-screen > section'));
  if (sections.length === 0) return;

  // 1. Reset zoom so every section measures at its natural height.
  for (const sec of sections) sec.style.zoom = '';

  // 2. Measure natural height with the 100vh floor removed, then re-apply zoom.
  const avail = window.innerHeight * FIT_MARGIN;
  for (const sec of sections) {
    const prevMin = sec.style.minHeight;
    sec.style.minHeight = '0px';
    const natural = sec.offsetHeight;
    sec.style.minHeight = prevMin;
    if (natural > avail) {
      const z = Math.max(avail / natural, MIN_ZOOM);
      sec.style.zoom = z.toFixed(4);
    }
  }
}

export function useFitSections(deps = []) {
  useEffect(() => {
    let raf = 0;
    let running = false;

    const run = () => {
      if (running) return;
      running = true;
      try {
        refitSections();
      } finally {
        running = false;
      }
    };
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(run);
    };

    schedule();
    window.addEventListener('resize', schedule);

    // Re-fit when async content (programmes, reviews) changes a section's height.
    const ro = new ResizeObserver(schedule);
    document.querySelectorAll('.home-one-screen > section').forEach((s) => ro.observe(s));

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', schedule);
      ro.disconnect();
      // Leave no inline zoom behind when the page unmounts.
      document.querySelectorAll('.home-one-screen > section').forEach((s) => {
        s.style.zoom = '';
        s.style.minHeight = '';
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
