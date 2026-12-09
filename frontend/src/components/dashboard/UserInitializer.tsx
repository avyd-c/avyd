"use client";

import { useAppDispatch } from "@/store/hooks";
import { setUser, UserType } from "@/store/user/userSlice";
import { useEffect } from "react";

export default function UserInitializer({ user }: { user: UserType }) {
  const dispatch = useAppDispatch();

  useEffect(() => {
    if (user) {
      dispatch(setUser(user));
    }
  }, [user, dispatch]);

  return <></>;
}
