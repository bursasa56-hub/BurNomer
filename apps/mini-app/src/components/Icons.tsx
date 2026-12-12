interface IconProps {
  size?: number;
  className?: string;
}

function svg(path: React.ReactNode, { size = 20, className }: IconProps, filled = false) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {path}
    </svg>
  );
}

/** License-plate glyph — generator tab */
export function IconSlot(props: IconProps) {
  return svg(
    <>
      <rect x="2.5" y="6.5" width="19" height="11" rx="2.5" />
      <rect x="5.5" y="9.5" width="7.5" height="5" rx="1" />
      <rect x="15.5" y="9.5" width="3" height="5" rx="1" />
    </>,
    props,
  );
}

/** Stacked cards — collection tab */
export function IconStack(props: IconProps) {
  return svg(
    <>
      <rect x="3" y="4" width="18" height="6.5" rx="2" />
      <rect x="3" y="13.5" width="18" height="6.5" rx="2" />
    </>,
    props,
  );
}

export function IconClock(props: IconProps) {
  return svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </>,
    props,
  );
}

export function IconUser(props: IconProps) {
  return svg(
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
    </>,
    props,
  );
}

/** Coin with ruble sign */
export function IconCoin(props: IconProps) {
  return svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 16.5v-9h3.2a2.9 2.9 0 1 1 0 5.8H10" />
      <path d="M8.5 10.2h6M8.5 12.6h6" />
    </>,
    props,
  );
}

export function IconBolt(props: IconProps) {
  return svg(<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2z" />, props, true);
}

export function IconTrophy(props: IconProps) {
  return svg(
    <>
      <path d="M8 21h8M12 17v4" />
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
      <path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" />
    </>,
    props,
  );
}

export function IconArrowLeft(props: IconProps) {
  return svg(<path d="M19 12H5M12 19l-7-7 7-7" />, props);
}

export function IconArrowRight(props: IconProps) {
  return svg(<path d="M5 12h14M12 5l7 7-7 7" />, props);
}

export function IconClose(props: IconProps) {
  return svg(<path d="M18 6 6 18M6 6l12 12" />, props);
}

export function IconLock(props: IconProps) {
  return svg(
    <>
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </>,
    props,
  );
}

export function IconCheck(props: IconProps) {
  return svg(<path d="M20 6 9 17l-5-5" />, props);
}

export function IconPin(props: IconProps) {
  return svg(
    <>
      <path d="M21 10c0 7-9 12-9 12s-9-5-9-12a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3" />
    </>,
    props,
  );
}

export function IconChart(props: IconProps) {
  return svg(
    <>
      <path d="M3 3v18h18" />
      <path d="M7 14l4-5 3.5 3L20 6" />
    </>,
    props,
  );
}

export function IconWallet(props: IconProps) {
  return svg(
    <>
      <path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
      <path d="M16 12h4" />
      <circle cx="16.5" cy="12" r="0.6" fill="currentColor" stroke="none" />
    </>,
    props,
  );
}

export function IconPlus(props: IconProps) {
  return svg(<path d="M12 5v14M5 12h14" />, props);
}

export function IconGift(props: IconProps) {
  return svg(
    <>
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8" />
      <path d="M12 8v13" />
      <path d="M12 8c-1.5 0-4.5-.5-4.5-3a2 2 0 0 1 4-1c.3.6.5 2 .5 4z" />
      <path d="M12 8c1.5 0 4.5-.5 4.5-3a2 2 0 0 0-4-1c-.3.6-.5 2-.5 4z" />
    </>,
    props,
  );
}
