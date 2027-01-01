import type { Metadata } from "next";
import { Inter, Roboto_Mono } from "next/font/google";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { Avisos } from "@/components/Avisos";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const mono = Roboto_Mono({
  variable: "--font-roboto-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SkyView Contabilidad",
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body className={`${inter.variable} ${mono.variable} antialiased`}>
        <Nav />
        <main className="mx-auto max-w-[1280px] px-6 py-8">{children}</main>
        <Avisos />
      </body>
    </html>
  );
}
