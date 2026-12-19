"use client";
import { useTranslations } from "next-intl";
import { ProfilePage as SharedProfilePage } from "@/components/profile/profile-page";
import { useAuth } from "@/components/providers/auth-provider";
export default function ProfilePage() {
  const { user } = useAuth();
  const t = useTranslations("suiteProfile");
  return (
    <SharedProfilePage
      role={t(user?.role === "admin" ? "roleAdmin" : "roleUser")}
      signInPath="/login"
      usernameRequired
    />
  );
}
