import Link from "next/link";
export const mark = "M1 3H36L31 11H17L12 19H3L8 11H1ZM20 14H29L17 34H8Z";
export default function Brand() {
  return (
    <Link className="brand" href="/" aria-label="Tross home">
      <svg width="36" height="36" viewBox="0 0 37 37" aria-hidden="true">
        <path fill="#ff531b" d={mark} />
      </svg>
      Tross
    </Link>
  );
}
