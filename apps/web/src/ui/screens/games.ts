import { onDemand } from './onDemand';

/** The games, each in its own file so that the home page opens instantly. */
export const games = {
  frontier: onDemand(() => import('./GameScreen')),
  carrom: onDemand(() => import('./CarromScreen')),
  holeIt: onDemand(() => import('./HoleItScreen')),
  sticky: onDemand(() => import('./StickyScreen')),
  nova: onDemand(() => import('./NovaScreen')),
  chess: onDemand(() => import('./ChessScreen')),
  pinball: onDemand(() => import('./PinballScreen')),
  jet: onDemand(() => import('./JetScreen')),
};
