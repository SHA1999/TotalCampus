// The sidebar's highlight and the line under the app tabs move alike.
// The collapsing sidebar in styles.css has the same timing.
export const slide = { duration: 240, easing: 'cubic-bezier(.2,.9,.25,1)' }
export const fade = { duration: 150, easing: 'ease-out' }
export const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
