// app/layout.tsx (یا app/root-layout.tsx)
import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "next-themes";
import NextTopLoader from "nextjs-toploader";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { Vazirmatn } from "next/font/google";
import StoreProvider from "./StoreProvider";
import ServiceWorkerRegistrar from "@/components/pwa/ServiceWorkerRegistrar";
import { OG_IMAGES, SITE_NAME, SITE_URL } from "@/features/seo/policy";

const vazirmatn = Vazirmatn({ subsets: ["arabic"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "آوید | منوی دیجیتال رستوران و کافه با QR، سفارش و گزارش فروش",
    template: "%s | آوید",
  },
  description:
    "آوید منوی دیجیتال فارسی و راست‌چین برای رستوران، کافه و فست‌فود: ساخت منو با QR اختصاصی در چند دقیقه، سفارش آنلاین، صندوق و گزارش فروش، بدون نیاز به نصب اپلیکیشن.",
  keywords: [
    "منوی دیجیتال",
    "منو QR",
    "منوی رستوران",
    "منوی کافه",
    "سفارش آنلاین رستوران",
    "نرم‌افزار رستوران",
    "آوید",
  ],
  authors: [{ name: "آوید" }],
  creator: "آوید",
  openGraph: {
    type: "website",
    locale: "fa_IR",
    url: "/",
    siteName: SITE_NAME,
    title: "آوید | منوی دیجیتال رستوران و کافه",
    description:
      "منوی دیجیتال فارسی با QR اختصاصی، سفارش آنلاین و گزارش فروش. در چند دقیقه بسازید.",
    images: OG_IMAGES,
  },
  twitter: {
    card: "summary_large_image",
    title: "آوید | منوی دیجیتال رستوران و کافه",
    description: "ساخت منوی دیجیتال با QR، سفارش آنلاین و گزارش فروش.",
    images: OG_IMAGES.map((image) => image.url),
  },
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "آوید", statusBarStyle: "default" },
  icons: {
    // src/app/favicon.ico is served automatically; keep the explicit PWA sizes.
    icon: "/icons/icon-192.png",
    apple: "/icons/apple-touch-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="fa"
      dir="rtl"
      className={vazirmatn.className}
      suppressHydrationWarning
    >
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          <ToastContainer rtl={true} position="top-left" theme="colored" />
          <NextTopLoader
            color="#6f4a32"
            initialPosition={0.08}
            crawlSpeed={200}
            height={3}
            crawl={true}
            showSpinner={false}
            easing="ease"
            speed={200}
            shadow="0 0 10px #6f4a32,0 0 5px #6f4a32"
          />
          {/* The registrar reads the push slice, so it must sit INSIDE
              StoreProvider — a sibling of it renders with no Redux context and
              every prerendered page crashes on `useSelector`. */}
          <StoreProvider>
            <ServiceWorkerRegistrar />
            {children}
          </StoreProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
