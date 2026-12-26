import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'),
  title: 'Waydrift — Live Weather- & Route-Aware Day-Plan Agent',
  description:
    'One-line worldwide day-plan agent powered by live OpenStreetMap places, Open-Meteo hourly weather & golden hour, and real OSRM routing.',
  icons: {
    icon: '/assets/brand/waydrift-logo.svg',
  },
  openGraph: {
    title: 'Waydrift — Live Weather- & Route-Aware Day-Plan Agent',
    description:
      'Turn one line into a real, weather-protected, non-backtracking day plan anywhere in the world.',
    images: ['/assets/images/og-cover.jpg'],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="bg-[#FCF9F2] text-[#352F3C] antialiased">{children}</body>
    </html>
  );
}
