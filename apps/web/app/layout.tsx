import "./style.css";
export const metadata = {
  title: "Orbit · API Exchange",
  description: "Route API requests and reserve capacity on Stellar Testnet.",
};
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
