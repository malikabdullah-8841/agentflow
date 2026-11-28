import type { NodeKind } from "@agentflow/engine/types";

/** Small stroke icons (24px grid, 1.75 stroke) so the UI does not depend on an icon font. */
const PATHS = {
  input: "M12 3v12m0 0-4-4m4 4 4-4M5 21h14",
  llm: "M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3zM19 16l.8 1.9 1.9.8-1.9.8L19 21.4l-.8-1.9-1.9-.8 1.9-.8L19 16z",
  tool: "M14.7 6.3a4 4 0 0 0-5.3 5.3l-5.6 5.6a1.5 1.5 0 0 0 2.1 2.1l5.6-5.6a4 4 0 0 0 5.3-5.3l-2.5 2.5-2.1-.6-.6-2.1 2.5-2.5z",
  condition: "M6 3v6a3 3 0 0 0 3 3h6a3 3 0 0 1 3 3v6M6 21V15M18 3l3 3-3 3M21 6h-6",
  template: "M4 6h16M4 12h10M4 18h7M17 15l3 3-3 3",
  output: "M12 21V9m0 0-4 4m4-4 4 4M5 3h14",
  play: "M7 4.5v15l12-7.5z",
  stop: "M6.5 6.5h11v11h-11z",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  upload: "M12 15V4m0 0L8 8m4-4 4 4M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3",
  download: "M12 4v11m0 0-4-4m4 4 4-4M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3",
  eraser: "M8 20h12M5.5 15.5l8.8-8.8a2 2 0 0 1 2.8 0l1.2 1.2a2 2 0 0 1 0 2.8L11.5 18.5H8.5z",
  copy: "M9 9h10v10H9zM5 15V5h10",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  check: "M5 12.5l4.5 4.5L19 7.5",
  x: "M6 6l12 12M18 6L6 18",
  skip: "M5 12h11m0 0-4-4m4 4-4 4M19 6v12",
  chevron: "M6 9l6 6 6-6",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  layers: "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5",
  panel: "M3 5h18v14H3zM3 14h18",
  dot: "M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, className }: { name: IconName | NodeKind; size?: number; className?: string }) {
  const filled = name === "play" || name === "stop";
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke={filled ? "none" : "currentColor"}
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
