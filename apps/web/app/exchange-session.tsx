"use client";
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";

function useSessionState() {
  const [data, setData] = useState<any>({ offers: [], models: [] });
  // A response started before a navigation or logout must not replace newer data.
  const generation = useRef(0);
  return { data, setData, generation };
}

const Session = createContext<ReturnType<typeof useSessionState> | null>(null);

export function ExchangeSession({ children }: { children: ReactNode }) {
  const value = useSessionState();
  return <Session.Provider value={value}>{children}</Session.Provider>;
}

export function useExchangeSession() {
  const session = useContext(Session);
  if (!session) throw Error("Missing exchange session");
  return session;
}
