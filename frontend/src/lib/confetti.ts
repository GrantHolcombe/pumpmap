// Confetti for the new-PR celebration (components/PrCelebration.vue). Every piece starts behind
// the "New PR!" text in the middle of the screen, bursts outward, then drifts down and fades.
// This works out where each piece goes; the component only turns the numbers into CSS variables.
// Distances are in vmax so the burst fills a phone or a desktop window alike.

export const CONFETTI_COLORS = ["#ff7a1a", "#ffb066", "#3ccf7a", "#ffd23f", "#ffffff"] as const;

/** How long the whole burst takes, the last piece included. The auto-clear waits this long. */
export const CELEBRATION_MS = 3000;

export interface ConfettiPiece {
  /** Where the burst throws it, from the center (vmax). */
  dx: number;
  dy: number;
  /** How far it then falls (vmax). */
  fall: number;
  /** Spin at the top of the burst and at the end (degrees). */
  spin: number;
  endSpin: number;
  /** Seconds. delay + duration stays inside CELEBRATION_MS. */
  delay: number;
  duration: number;
  color: string;
  /** Size in px; a strip is longer than it is wide, a round piece is a dot. */
  width: number;
  height: number;
  round: boolean;
}

const between = (random: () => number, min: number, max: number) => min + random() * (max - min);

/** The pieces for one burst. Pass `random` for repeatable output in tests. */
export function confettiPieces(count = 120, random: () => number = Math.random): ConfettiPiece[] {
  return Array.from({ length: count }, (_, i) => {
    // Spread the angles evenly with a little jitter, so no side of the screen is left bare.
    const angle = ((i + random()) / count) * Math.PI * 2;
    const distance = between(random, 25, 70);
    const round = random() < 0.25;
    const width = round ? between(random, 6, 9) : between(random, 6, 10);
    const delay = between(random, 0, 0.25);
    const duration = between(random, 1.9, CELEBRATION_MS / 1000 - delay - 0.1);
    return {
      dx: Math.cos(angle) * distance,
      // A slight upward lean, so the pieces have somewhere to fall.
      dy: Math.sin(angle) * distance - 10,
      fall: between(random, 20, 45),
      spin: between(random, -360, 360),
      endSpin: between(random, -900, 900),
      delay,
      duration,
      color: CONFETTI_COLORS[Math.floor(random() * CONFETTI_COLORS.length)]!,
      width,
      height: round ? width : width * between(random, 1.6, 2.4),
      round,
    };
  });
}
