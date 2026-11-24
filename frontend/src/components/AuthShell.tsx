import { Languages, MessageCircle, PackageCheck, ScanSearch } from 'lucide-react';
import type { ReactNode } from 'react';
import { LogoMark, ThemeToggle } from './Brand';

const FEATURES = [
  { icon: MessageCircle, text: 'Answers customers on Telegram from your own catalog' },
  { icon: Languages, text: 'Understands English, বাংলা and Banglish' },
  { icon: ScanSearch, text: 'Finds products from a customer’s photo' },
  { icon: PackageCheck, text: 'Takes orders in chat and keeps stock in sync' },
];

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_minmax(0,34rem)]">
      {/* Brand panel (large screens only) */}
      <div className="relative hidden overflow-hidden bg-slate-950 lg:block dark:bg-[#07080d]">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(99,102,241,0.45),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(139,92,246,0.35),transparent_50%)]" />
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)', backgroundSize: '44px 44px' }}
        />
        <div className="relative flex h-full flex-col justify-between p-12 text-white">
          <div className="flex items-center gap-2.5">
            <LogoMark />
            <span className="text-[15px] font-semibold tracking-tight">AstroCommerce</span>
          </div>
          <div className="max-w-md">
            <h2 className="text-3xl font-semibold leading-tight tracking-tight">Your shop’s assistant, answering customers around the clock.</h2>
            <ul className="mt-8 space-y-4">
              {FEATURES.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-[15px] text-white/80">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
                    <Icon className="h-4 w-4" />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </div>
          <p className="text-sm text-white/50">Built for social-commerce sellers in Bangladesh.</p>
        </div>
      </div>

      {/* Form panel */}
      <div className="relative flex flex-col bg-surface lg:bg-page">
        <div className="flex items-center justify-between p-4 lg:justify-end">
          <span className="flex items-center gap-2.5 lg:hidden">
            <LogoMark />
            <span className="text-[15px] font-semibold tracking-tight">AstroCommerce</span>
          </span>
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-center justify-center px-6 pb-16">
          <div className="w-full max-w-sm animate-rise-in">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
            <p className="mb-8 mt-1.5 text-sm text-slate-500">{subtitle}</p>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
