export default function Spinner() {
  return (
    <svg
      className="inline-block h-3.5 w-3.5 shrink-0 align-middle motion-safe:animate-spin"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      style={{ animationTimingFunction: "steps(12)" }}
    >
      {Array.from({ length: 12 }, (_, i) => (
        <path
          key={i}
          d="M12 2v4"
          opacity={(i + 1) / 12}
          transform={`rotate(${i * 30} 12 12)`}
        />
      ))}
    </svg>
  );
}
