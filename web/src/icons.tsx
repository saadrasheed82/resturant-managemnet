// Small line icons (replace emoji, which render differently on every device). Shared by customer and staff screens.
import type { SVGProps } from 'react';

function Icon({ children, size = 22, ...rest }: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

type P = SVGProps<SVGSVGElement> & { size?: number };

/** Menu card: a folded card with lines. */
export const IconMenu = (p: P) => (
  <Icon {...p}>
    <path d="M5 3.5h10l4 4v13H5z" />
    <path d="M15 3.5v4h4M8.5 11h7M8.5 14.5h7M8.5 18h4" />
  </Icon>
);
/** Chit: a slip with a perforated top. */
export const IconChit = (p: P) => (
  <Icon {...p}>
    <path d="M5 5.5h14V21H5z" />
    <path d="M5 3h2M9 3h2M13 3h2M17 3h2M8.5 10h7M8.5 13.5h7M8.5 17h4" />
  </Icon>
);
/** Rail: a chit hanging from a bar. */
export const IconRail = (p: P) => (
  <Icon {...p}>
    <path d="M3 4h18M12 4v3" />
    <path d="M7 7h10v13H7zM10 11h4M10 14.5h4" />
  </Icon>
);
/** Receipt with a zigzag bottom. */
export const IconReceipt = (p: P) => (
  <Icon {...p}>
    <path d="M5 3h14v18l-2.33-1.5L14.33 21 12 19.5 9.67 21 7.33 19.5 5 21z" />
    <path d="M8.5 8h7M8.5 11.5h7M8.5 15h4" />
  </Icon>
);
export const IconBell = (p: P) => (
  <Icon {...p}>
    <path d="M4 17h16M6 17a6 6 0 0 1 12 0M12 8V6.5M10 6.5h4" />
  </Icon>
);
export const IconPlus = (p: P) => (
  <Icon {...p} strokeWidth={2}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
export const IconMinus = (p: P) => (
  <Icon {...p} strokeWidth={2}>
    <path d="M5 12h14" />
  </Icon>
);
export const IconClose = (p: P) => (
  <Icon {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);
export const IconCheck = (p: P) => (
  <Icon {...p} strokeWidth={2}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Icon>
);
export const IconStar = ({ filled, ...p }: P & { filled?: boolean }) => (
  <Icon {...p} fill={filled ? 'currentColor' : 'none'}>
    <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z" />
  </Icon>
);
export const IconArrow = (p: P) => (
  <Icon {...p}>
    <path d="M7 17 17 7M9 7h8v8" />
  </Icon>
);

/* ---- Staff screens ---- */
/** Admin: a dashboard of four tiles. */
export const IconDashboard = (p: P) => (
  <Icon {...p}>
    <rect x="3.5" y="3.5" width="7" height="9" rx="2" />
    <rect x="13.5" y="3.5" width="7" height="5" rx="2" />
    <rect x="13.5" y="11.5" width="7" height="9" rx="2" />
    <rect x="3.5" y="15.5" width="7" height="5" rx="2" />
  </Icon>
);
/** Cashier: a wallet. */
export const IconWallet = (p: P) => (
  <Icon {...p}>
    <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3" />
    <rect x="4" y="8" width="16" height="11" rx="2.5" />
    <path d="M16 13.5h.01" strokeWidth={2.4} />
  </Icon>
);
/** Waiter: a serving cloche. */
export const IconCloche = (p: P) => (
  <Icon {...p}>
    <path d="M3 18h18M5 18a7 7 0 0 1 14 0M12 8V6.5M10.5 6.5h3" />
  </Icon>
);
export const IconLogout = (p: P) => (
  <Icon {...p}>
    <path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 16l-4-4 4-4M6 12h10" />
  </Icon>
);
export const IconSparkle = (p: P) => (
  <Icon {...p}>
    <path d="M12 3.5c.6 4.4 2.1 5.9 6.5 6.5-4.4.6-5.9 2.1-6.5 6.5-.6-4.4-2.1-5.9-6.5-6.5 4.4-.6 5.9-2.1 6.5-6.5z" />
    <path d="M18.5 15.5c.2 1.6.8 2.2 2.4 2.4-1.6.2-2.2.8-2.4 2.4-.2-1.6-.8-2.2-2.4-2.4 1.6-.2 2.2-.8 2.4-2.4z" />
  </Icon>
);
export const IconChart = (p: P) => (
  <Icon {...p}>
    <path d="M4 20h16M7 16v-5M12 16V6M17 16v-8" />
  </Icon>
);
export const IconPrinter = (p: P) => (
  <Icon {...p}>
    <path d="M7 9V3.5h10V9M7 17H4.5V10.5A1.5 1.5 0 0 1 6 9h12a1.5 1.5 0 0 1 1.5 1.5V17H17" />
    <path d="M7 14h10v6.5H7z" />
  </Icon>
);
export const IconTable = (p: P) => (
  <Icon {...p}>
    <path d="M3.5 9h17M6 9l-1.5 10M18 9l1.5 10M8.5 9v4h7V9" />
  </Icon>
);
export const IconUsers = (p: P) => (
  <Icon {...p}>
    <circle cx="9" cy="8.5" r="3.5" />
    <path d="M3 19.5a6 6 0 0 1 12 0M15.5 5.2a3.5 3.5 0 0 1 0 6.6M17.5 14a6 6 0 0 1 3.5 5.5" />
  </Icon>
);
export const IconSettings = (p: P) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" />
  </Icon>
);
export const IconClock = (p: P) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Icon>
);
export const IconWarning = (p: P) => (
  <Icon {...p}>
    <path d="M12 4 2.8 19.5h18.4z" />
    <path d="M12 10v4M12 16.8v.01" strokeWidth={2.2} />
  </Icon>
);
export const IconSound = (p: P) => (
  <Icon {...p}>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
  </Icon>
);
export const IconPlay = (p: P) => (
  <Icon {...p}>
    <path d="M7.5 5v14l11-7z" />
  </Icon>
);
export const IconHand = (p: P) => (
  <Icon {...p}>
    <path d="M8 13V6a1.5 1.5 0 0 1 3 0v5M11 10.5V4.5a1.5 1.5 0 0 1 3 0v6M14 10.5v-4a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-.5a6 6 0 0 1-4.6-2.2L3.6 15a1.5 1.5 0 0 1 2.3-1.9L8 15" />
  </Icon>
);
export const IconQr = (p: P) => (
  <Icon {...p}>
    <rect x="4" y="4" width="6" height="6" rx="1" />
    <rect x="14" y="4" width="6" height="6" rx="1" />
    <rect x="4" y="14" width="6" height="6" rx="1" />
    <path d="M14 14h2v2M20 14v.01M18 18h2v2M14 20h.01M16 18v2" />
  </Icon>
);
export const IconLog = (p: P) => (
  <Icon {...p}>
    <path d="M6 3.5h12v17H6zM9 8h6M9 11.5h6M9 15h3" />
  </Icon>
);
export const IconChat = (p: P) => (
  <Icon {...p}>
    <path d="M4 5.5h16v10H9l-5 4z" />
  </Icon>
);
