function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="28" height="28" rx="7" className="fill-accent" />
      <rect x="7" y="15" width="3" height="7" rx="1" fill="white" />
      <rect x="12.5" y="10" width="3" height="12" rx="1" fill="white" />
      <rect x="18" y="6" width="3" height="16" rx="1" fill="white" />
    </svg>
  );
}

export default function Logo({
  withWordmark = true,
  size = 28,
}: {
  withWordmark?: boolean;
  size?: number;
}) {
  return (
    <span className="flex items-center gap-2.5">
      <Mark size={size} />
      {withWordmark && (
        <span className="font-serif text-lg tracking-tight text-foreground">
          Intrinsic
        </span>
      )}
    </span>
  );
}
