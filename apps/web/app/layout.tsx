"use client";

import type { ReactNode } from "react";
import { AuthProvider } from "@/components/auth-provider";
import { Nav } from "@/components/nav";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui", maxWidth: 900, margin: "0 auto", padding: "0 1rem" }}>
        <AuthProvider>
          <Nav />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
