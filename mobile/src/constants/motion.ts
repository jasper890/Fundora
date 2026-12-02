// One place for every animation, so screens move the same way. Figma has no motion data;
// these are our own. Reanimated skips them when the phone's "remove animations" setting is on.
import { Easing, FadeIn, FadeInDown, LinearTransition } from 'react-native-reanimated';

export const Duration = { press: 90, fast: 160, base: 240, slow: 360 } as const;

/** Material "emphasized decelerate": quick start, soft landing. */
export const easeOut = Easing.bezier(0.05, 0.7, 0.1, 1);

export const pressSpring = { damping: 18, stiffness: 320, mass: 0.6 } as const;
export const PRESS_SCALE = 0.97;

const STAGGER = 45;
// Long lists must not keep the last rows waiting.
const MAX_STAGGERED = 6;

/** A screen's blocks arrive top to bottom: pass the block's position. */
export const enter = (index = 0) =>
  FadeInDown.duration(Duration.slow)
    .delay(Math.min(index, MAX_STAGGERED) * STAGGER)
    .easing(easeOut)
    .withInitialValues({ opacity: 0, transform: [{ translateY: 12 }] });

/** Content that replaces other content in place (status changes, loaded data). */
export const appear = FadeIn.duration(Duration.base).easing(easeOut);

/** Siblings slide when something is added or removed above them. */
export const reflow = LinearTransition.duration(Duration.base).easing(easeOut);
