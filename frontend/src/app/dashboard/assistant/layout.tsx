import { Metadata } from "next";

export const metadata: Metadata = {
  title: "دستیار هوشمند",
  description: "دستیار هوشمند آوید برای گزارش‌گیری و تغییرات سریع",
};

export default function AssistantLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}