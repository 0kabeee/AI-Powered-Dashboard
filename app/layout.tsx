import type { Metadata, Viewport } from "next";
import "@fontsource-variable/onest";
import "./globals.css";

export const metadata: Metadata = {
  title: "Store Availability Intelligence",
  description: "Monitor de disponibilidad y rendimiento operativo de tiendas, con un asistente que responde sobre los datos.",
};
export const viewport: Viewport = { themeColor: "#ff441f" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="es"><body>{children}</body></html>;
}
