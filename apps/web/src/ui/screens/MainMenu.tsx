import { Gamepad2, MonitorSmartphone, WifiOff } from 'lucide-react';
import { GAMES } from '../../arcade/catalog';
import { BrandMark } from '../components/GameLogo';
import { FeaturedGame, GamesPanel } from '../components/GamesPanel';
import { InstallApp } from '../components/InstallApp';
import { onlineAvailable } from '../../online/roomStore';
import { HomeOnline, ProfileButton } from '../online/HomeOnline';

/** The home page: just the games. */
export function MainMenu() {
  return (
    <div className="arcade-backdrop relative flex h-full flex-col overflow-y-auto font-brand text-white">
      <div
        className="arcade-grid pointer-events-none absolute inset-x-0 top-0 h-[560px]"
        aria-hidden="true"
      />
      <header className="relative mx-auto flex w-full max-w-6xl flex-wrap items-center gap-3 px-4 pt-5 sm:px-8 sm:pt-8">
        <BrandMark className="h-11 w-11 shrink-0 drop-shadow-[0_8px_22px_rgba(139,92,246,0.55)]" />
        <div className="mr-auto leading-tight">
          <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">Aruran Games</h1>
          <p className="text-xs font-medium tracking-wide text-white/50">Pick a game and play</p>
        </div>
        <InstallApp />
        {onlineAvailable ? <ProfileButton /> : null}
      </header>
      <main className="relative mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-10 sm:px-8 sm:pt-10">
        {onlineAvailable ? <HomeOnline /> : null}
        <FeaturedGame />
        <GamesPanel />
      </main>
      <footer className="relative mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-6 gap-y-2 px-4 pb-8 text-xs text-white/40 sm:px-8">
        <span className="inline-flex items-center gap-1.5">
          <Gamepad2 className="h-3.5 w-3.5" aria-hidden="true" />
          {GAMES.length} games
        </span>
        <span className="inline-flex items-center gap-1.5">
          <MonitorSmartphone className="h-3.5 w-3.5" aria-hidden="true" />
          Phone, tablet and desktop
        </span>
        <span className="inline-flex items-center gap-1.5">
          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          Plays offline once installed
        </span>
      </footer>
    </div>
  );
}
