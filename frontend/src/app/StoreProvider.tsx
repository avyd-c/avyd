"use client";
import { useRef, useEffect } from "react";
import { Provider } from "react-redux";
import { Store, AppStore } from "@/store";
import { persistStore } from "redux-persist";

export default function StoreProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const storeRef = useRef<AppStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = Store;
  }

  useEffect(() => {
    persistStore(storeRef.current as AppStore);
  }, []);

  return <Provider store={storeRef.current}>{children}</Provider>;
}
