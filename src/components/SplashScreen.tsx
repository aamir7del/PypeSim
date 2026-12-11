import React, { useEffect, useState } from 'react';

interface SplashScreenProps {
  ready: boolean;
  theme: 'light' | 'dark';
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ ready, theme }) => {
  const [minElapsed, setMinElapsed] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [fading, setFading] = useState(false);
  const [mounted, setMounted] = useState(true);
  const [progress, setProgress] = useState(14);

  useEffect(() => {
    const tProgress1 = setTimeout(() => setProgress(54), 100);
    const tProgress2 = setTimeout(() => setProgress(86), 1150);
    const tMin = setTimeout(() => {
      setMinElapsed(true);
      setProgress(100);
    }, 2150);
    const tSafety = setTimeout(() => {
      setMinElapsed(true);
      setProgress(100);
    }, 3200);

    return () => {
      clearTimeout(tProgress1);
      clearTimeout(tProgress2);
      clearTimeout(tMin);
      clearTimeout(tSafety);
    };
  }, []);

  useEffect(() => {
    if (!mounted || fading) return;
    if (dismissed || (minElapsed && ready)) {
      setProgress(100);
      setFading(true);
      const tUnmount = setTimeout(() => setMounted(false), 420);
      return () => clearTimeout(tUnmount);
    }
  }, [dismissed, minElapsed, ready, mounted, fading]);

  useEffect(() => {
    if (!mounted) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        setDismissed(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mounted]);

  if (!mounted) return null;

  const isDark = theme === 'dark';

  return (
    <div
      role="status"
      aria-label="Loading PypeSim"
      onClick={() => setDismissed(true)}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center px-6 bg-slate-50 dark:bg-slate-950 transition-opacity duration-400 select-none cursor-pointer ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl dark:shadow-slate-950/80 px-7 pt-5 pb-6 flex flex-col items-center text-center transition-colors">
        <div className="w-[240px] sm:w-[272px] h-[165px] sm:h-[186px] overflow-hidden flex items-center justify-center">
          <img
            src={
              isDark
                ? '/assets/aistudio/pypesim_logo_dark.png'
                : '/assets/aistudio/Gemini_Generated_Image_0d8ffbbe.png'
            }
            alt="PypeSim"
            className="w-[270px] sm:w-[304px] h-[270px] sm:h-[304px] max-w-none object-contain translate-y-[4px]"
          />
        </div>

        <p className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-300">
          Darcy-Weisbach &amp; Compressible Gas Pipe Flow Simulator
        </p>

        <div className="w-full mt-4 space-y-1.5">
          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-sky-600 dark:bg-sky-400 rounded-full transition-all duration-1000 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 dark:text-slate-500">
            <span>{progress >= 100 ? 'Ready' : 'Initializing solver…'}</span>
            <span>Click to continue</span>
          </div>
        </div>
      </div>
    </div>
  );
};
