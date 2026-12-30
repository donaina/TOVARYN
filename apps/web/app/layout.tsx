"use client";

import type { ReactNode } from "react";

import "@fontsource-variable/red-hat-display/wght.css";
import "@fontsource-variable/red-hat-text/wght.css";
import "@fontsource-variable/red-hat-mono/wght.css";
import "./globals.css";

import { AuthProvider } from "@/components/auth-provider";
import { Nav } from "@/components/nav";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <title>TOVARYN</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body>
        <AuthProvider>
          <div className="shell">
            <Nav />
            <main>{children}</main>
          </div>
        </AuthProvider>
      </body>
    </html>
  );
}
