import React, { useState } from 'react';
import {
  BarChart3,
  Check,
  CheckCheck,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Moon,
  RotateCw,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { FIREBASE_PROJECT_ID } from '../lib/firebase';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthScreenProps {
  onSignIn: () => Promise<void>;
  isDark: boolean;
  onToggleTheme: () => void;
  error: string | null;
  onClearError?: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onSignIn,
  isDark,
  onToggleTheme,
  error,
  onClearError,
}) => {
  const [loading, setLoading] = useState(false);
  const [copiedHost, setCopiedHost] = useState(false);

  const currentHost =
    typeof window !== 'undefined'
      ? window.location.hostname || window.location.host || window.location.origin
      : '';
  const isDomainAuthError = Boolean(
    error && (error.includes('not authorized') || error.includes('unauthorized-domain'))
  );

  const handleCopyHost = async () => {
    if (!currentHost) return;
    try {
      await navigator.clipboard.writeText(currentHost);
      setCopiedHost(true);
      setTimeout(() => setCopiedHost(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleClick = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await onSignIn();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col sanvad-hero-backdrop text-slate-900 dark:text-slate-100">
      {/* 3-Zone Frosted Top Bar */}
      <header className="sticky top-0 z-20 sanvad-glass border-b border-slate-200/70 dark:border-slate-800/70">
        <div className="w-full max-w-6xl mx-auto px-5 py-3.5 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <div className="p-0.5 rounded-xl bg-gradient-to-br from-teal-500 via-emerald-500 to-sky-500 shadow-sm">
              <img src="/pwa-192x192.png" alt="Sanvad" className="w-8 h-8 rounded-[10px] object-cover bg-white dark:bg-slate-900" />
            </div>
            <div className="flex flex-col">
              <span className="font-display text-lg font-bold tracking-tight leading-none">Sanvad</span>
              <span className="text-[10px] font-medium text-teal-700 dark:text-teal-400 tracking-wide mt-0.5">
                Private Social &amp; Chat
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onToggleTheme}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white/90 dark:bg-slate-900/90 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-xs transition-colors cursor-pointer"
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-5 py-10 md:py-16 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        {/* Left Hero */}
        <section className="lg:col-span-7 space-y-6">
          <p className="text-xs font-semibold tracking-wide text-teal-700 dark:text-teal-400">
            Free forever · Friend-only photo feed · Works like a native app
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.12] [text-wrap:balance]">
            Chat with friends, share photos, and{' '}
            <span className="bg-gradient-to-r from-teal-700 via-emerald-600 to-sky-600 dark:from-teal-300 dark:via-emerald-300 dark:to-sky-300 bg-clip-text text-transparent">
              decide together
            </span>{' '}
            with live polls.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
            Personal 1-on-1 conversations, friend-only photo stories, and lively group rooms with
            instant delivery ticks, live online status, and installable PWA support on Android,
            iPhone, and desktop.
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => void handleClick()}
              disabled={loading}
              className="min-h-[48px] px-6 py-3 rounded-2xl sanvad-accent-bg disabled:opacity-60 font-semibold text-sm inline-flex items-center justify-center gap-3 whitespace-nowrap shrink-0 cursor-pointer hover:-translate-y-0.5"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              <span>{loading ? 'Signing in...' : 'Continue with Google'}</span>
            </button>
            <PWAInstallButton />
          </div>

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-rose-50/95 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-300 max-w-lg space-y-2.5 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <span>{error}</span>
                {onClearError && (
                  <button
                    type="button"
                    onClick={onClearError}
                    aria-label="Dismiss sign-in message"
                    className="shrink-0 p-1 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              {isDomainAuthError && currentHost && (
                <div className="pt-2 border-t border-rose-200/80 dark:border-rose-800/70 space-y-2 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <code className="px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-rose-200 dark:border-rose-800 font-mono text-[11px] break-all text-slate-800 dark:text-slate-200">
                      {currentHost}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyHost()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 font-semibold hover:bg-rose-100/70 dark:hover:bg-rose-900/40 cursor-pointer"
                    >
                      {copiedHost ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedHost ? 'Copied' : 'Copy Domain'}</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap">
                    <a
                      href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 text-rose-800 dark:text-rose-200 hover:opacity-80"
                    >
                      <span>Open Firebase Authorized Domains</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-semibold cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" />
                      <span>Reload App</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="pt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl border-t border-slate-200/80 dark:border-slate-800/80">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/70 dark:border-teal-800/60 flex items-center justify-center shrink-0">
                <MessageSquare className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              </div>
              <div>
                <h2 className="text-sm font-semibold">Personal &amp; Group Chats</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Direct 1-on-1 rooms and invite-link groups with real-time online status.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-center shrink-0">
                <BarChart3 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              </div>
              <div>
                <h2 className="text-sm font-semibold">Group Decision Polls</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Create instant polls with live vote counts to finalize plans quickly.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-800/60 flex items-center justify-center shrink-0">
                <ImageIcon className="w-4 h-4 text-amber-700 dark:text-amber-400" />
              </div>
              <div>
                <h2 className="text-sm font-semibold">Friends Photo Feed</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Share compressed photos with friends only and react with likes &amp; comments.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200/70 dark:border-sky-800/60 flex items-center justify-center shrink-0">
                <CheckCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              </div>
              <div>
                <h2 className="text-sm font-semibold">Delivery &amp; Read Ticks</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Know when messages are sent, delivered, and seen by your friends.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Right Preview Card with Decorative Ambient Frame */}
        <section className="lg:col-span-5 relative">
          <div
            aria-hidden="true"
            className="absolute -inset-3 rounded-[36px] bg-gradient-to-tr from-teal-500/20 via-emerald-400/10 to-sky-500/20 blur-2xl pointer-events-none"
          />
          <div className="relative rounded-[28px] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-700/80 shadow-xl shadow-slate-900/5 dark:shadow-black/30 overflow-hidden">
            <div className="h-1 w-full sanvad-top-ribbon" />
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-teal-600 to-sky-600 text-white flex items-center justify-center ring-2 ring-teal-500/20 shadow-xs">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold">Weekend Goa Trip</p>
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                    4 members · 3 online
                  </p>
                </div>
              </div>
              <Lock className="w-4 h-4 text-slate-400" />
            </div>

            <div className="p-5 space-y-4 wallpaper-default">
              <div className="flex flex-col items-start max-w-[85%]">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1 ml-1">
                  Aarav
                </span>
                <div className="rounded-2xl rounded-tl-sm bg-white/95 dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700 px-3.5 py-2.5 text-sm shadow-xs">
                  Guys, let&apos;s finalize the stay before tonight!
                </div>
              </div>

              <div className="rounded-2xl bg-white/95 dark:bg-slate-800/95 border border-slate-200/90 dark:border-slate-700 p-4 space-y-3 shadow-sm">
                <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                  Group Poll · 4 votes
                </p>
                <p className="text-sm font-semibold">Where should we book for Saturday?</p>
                <div className="space-y-2">
                  <div className="relative overflow-hidden rounded-xl border border-teal-600/40 bg-teal-50/40 dark:bg-teal-950/25 px-3 py-2 flex items-center justify-between text-xs">
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 w-3/4 bg-teal-500/15 dark:bg-teal-400/15"
                    />
                    <span className="relative font-semibold">Beachside Villa (Baga)</span>
                    <span className="relative font-bold tabular-nums text-teal-700 dark:text-teal-300">
                      75%
                    </span>
                  </div>
                  <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 w-1/4 bg-slate-200/60 dark:bg-slate-700/40"
                    />
                    <span className="relative">Boutique Hostel (Anjuna)</span>
                    <span className="relative tabular-nums">25%</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-end">
                <div className="rounded-2xl rounded-tr-sm sanvad-accent-bg px-3.5 py-2.5 text-sm flex items-end gap-2">
                  <span>Villa locked! Sending photos soon</span>
                  <CheckCheck className="w-4 h-4 text-sky-200 shrink-0" />
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
