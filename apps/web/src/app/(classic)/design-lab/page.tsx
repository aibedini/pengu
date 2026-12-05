import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import {
  mockBalances,
  mockDeposits,
  mockFights,
  mockInventory,
  mockLayers,
  mockLayersPartial,
  mockLeaderboard,
  mockStats,
  mockTasks,
  mockWithdrawals,
} from "@/lib/mock";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { CashCoin } from "@/components/game/cash-coin";
import { Countdown } from "@/components/game/countdown";
import { DailyTask } from "@/components/game/daily-task";
import { DepositStatus } from "@/components/game/deposit-status";
import { EmptyState } from "@/components/game/empty-state";
import { EquipmentCard } from "@/components/game/equipment-card";
import { ErrorState } from "@/components/game/error-state";
import { FightCard } from "@/components/game/fight-card";
import { FightResult } from "@/components/game/fight-result";
import { LeaderboardRow } from "@/components/game/leaderboard-row";
import { LoadingState } from "@/components/game/loading-state";
import { PenguinCard } from "@/components/game/penguin-card";
import { PenguinRenderer } from "@/components/game/penguin-renderer";
import { RarityBadge } from "@/components/game/rarity-badge";
import { StatBar } from "@/components/game/stat-bar";
import { VoucherCoin } from "@/components/game/voucher-coin";
import { WalletBalance } from "@/components/game/wallet-balance";
import { WithdrawStatus } from "@/components/game/withdraw-status";

import { ControlledTaskDemo, StateDemos, ToastDemo } from "./demos";
import { GameButtonDemo } from "./game-button-demo";

const tokenSwatches: { name: string; className: string }[] = [
  { name: "background", className: "bg-background" },
  { name: "surface", className: "bg-surface" },
  { name: "surface-elevated", className: "bg-surface-elevated" },
  { name: "border", className: "bg-border" },
  { name: "border-strong", className: "bg-border-strong" },
  { name: "text-primary", className: "bg-text-primary" },
  { name: "text-muted", className: "bg-text-muted" },
  { name: "ice", className: "bg-ice" },
  { name: "ice-dim", className: "bg-ice-dim" },
  { name: "cash-coin", className: "bg-cash-coin" },
  { name: "voucher", className: "bg-voucher" },
  { name: "combat", className: "bg-combat" },
  { name: "danger", className: "bg-danger" },
  { name: "success", className: "bg-success" },
  { name: "common", className: "bg-common" },
  { name: "rare", className: "bg-rare" },
  { name: "epic", className: "bg-epic" },
  { name: "legendary", className: "bg-legendary" },
];

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-lg font-semibold tracking-tight text-ice">
          {title}
        </h2>
        {description && <p className="mt-0.5 text-xs text-text-muted">{description}</p>}
      </div>
      {children}
      <Separator className="mt-2" />
    </section>
  );
}

export default function DesignLabPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-10 px-4 py-10">
      <header>
        <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-text-muted">
          PENGU · dev only
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold tracking-tighter">
          Design Lab
        </h1>
        <p className="mt-1 text-sm text-text-muted">
          Every token and component, every state. 404s in production.
        </p>
      </header>

      <Section title="Tokens — color" description="Semantic palette, consumed via Tailwind classes only.">
        <div className="grid grid-cols-3 gap-2">
          {tokenSwatches.map((t) => (
            <div key={t.name} className="flex flex-col gap-1">
              <div className={`h-10 rounded-lg border border-border ${t.className}`} />
              <span className="font-mono text-[10px] text-text-muted">{t.name}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Tokens — type" description="Space Grotesk display · Inter body.">
        <p className="font-display text-2xl font-bold tracking-tighter">
          Midnight arena — display
        </p>
        <p className="text-sm text-text-muted">
          Body copy in Inter. Cold, quiet, precise. 0123456789 tabular-nums for
          numbers that move.
        </p>
        <p className="font-mono text-xs text-text-muted">0x9f2c…a41b — mono for hashes</p>
      </Section>

      <Section title="UI — buttons">
        <div className="flex flex-wrap gap-2">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="combat">Combat</Button>
          <Button variant="danger">Danger</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm">Small</Button>
          <Button size="md">Medium</Button>
          <Button size="lg">Large</Button>
        </div>
      </Section>

      <Section
        title="Game — button"
        description="Asset-driven painted CTA with true 9-slice scaling and live color, gloss, shadow, and stroke controls."
      >
        <GameButtonDemo />
      </Section>

      <Section title="UI — badges">
        <div className="flex flex-wrap gap-2">
          <Badge>Default</Badge>
          <Badge variant="outline">Outline</Badge>
          <Badge variant="ice">Ice</Badge>
          <Badge variant="gold">Gold</Badge>
          <Badge variant="silver">Silver</Badge>
          <Badge variant="success">Success</Badge>
          <Badge variant="danger">Danger</Badge>
          <Badge variant="combat">Combat</Badge>
        </div>
      </Section>

      <Section title="UI — input & card">
        <Card>
          <CardHeader>
            <CardTitle>Card title</CardTitle>
            <CardDescription>Card description in muted text.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Input placeholder="Username" />
            <Input placeholder="With error" aria-invalid="true" />
            <Input placeholder="Disabled" disabled />
          </CardContent>
        </Card>
      </Section>

      <Section title="UI — overlays">
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="secondary">Open dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Stake 500 coins?</DialogTitle>
                <DialogDescription>
                  Reserved until tonight&apos;s fight settles at 00:00.
                </DialogDescription>
              </DialogHeader>
              <div className="mt-4 flex justify-end gap-2">
                <Button variant="ghost" size="sm">Cancel</Button>
                <Button size="sm">Confirm</Button>
              </div>
            </DialogContent>
          </Dialog>

          <Sheet>
            <SheetTrigger asChild>
              <Button variant="secondary">Open sheet</Button>
            </SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>Night market</SheetTitle>
                <SheetDescription>Catalog refreshes at midnight.</SheetDescription>
              </SheetHeader>
              <div className="p-5 pt-0">
                <EquipmentCard item={mockInventory[0]} price={1200} currency="CASH_COINS" />
              </div>
            </SheetContent>
          </Sheet>

          <ToastDemo />
        </div>

        <Tabs defaultValue="fights">
          <TabsList>
            <TabsTrigger value="fights">Fights</TabsTrigger>
            <TabsTrigger value="tasks">Tasks</TabsTrigger>
          </TabsList>
          <TabsContent value="fights">
            <FightCard fight={mockFights[0]} opponent="snowblind" />
          </TabsContent>
          <TabsContent value="tasks">
            <DailyTask task={mockTasks[0]} />
          </TabsContent>
        </Tabs>
      </Section>

      <Section title="UI — progress, skeleton, separator">
        <Progress value={64} />
        <Progress value={30} indicatorClassName="bg-combat" />
        <div className="flex items-center gap-3 text-xs text-text-muted">
          <span>Left</span>
          <Separator orientation="vertical" className="h-4" />
          <span>Right</span>
        </div>
        <Skeleton className="h-16 w-full" />
      </Section>

      <Section title="Game — currency" description="Cash coins withdrawable; vouchers never.">
        <div className="flex flex-wrap items-center gap-4">
          <CashCoin amount={12400} />
          <CashCoin amount={500} size="sm" />
          <CashCoin amount={100000} size="lg" />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <VoucherCoin amount={860} />
          <VoucherCoin amount={60} size="sm" />
          <VoucherCoin amount={2400} size="lg" />
        </div>
        <WalletBalance balances={mockBalances} />
        <WalletBalance balances={{ ...mockBalances, reservedCashCoins: 0 }} />
        <WalletBalance balances={mockBalances} compact />
      </Section>

      <Section title="Game — countdown" description="Live countdown to midnight (00:00 game time).">
        <Card className="p-4">
          <Countdown />
        </Card>
        <Card className="p-4">
          <Countdown label="Market refreshes in" />
        </Card>
      </Section>

      <Section title="Game — penguin renderer" description="Layered base + equipment; null assetUrl renders a placeholder chip.">
        <div className="grid grid-cols-2 gap-3">
          <PenguinRenderer layers={mockLayers} />
          <PenguinRenderer layers={mockLayersPartial} />
        </div>
      </Section>

      <Section title="Game — penguin card">
        <PenguinCard name="Nocturne" stats={mockStats} layers={mockLayers} />
      </Section>

      <Section title="Game — rarity">
        <div className="flex flex-wrap gap-2">
          <RarityBadge rarity="COMMON" />
          <RarityBadge rarity="RARE" />
          <RarityBadge rarity="EPIC" />
          <RarityBadge rarity="LEGENDARY" />
        </div>
      </Section>

      <Section title="Game — equipment card" description="Inventory, equipped, placeholder art, market price + comparison.">
        <div className="flex flex-col gap-2">
          {mockInventory.map((item) => (
            <EquipmentCard key={item.id} item={item} />
          ))}
          <EquipmentCard
            item={mockInventory[2]}
            price={4800}
            currency="CASH_COINS"
            comparison={{ tactics: 8, power: -2 }}
          />
          <EquipmentCard
            item={mockInventory[3]}
            price={300}
            currency="VOUCHER_COINS"
            comparison={{ guard: 2 }}
          />
        </div>
      </Section>

      <Section title="Game — stat bars" description="Animated fill on mount.">
        <Card className="flex flex-col gap-3 p-4">
          <StatBar label="Power" value={48} tone="combat" />
          <StatBar label="Guard" value={36} tone="ice" />
          <StatBar label="Speed" value={41} tone="success" />
          <StatBar label="Tactics" value={29} tone="epic" />
          <StatBar label="XP" value={620} max={1000} tone="gold" />
        </Card>
      </Section>

      <Section title="Game — daily tasks">
        <div className="flex flex-col gap-2">
          {mockTasks.map((task) => (
            <DailyTask key={task.key} task={task} />
          ))}
          <ControlledTaskDemo />
        </div>
      </Section>

      <Section title="Game — fight history">
        <div className="flex flex-col gap-2">
          {mockFights.map((fight) => (
            <FightCard key={fight.id} fight={fight} opponent="snowblind" />
          ))}
        </div>
      </Section>

      <Section title="Game — fight result" description="WIN / LOSS / DRAW treatments.">
        <div className="flex flex-col gap-3">
          {mockFights.map((fight) => (
            <FightResult key={fight.id} fight={fight} />
          ))}
        </div>
      </Section>

      <Section title="Game — leaderboard">
        <Card className="flex flex-col gap-1 p-2">
          {mockLeaderboard.map((row) => (
            <LeaderboardRow key={row.rank} {...row} />
          ))}
        </Card>
      </Section>

      <Section title="Game — deposit status">
        <div className="flex flex-col gap-2">
          {mockDeposits.map((deposit) => (
            <DepositStatus key={deposit.id} deposit={deposit} />
          ))}
        </div>
      </Section>

      <Section title="Game — withdrawal status">
        <div className="flex flex-col gap-2">
          {mockWithdrawals.map((withdrawal) => (
            <WithdrawStatus key={withdrawal.id} withdrawal={withdrawal} />
          ))}
        </div>
      </Section>

      <Section title="Game — shared states">
        <LoadingState />
        <EmptyState
          title="No fights yet"
          description="Your first underground bout happens tonight at 00:00."
        />
        <ErrorState message="The arena ledger didn't answer. Your coins are safe — retry in a moment." />
        <StateDemos />
      </Section>
    </main>
  );
}
