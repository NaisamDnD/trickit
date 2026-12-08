import type { Metadata } from 'next';
import { StyleguideClient } from './StyleguideClient';

export const metadata: Metadata = {
  title: 'Style Guide',
  description: 'Internal component, colour token, and typography reference for Trick It.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function StyleguidePage() {
  return <StyleguideClient />;
}
