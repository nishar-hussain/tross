import { Composition } from "remotion";
import { Demo } from "./Demo";

export const RemotionRoot = () => {
  return (
    <Composition
      id="TrossDemo"
      component={Demo}
      durationInFrames={1505}
      fps={30}
      width={1920}
      height={1080}
    />
  );
};
