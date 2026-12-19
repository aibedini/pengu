/** Classes for cosmetics. Looks only: frames ring the avatar, colours tint the name. */
const frames: Record<string, string> = {
  frame_ice: "ring-2 ring-ice",
  frame_gold: "ring-2 ring-gold",
  frame_godfather: "ring-4 ring-gold ring-offset-2 ring-offset-background",
  frame_season: "ring-2 ring-legendary",
  frame_event: "ring-2 ring-epic",
  frame_vip: "ring-4 ring-cash-coin ring-offset-2 ring-offset-background",
  frame_pass: "ring-2 ring-rare",
  frame_pass_gold: "ring-4 ring-legendary ring-offset-2 ring-offset-background",
  frame_chest: "ring-2 ring-success ring-offset-1 ring-offset-background",
  frame_explorer: "ring-4 ring-ice ring-offset-2 ring-offset-background",
  frame_champion: "ring-4 ring-gold ring-offset-4 ring-offset-legendary",
};

const colors: Record<string, string> = {
  color_ice: "text-ice",
  color_gold: "text-gold",
  color_rose: "text-combat",
  color_vip: "text-cash-coin",
  color_pass: "text-epic",
  color_pass_gold: "text-legendary",
  color_mint: "text-success",
};

export const frameClass = (key?: string | null) => (key ? frames[key] ?? "" : "");
export const nameClass = (key?: string | null) => (key ? colors[key] ?? "" : "");

/** The public link of the invite code; signup reads ?ref=. */
export const inviteLink = (code: string) =>
  `${typeof window === "undefined" ? "" : window.location.origin}/welcome?ref=${encodeURIComponent(code)}`;
