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

export function IconCopy(props: IconProps) {
  return svg(
    <>
      <rect x="9" y="9" width="12" height="12" rx="2.5" />
      <path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" />
    </>,
    props,
  );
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

/** Telegram Stars glyph */
export function IconStar(props: IconProps) {
  return svg(
    <path d="M12 2.6l2.9 5.85 6.45.95-4.65 4.55 1.1 6.45L12 17.35l-5.8 3.05 1.1-6.45-4.65-4.55 6.45-.95z" />,
    props,
    true,
  );
}

/** Price tag — market tab */
export function IconTag(props: IconProps) {
  return svg(
    <>
      <path d="M20.6 13.3 13.3 20.6a2 2 0 0 1-2.8 0L3 13.1V3h10.1l7.5 7.5a2 2 0 0 1 0 2.8z" />
      <circle cx="7.6" cy="7.6" r="1.4" />
    </>,
    props,
  );
}

/** Target — guaranteed number buffs */
export function IconTarget(props: IconProps) {
  return svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="0.8" fill="currentColor" stroke="none" />
    </>,
    props,
  );
}

/** Luck potion — flask with glowing liquid */
export function IconPotion(props: IconProps) {
  return (
    <svg
      width={props.size ?? 20}
      height={props.size ?? 20}
      viewBox="0 0 24 24"
      fill="none"
      className={props.className}
      aria-hidden
    >
      <path d="M9 2.6h6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path
        d="M10 2.6v3.4l-3.6 6.2a5.9 5.9 0 1 0 11.2 0L14 6V2.6"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M6.9 13.2c1.6-.8 3.2.5 5 .3 1.6-.2 3.3-.1 4.9 1.1l1 1.8a5.9 5.9 0 0 1-11.3.2l.4-3.4z"
        fill="currentColor"
        opacity="0.55"
      />
      <circle cx="10.6" cy="16.6" r="1.05" fill="currentColor" />
      <circle cx="13.9" cy="17.6" r="0.7" fill="currentColor" opacity="0.7" />
      <circle cx="12.4" cy="15.2" r="0.5" fill="currentColor" opacity="0.5" />
    </svg>
  );
}

/** Speed — bolt with motion trails */
export function IconSpeed(props: IconProps) {
  return (
    <svg
      width={props.size ?? 20}
      height={props.size ?? 20}
      viewBox="0 0 24 24"
      fill="none"
      className={props.className}
      aria-hidden
    >
      <path d="M13.8 2.6 5.8 13.4h5.2L9.4 21.4l8.8-11h-5.4l1-7.8z" fill="currentColor" />
      <path
        d="M2.8 15.5h4M2 19h5.4"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        opacity="0.6"
      />
    </svg>
  );
}

/** Money — banknote with ₽ */
export function IconCoins(props: IconProps) {
  return (
    <svg
      width={props.size ?? 20}
      height={props.size ?? 20}
      viewBox="0 0 24 24"
      fill="none"
      className={props.className}
      aria-hidden
    >
      <rect x="2.6" y="5.8" width="18.8" height="12.4" rx="2.2" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="12" cy="12" r="3.6" stroke="currentColor" strokeWidth="1.5" />
      <text
        x="12"
        y="12.3"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="6.4"
        fontWeight="800"
        fill="currentColor"
      >
        ₽
      </text>
      <circle cx="6.1" cy="8.9" r="0.8" fill="currentColor" opacity="0.55" />
      <circle cx="17.9" cy="15.1" r="0.8" fill="currentColor" opacity="0.55" />
    </svg>
  );
}

/** Guaranteed rarity — target with a hit arrow */
export function IconTargetArrow(props: IconProps) {
  return (
    <svg
      width={props.size ?? 20}
      height={props.size ?? 20}
      viewBox="0 0 24 24"
      fill="none"
      className={props.className}
      aria-hidden
    >
      <circle cx="10.2" cy="13.8" r="7.2" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="10.2" cy="13.8" r="3.4" stroke="currentColor" strokeWidth="1.7" opacity="0.6" />
      <circle cx="10.2" cy="13.8" r="0.9" fill="currentColor" />
      <path
        d="M14.6 9.4 21.2 2.8M21.4 6.6V2.6h-4"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Broadcast — megaphone */
export function IconMegaphone(props: IconProps) {
  return svg(
    <>
      <path d="M4 10v4a1.5 1.5 0 0 0 1.5 1.5H8l9.5 4.5V4L8 8.5H5.5A1.5 1.5 0 0 0 4 10z" />
      <path d="M8 15.5v3.2a1.3 1.3 0 0 0 1.3 1.3h1.7" />
      <path d="M20.5 9.5v5" />
    </>,
    props,
  );
}

/** Warehouse — cardboard box */
export function IconBox(props: IconProps) {
  return svg(
    <>
      <path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z" />
      <path d="M3 7.5 12 12l9-4.5M12 12v9" />
      <path d="M7.5 5.2l9 4.5" />
    </>,
    props,
  );
}

/** Warning — triangle with an exclamation mark */
export function IconAlert(props: IconProps) {
  return svg(
    <>
      <path d="M12 3.5 22 20H2z" />
      <path d="M12 10v4.5" />
      <circle cx="12" cy="17.2" r="0.7" fill="currentColor" stroke="none" />
    </>,
    props,
  );
}

/** Sound on — speaker with waves */
export function IconSoundOn(props: IconProps) {
  return svg(
    <>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M15.5 9a4.2 4.2 0 0 1 0 6" />
      <path d="M18.2 6.5a8 8 0 0 1 0 11" />
    </>,
    props,
  );
}

/** Sound off — speaker with a cross */
export function IconSoundOff(props: IconProps) {
  return svg(
    <>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M16 9.5l5 5M21 9.5l-5 5" />
    </>,
    props,
  );
}

/** Chat — speech bubble */
export function IconChat(props: IconProps) {
  return svg(
    <>
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17h1A2.5 2.5 0 0 1 4 14.5z" />
      <path d="M8.5 9h7M8.5 12.5h4.5" />
    </>,
    props,
  );
}
