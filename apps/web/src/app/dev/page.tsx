import type { Metadata } from 'next';
import { DevDashboardClient } from './DevDashboardClient';

export const metadata: Metadata = {
  title: 'Not available',
  robots: {
    index: false,
    follow: false,
  },
};

export default function DevPage() {
  return <DevDashboardClient />;
}
