export const AVATAR_OPTIONS = [
  { id: 1, url: require("@/assets/images/baby-avatar-1.png") },
  { id: 2, url: require("@/assets/images/baby-avatar-2.png") },
  { id: 3, url: require("@/assets/images/baby-avatar-3.png") },
  { id: 4, url: require("@/assets/images/baby-avatar-4.png") },
  { id: 5, url: require("@/assets/images/baby-avatar-5.png") },
  { id: 6, url: require("@/assets/images/baby-avatar-6.png") },
  { id: 7, url: require("@/assets/images/baby-avatar-7.png") },
  { id: 8, url: require("@/assets/images/baby-avatar-8.png") },
  { id: 9, url: require("@/assets/images/baby-avatar-9.png") },
  { id: 10, url: require("@/assets/images/baby-avatar-10.png") },
];

export const getAvatarById = (id: number) => {
  return AVATAR_OPTIONS.find((a) => a.id === id)?.url || AVATAR_OPTIONS[0].url;
};

// Image assets for class icons (192x192 black PNGs supplied by user — wrap them
// in neutral-light circle backgrounds so they remain legible in light and dark)
export const CLASS_ICON_ASSETS: Record<string, string> = {
  Hunger: require("@/assets/images/class-hunger.png"),
  "Belly Pain": require("@/assets/images/class-belly-pain.png"),
  Burp: require("@/assets/images/class-burp.png"),
  Discomfort: require("@/assets/images/class-discomfort.png"),
  Tired: require("@/assets/images/class-tired.png"),
};

// Cry-class TEXT colors (still per-accent for variety in labels/pills).
// USER REQUEST (Sep 6): class-images.png tiles MUST have SOLID WHITE background
// — NO gray, NO blue, NO tinted alpha. bgColor below is PURE "#FFFFFF" for all
// 5 classes; only text `color` field retains blue-accent differentiation.
const BLUE_PRIMARY = "#2196F3";
const BLUE_ACCENT_1 = "#00A9FF";
const BLUE_ACCENT_2 = "#144272";
const BLUE_ACCENT_3 = "#2C74B3";
const BLUE_MUTED = "#6B7B92";

// FORCE pure white behind class PNG tiles. User specified "WHITE" explicitly.
// Single const so future changes only need to touch one line.
const WHITE_BG = "#FFFFFF";

export const CLASS_LABELS: Record<
  string,
  {
    label: string;
    message: string;
    color: string;
    bgColor: string;
    iconSrc: string;
  }
> = {
  Hunger: {
    label: "Hunger",
    message: "Baby is experiencing hunger.",
    color: BLUE_PRIMARY,
    bgColor: WHITE_BG,
    iconSrc: CLASS_ICON_ASSETS.Hunger,
  },
  "Belly Pain": {
    label: "Belly Pain",
    message: "Baby is experiencing belly pain.",
    color: BLUE_ACCENT_2,
    bgColor: WHITE_BG,
    iconSrc: CLASS_ICON_ASSETS["Belly Pain"],
  },
  Burp: {
    label: "Burp",
    message: "Baby needs to burp.",
    color: BLUE_ACCENT_1,
    bgColor: WHITE_BG,
    iconSrc: CLASS_ICON_ASSETS.Burp,
  },
  Discomfort: {
    label: "Discomfort",
    message: "Baby is experiencing discomfort.",
    color: BLUE_MUTED,
    bgColor: WHITE_BG,
    iconSrc: CLASS_ICON_ASSETS.Discomfort,
  },
  Tired: {
    label: "Tired",
    message: "Baby is tired.",
    color: BLUE_ACCENT_3,
    bgColor: WHITE_BG,
    iconSrc: CLASS_ICON_ASSETS.Tired,
  },
};
