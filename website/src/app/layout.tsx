import type { Metadata } from "next";
import "./globals.css";
import { AegisProvider } from "@/components/providers";
import { Shell } from "@/components/shell";

export const metadata: Metadata = {
  title: "Aegis Command Centre",
  description: "Real-time emergency operations console for the Aegis mesh network",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AegisProvider>
          <Shell>{children}</Shell>
        </AegisProvider>
      </body>
    </html>
  );
}
