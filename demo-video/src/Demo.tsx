import { Audio, Video } from "@remotion/media";
import {
  AbsoluteFill,
  Img,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

const ink = "#171817";
const paper = "#f7f6f2";
const orange = "#fa5018";
const muted = "#656762";

const FPS = 30;
const CLOSE_END = 1505;
const FADE = 0;

type Shot =
  | {
      kind: "video";
      from: number;
      duration: number;
      start: number;
      end: number;
    }
  | {
      kind: "still";
      from: number;
      duration: number;
      src: string;
      cropHero?: boolean;
      zoomTo?: number;
      origin?: string;
    }
  | {
      kind: "card";
      from: number;
      duration: number;
      variant: "result" | "close";
    };

const shots: Shot[] = [
  { kind: "video", from: 0, duration: 115, start: 0.25, end: 3.5 },
  { kind: "video", from: 115, duration: 166, start: 3.35, end: 7.25 },
  { kind: "video", from: 281, duration: 125, start: 5.7, end: 7.35 },
  { kind: "video", from: 406, duration: 78, start: 9.55, end: 12.7 },
  { kind: "still", from: 484, duration: 36, src: "holds/seller.png" },
  { kind: "video", from: 520, duration: 70, start: 15.15, end: 18.05 },
  { kind: "video", from: 590, duration: 103, start: 18.05, end: 21.5 },
  { kind: "video", from: 693, duration: 52, start: 21.85, end: 24.05 },
  { kind: "still", from: 745, duration: 63, src: "holds/key.png" },
  { kind: "video", from: 808, duration: 40, start: 26.55, end: 28.15 },
  { kind: "still", from: 848, duration: 38, src: "holds/endpoint.png" },
  { kind: "card", from: 886, duration: 138, variant: "result" },
  { kind: "still", from: 1024, duration: 107, src: "holds/portfolio.png" },
  { kind: "still", from: 1131, duration: 94, src: "holds/earnings.png" },
  { kind: "still", from: 1225, duration: 54, src: "holds/listing.png" },
  { kind: "still", from: 1279, duration: 54, src: "holds/payment.png" },
  {
    kind: "still",
    from: 1333,
    duration: 74,
    src: "holds/hosted.png",
    cropHero: true,
  },
  { kind: "card", from: 1407, duration: CLOSE_END - 1407, variant: "close" },
];

function Fade({ children, enabled }: { children: React.ReactNode; enabled: boolean }) {
  const frame = useCurrentFrame();
  const opacity =
    enabled && FADE > 0
      ? interpolate(frame, [0, FADE], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;

  return <AbsoluteFill style={{ opacity }}>{children}</AbsoluteFill>;
}

function Walkthrough({
  start,
  end,
  duration,
}: {
  start: number;
  end: number;
  duration: number;
}) {
  const trimBefore = Math.round(start * FPS);
  const trimAfter = Math.round(end * FPS);
  const playbackRate = (trimAfter - trimBefore) / duration;

  return (
    <AbsoluteFill style={{ background: paper, overflow: "hidden" }}>
      <Video
        src={staticFile("walkthrough.mp4")}
        muted
        trimBefore={trimBefore}
        trimAfter={trimAfter}
        playbackRate={playbackRate}
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
    </AbsoluteFill>
  );
}

function Still({
  src,
  cropHero,
  duration,
  zoomTo = 1,
  origin = "50% 50%",
}: {
  src: string;
  cropHero?: boolean;
  duration: number;
  zoomTo?: number;
  origin?: string;
}) {
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, Math.max(duration - 1, 1)], [1, zoomTo], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const heroScale = cropHero ? 1.58 * scale : scale;

  return (
    <AbsoluteFill style={{ background: paper, overflow: "hidden" }}>
      <Img
        src={staticFile(src)}
        style={{
          width: 1920,
          height: 1080,
          objectFit: "cover",
          transform: `scale(${heroScale})`,
          transformOrigin: cropHero ? "top center" : origin,
        }}
      />
    </AbsoluteFill>
  );
}

function ResultCard() {
  const frame = useCurrentFrame();
  const rise = interpolate(frame, [0, 12], [18, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        background: paper,
        color: ink,
        fontFamily:
          "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
        justifyContent: "center",
        padding: "0 110px",
      }}
    >
      <div style={{ transform: `translateY(${rise}px)` }}>
        <div
          style={{
            color: orange,
            fontSize: 22,
            letterSpacing: 2.4,
            fontWeight: 700,
          }}
        >
          PAID REQUEST
        </div>
        <div style={{ fontSize: 72, fontWeight: 700, marginTop: 18, lineHeight: 1.05 }}>
          Sandbox response settled
        </div>
        <div style={{ color: muted, fontSize: 30, marginTop: 18, maxWidth: 1280 }}>
          The application called the chat endpoint. Tross returned a controlled
          sandbox response and settled the Testnet payment.
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr 1fr",
            gap: 24,
            marginTop: 48,
          }}
        >
          {[
            ["Reply", "Controlled sandbox response"],
            ["Payment", "2,527 atomic USDC"],
            ["Status", "Succeeded on Stellar"],
          ].map(([label, value]) => (
            <div
              key={label}
              style={{
                background: "white",
                border: "1px solid #e6e4de",
                borderRadius: 24,
                padding: "28px 30px",
              }}
            >
              <div style={{ color: muted, fontSize: 22 }}>{label}</div>
              <div style={{ fontSize: 32, fontWeight: 650, marginTop: 10 }}>{value}</div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 36, fontSize: 26, color: muted }}>
          Payment dfde171c… · Payout 7219b094…
        </div>
      </div>
    </AbsoluteFill>
  );
}

function CloseCard() {
  return (
    <AbsoluteFill
      style={{
        background: ink,
        color: "white",
        fontFamily:
          "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div style={{ textAlign: "center" }}>
        <div style={{ color: orange, fontSize: 24, letterSpacing: 3, fontWeight: 700 }}>
          STELLAR TESTNET
        </div>
        <div style={{ fontSize: 84, fontWeight: 700, marginTop: 18 }}>Tross</div>
        <div style={{ fontSize: 34, marginTop: 18, color: "#d7d5cf" }}>
          Buy and sell verified API capacity
        </div>
        <div
          style={{
            marginTop: 42,
            display: "inline-block",
            background: orange,
            color: "white",
            borderRadius: 999,
            padding: "16px 32px",
            fontSize: 32,
            fontWeight: 650,
          }}
        >
          tross-nine.vercel.app
        </div>
        <div style={{ marginTop: 28, color: "#b9b7b1", fontSize: 24 }}>
          Test assets have no monetary value
        </div>
      </div>
    </AbsoluteFill>
  );
}

export function Demo() {
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill style={{ background: paper }}>
      <Audio src={staticFile("voiceover/narration.wav")} />
      {shots.map((shot, index) => {
        const overlap = index === 0 ? 0 : FADE;
        return (
          <Sequence
            key={`${shot.kind}-${shot.from}`}
            from={shot.from - overlap}
            durationInFrames={shot.duration + overlap}
            premountFor={fps}
          >
            <Fade enabled={index > 0 && shot.kind !== "card"}>
              {shot.kind === "video" ? (
                <Walkthrough
                  start={shot.start}
                  end={shot.end}
                  duration={shot.duration + overlap}
                />
              ) : null}
              {shot.kind === "still" ? (
                <Still
                  src={shot.src}
                  cropHero={shot.cropHero}
                  duration={shot.duration + overlap}
                  zoomTo={shot.zoomTo}
                  origin={shot.origin}
                />
              ) : null}
              {shot.kind === "card" && shot.variant === "result" ? <ResultCard /> : null}
              {shot.kind === "card" && shot.variant === "close" ? <CloseCard /> : null}
            </Fade>
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}
