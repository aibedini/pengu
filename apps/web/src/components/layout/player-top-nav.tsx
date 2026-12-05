"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";

import { getHome, getMe } from "@/lib/api";

import styles from "./player-top-nav.module.css";

const menuItems = [
  { href: "/home", label: "Dashboard" },
  { href: "/penguin", label: "Penguin" },
  { href: "/market", label: "Market" },
  { href: "/battle", label: "Battle" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/wallet", label: "Wallet" },
] as const;

type PlayerHud = {
  username: string;
  level: number | null;
  xp: number;
  cashCoins: number | null;
  voucherCoins: number | null;
};

const neutralHud: PlayerHud = {
  username: "PENGU",
  level: null,
  xp: 0,
  cashCoins: null,
  voucherCoins: null,
};

const numberFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

function formatBalance(value: number | null) {
  return value === null ? "—" : numberFormatter.format(value);
}

function CoinIcon() {
  return (
    <svg className={styles.currencyIcon} viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <radialGradient id="player-nav-coin-face" cx="35%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#fff4bd" />
          <stop offset="42%" stopColor="#ffd342" />
          <stop offset="100%" stopColor="#d98700" />
        </radialGradient>
        <linearGradient id="player-nav-coin-rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff0a0" />
          <stop offset="46%" stopColor="#f7b900" />
          <stop offset="100%" stopColor="#9f5b00" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="22" fill="#7b4100" />
      <circle cx="24" cy="23" r="21" fill="url(#player-nav-coin-rim)" />
      <circle cx="24" cy="23" r="17.5" fill="url(#player-nav-coin-face)" stroke="#fff0a3" strokeWidth="1.1" />
      <circle cx="24" cy="23" r="13.5" fill="none" stroke="#c77a00" strokeWidth="2" opacity=".72" />
      <path d="M29.5 17.5a9.5 9.5 0 1 0 0 11" fill="none" stroke="#9f5e00" strokeLinecap="round" strokeWidth="4.6" />
      <path d="M29.5 16.5a9.5 9.5 0 1 0 0 11" fill="none" stroke="#ffe99c" strokeLinecap="round" strokeWidth="1.5" opacity=".62" />
      <ellipse cx="17" cy="11" rx="5.5" ry="2.2" fill="#fff" opacity=".42" transform="rotate(-24 17 11)" />
    </svg>
  );
}

function VoucherIcon() {
  return (
    <svg className={styles.currencyIcon} viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id="player-nav-card-back" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#914fe0" />
          <stop offset="1" stopColor="#4c1d88" />
        </linearGradient>
        <linearGradient id="player-nav-card-front" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#d9a4ff" />
          <stop offset="42%" stopColor="#a456df" />
          <stop offset="1" stopColor="#6527a8" />
        </linearGradient>
      </defs>
      <g transform="rotate(-14 24 24)">
        <rect x="9" y="12" width="27" height="25" rx="4" fill="url(#player-nav-card-back)" stroke="#30105f" strokeWidth="1.8" />
      </g>
      <g transform="rotate(8 24 24)">
        <rect x="11" y="9.5" width="27" height="26" rx="4" fill="url(#player-nav-card-front)" stroke="#401276" strokeWidth="1.8" />
        <rect x="13.5" y="12" width="22" height="21" rx="2.5" fill="none" stroke="#f1dfff" strokeWidth="1.2" opacity=".65" />
        <path d="M24.5 15.5c-4.5 0-7.7 3.1-7.7 7.2 0 2.4 1.2 4.3 3.1 5.3v2.4c0 .8.7 1.5 1.5 1.5h6.2c.8 0 1.5-.7 1.5-1.5V28c1.9-1 3.1-2.9 3.1-5.3 0-4.1-3.2-7.2-7.7-7.2Z" fill="#f5e7ff" />
        <circle cx="21.6" cy="22.8" r="1.9" fill="#60239b" />
        <circle cx="27.4" cy="22.8" r="1.9" fill="#60239b" />
        <path d="m24.5 25 1.25 2.1h-2.5Z" fill="#60239b" />
      </g>
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4.5v15M4.5 12h15" />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="player-nav-mail" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff9ea" />
          <stop offset="1" stopColor="#d8c6a6" />
        </linearGradient>
      </defs>
      <rect x="3" y="6" width="26" height="20" rx="2.5" fill="url(#player-nav-mail)" stroke="#0b111a" strokeWidth="1.8" />
      <path d="m4.5 8 11.5 9.3L27.5 8" fill="none" stroke="#332d26" strokeLinejoin="round" strokeWidth="2" />
      <path d="m4.5 24 8.4-7.2M27.5 24l-8.4-7.2" fill="none" stroke="#8c7b65" strokeWidth="1.4" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="player-nav-bell" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fffdf7" />
          <stop offset="1" stopColor="#d2bfa0" />
        </linearGradient>
      </defs>
      <path d="M16 3.2c1 0 1.7.7 1.7 1.7v.7c4 .8 7 4.3 7 8.6v5.2l2 3.2c.6 1-.1 2.1-1.2 2.1h-19c-1.1 0-1.8-1.2-1.2-2.1l2-3.2v-5.2c0-4.3 3-7.8 7-8.6v-.7c0-1 .7-1.7 1.7-1.7Z" fill="url(#player-nav-bell)" stroke="#342e26" strokeWidth="1.5" />
      <path d="M12.7 26a3.4 3.4 0 0 0 6.6 0Z" fill="#c6ad87" stroke="#342e26" strokeWidth="1.2" />
      <path d="M10 10.5c.7-1.6 2-2.7 3.5-3.2" fill="none" stroke="#fff" strokeLinecap="round" strokeWidth="1.4" opacity=".72" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="player-nav-menu" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff7e7" />
          <stop offset="1" stopColor="#cdb995" />
        </linearGradient>
      </defs>
      {[8, 15, 22].map((y) => (
        <rect key={y} x="5" y={y} width="22" height="4" rx="2" fill="url(#player-nav-menu)" stroke="#332c23" strokeWidth="1" />
      ))}
    </svg>
  );
}

export function PlayerTopNav() {
  const pathname = usePathname();
  const [hud, setHud] = React.useState<PlayerHud>(neutralHud);
  const [menuPath, setMenuPath] = React.useState<string | null>(null);
  const menuRootRef = React.useRef<HTMLDivElement>(null);
  const menuButtonRef = React.useRef<HTMLButtonElement>(null);
  const menuOpen = menuPath === pathname;

  React.useEffect(() => {
    let active = true;

    async function loadHud() {
      const [meResult, homeResult] = await Promise.allSettled([getMe(), getHome()]);
      if (!active) return;

      setHud({
        username: meResult.status === "fulfilled" ? meResult.value.user.username : neutralHud.username,
        level: homeResult.status === "fulfilled" ? homeResult.value.stats.level : null,
        xp: homeResult.status === "fulfilled" ? homeResult.value.stats.xp : 0,
        cashCoins: homeResult.status === "fulfilled" ? homeResult.value.balances.cashCoins : null,
        voucherCoins: homeResult.status === "fulfilled" ? homeResult.value.balances.voucherCoins : null,
      });
    }

    void loadHud();
    return () => {
      active = false;
    };
  }, [pathname]);

  React.useEffect(() => {
    if (!menuOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (!menuRootRef.current?.contains(event.target as Node)) setMenuPath(null);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuPath(null);
        menuButtonRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const xpTarget = Math.max((hud.level ?? 1) * 100, 1);
  const xpProgress = hud.level === null ? 0 : Math.min(Math.max(hud.xp / xpTarget, 0), 1);

  return (
    <header className={styles.header}>
      <div className={styles.shell}>
        <nav className={styles.hud} aria-label="Player navigation">
          <div className={styles.profile}>
            <div className={styles.avatarRing}>
              <Image
                className={styles.avatar}
                src="/assets/penguin/player-avatar.png"
                alt="Penguin player avatar"
                width={1024}
                height={1024}
                preload
              />
            </div>
            <div className={styles.identity}>
              <span className={styles.username}>{hud.username}</span>
              <div className={styles.levelRow}>
                <span className={styles.level}>Lv. {hud.level ?? "--"}</span>
                <span className={styles.xpTrack} aria-label={hud.level === null ? "Experience unavailable" : `${Math.round(xpProgress * 100)} percent experience`}>
                  <span className={styles.xpFill} style={{ width: `${xpProgress * 100}%` }} />
                </span>
              </div>
            </div>
          </div>

          <span className={styles.divider} aria-hidden="true" />

          <div className={styles.currencies} aria-label="Player balances">
            <div className={styles.currency}>
              <CoinIcon />
              <span className={styles.amount}>{formatBalance(hud.cashCoins)}</span>
              <Link className={styles.plusButton} href="/wallet" aria-label="Open wallet to add cash coins">
                <PlusIcon />
              </Link>
            </div>
            <div className={styles.currency}>
              <VoucherIcon />
              <span className={styles.amount}>{formatBalance(hud.voucherCoins)}</span>
              <Link className={styles.plusButton} href="/market" aria-label="Open market for voucher coins">
                <PlusIcon />
              </Link>
            </div>
          </div>

          <span className={styles.divider} aria-hidden="true" />

          <div className={styles.actions} ref={menuRootRef}>
            <button className={`${styles.actionButton} ${styles.desktopAction}`} type="button" aria-label="Open messages" onClick={() => toast("Messages are coming soon.")}>
              <MailIcon />
            </button>
            <button className={`${styles.actionButton} ${styles.desktopAction}`} type="button" aria-label="Open notifications" onClick={() => toast("No new notifications.")}>
              <BellIcon />
            </button>
            <button
              className={styles.actionButton}
              type="button"
              ref={menuButtonRef}
              aria-label="Open navigation menu"
              aria-expanded={menuOpen}
              aria-controls="player-navigation-menu"
              onClick={() => setMenuPath((openPath) => openPath === pathname ? null : pathname)}
            >
              <MenuIcon />
            </button>

            <div
              id="player-navigation-menu"
              className={`${styles.menu} ${menuOpen ? styles.menuOpen : ""}`}
              hidden={!menuOpen}
            >
              <div className={styles.mobileMenuActions}>
                <button type="button" onClick={() => { setMenuPath(null); toast("Messages are coming soon."); }}>
                  Messages
                </button>
                <button type="button" onClick={() => { setMenuPath(null); toast("No new notifications."); }}>
                  Notifications
                </button>
              </div>
              {menuItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={pathname === item.href ? "page" : undefined}
                  onClick={() => setMenuPath(null)}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          </div>
        </nav>
      </div>
    </header>
  );
}
